import { useEffect, useRef, useState, type FormEvent } from "react";
import { ConversationDialog } from "../chat/ConversationDialog";
import { cancelOllamaChat } from "../../services/ollamaService";
import { isActivationPhrase } from "./commandIntent.js";
import {
  commandError,
  describeCommand,
  listInstalledApplications,
  runSavedCommand,
  type CommandAction,
  type CustomCommand,
  type InstalledApplication,
  type useCustomCommands,
} from "./commandsService";

type Draft = { command: CustomCommand; phrases: string; args: string };
type Pending =
  | { kind: "edit"; draft: Draft; reviewed?: CustomCommand }
  | { kind: "delete"; command: CustomCommand };

const presets: Pick<CustomCommand, "name" | "phrases" | "action">[] = [
  {
    name: "Abrir Spotify",
    phrases: ["Abre o Spotify"],
    action: { kind: "application", application: "spotify" },
  },
  {
    name: "Abrir VS Code",
    phrases: ["Abre o VS Code", "Abre o Visual Studio Code"],
    action: { kind: "application", application: "vs_code" },
  },
  {
    name: "Abrir Spotify no navegador",
    phrases: ["Abra o Spotify no navegador"],
    action: { kind: "site", url: "https://open.spotify.com/", mode: "tab" },
  },
];

function emptyAction(kind: CommandAction["kind"]): CommandAction {
  if (kind === "site") return { kind, url: "", mode: "tab" };
  if (kind === "program") return { kind, program: "", args: [] };
  return { kind, application: "" };
}

function draftFor(command?: CustomCommand, example?: (typeof presets)[number]): Draft {
  const value = command ?? {
    id: crypto.randomUUID(),
    revision: 0,
    enabled: true,
    confirm: false,
    name: example?.name ?? "",
    phrases: example?.phrases ?? [],
    action: example?.action ?? emptyAction("application"),
  };
  return {
    command: value,
    phrases: value.phrases.join("\n"),
    args: value.action.kind === "program" ? value.action.args.join("\n") : "",
  };
}

function isSameDestination(a: CommandAction, b: CommandAction) {
  if (a.kind === "application" && b.kind === "application") return a.application === b.application;
  if (a.kind === "site" && b.kind === "site")
    return a.url.replace(/\/$/, "") === b.url.replace(/\/$/, "");
  return false;
}

export function CommandSettings({ settings }: { settings: ReturnType<typeof useCustomCommands> }) {
  const [applications, setApplications] = useState<InstalledApplication[]>([]);
  const [appError, setAppError] = useState("");
  const [pending, setPending] = useState<Pending | null>(null);
  const [busy, setBusy] = useState(false);
  const [testing, setTesting] = useState("");
  const [feedback, setFeedback] = useState<{ message: string; error: boolean }>();
  const [formError, setFormError] = useState("");
  const runningTest = useRef<string | null>(null);

  useEffect(() => {
    let live = true;
    void listInstalledApplications()
      .then((value) => {
        if (live) setApplications(value);
      })
      .catch((error) => {
        if (live) setAppError(commandError(error));
      });
    return () => {
      live = false;
      if (runningTest.current) void cancelOllamaChat(runningTest.current).catch(() => undefined);
      runningTest.current = null;
    };
  }, []);

  function edit(command?: CustomCommand, example?: (typeof presets)[number]) {
    setFormError("");
    setPending({ kind: "edit", draft: draftFor(command, example) });
  }

  function changeDraft(change: (draft: Draft) => Draft) {
    setFormError("");
    setPending((current) =>
      current?.kind === "edit" ? { kind: "edit", draft: change(current.draft) } : current,
    );
  }

  function patch(changes: Partial<CustomCommand>) {
    changeDraft((draft) => ({ ...draft, command: { ...draft.command, ...changes } }));
  }

  async function save(command: CustomCommand, reviewed: boolean, modal = true) {
    setBusy(true);
    setFeedback(undefined);
    try {
      await settings.save(command, reviewed);
      if (modal) setPending(null);
      setFeedback({
        message: modal
          ? "Comando salvo."
          : command.enabled
            ? "Comando ativado."
            : "Comando desativado.",
        error: false,
      });
    } catch (error) {
      if (modal) setFormError(commandError(error));
      else setFeedback({ message: commandError(error), error: true });
    } finally {
      setBusy(false);
    }
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (pending?.kind !== "edit" || busy) return;
    if (pending.reviewed) {
      void save(pending.reviewed, true);
      return;
    }
    const { draft } = pending;
    const action =
      draft.command.action.kind === "program"
        ? { ...draft.command.action, args: draft.args ? draft.args.split("\n") : [] }
        : draft.command.action;
    const command = {
      ...draft.command,
      name: draft.command.name.trim(),
      phrases: draft.phrases
        .split("\n")
        .map((phrase) => phrase.trim())
        .filter(Boolean),
      action: action.kind === "program" ? { ...action, program: action.program.trim() } : action,
    };
    if (!command.phrases.length || command.phrases.some((phrase) => !isActivationPhrase(phrase))) {
      setFormError(
        "Cadastre frases de ação. Perguntas, negativas e respostas como “sim” ficam reservadas ao chat.",
      );
      return;
    }
    if (action.kind === "program") {
      setPending({ ...pending, reviewed: command });
      return;
    }
    void save(command, false);
  }

  async function remove(command: CustomCommand) {
    setBusy(true);
    try {
      await settings.remove(command);
      setPending(null);
      setFeedback({ message: "Comando excluído.", error: false });
    } catch (error) {
      setFormError(commandError(error));
    } finally {
      setBusy(false);
    }
  }

  async function test(command: CustomCommand) {
    if (runningTest.current) return;
    const id = crypto.randomUUID();
    runningTest.current = id;
    setTesting(command.id);
    setFeedback(undefined);
    try {
      const message = await runSavedCommand(command, id, true, true);
      if (runningTest.current === id) setFeedback({ message, error: false });
    } catch (error) {
      if (runningTest.current === id) setFeedback({ message: commandError(error), error: true });
    } finally {
      if (runningTest.current === id) {
        runningTest.current = null;
        setTesting("");
      }
    }
  }

  function cancelTest() {
    const id = runningTest.current;
    if (!id) return;
    runningTest.current = null;
    setTesting("");
    void cancelOllamaChat(id).catch(() => undefined);
    setFeedback({
      message: "Teste interrompido. Uma abertura já solicitada pode aparecer no aplicativo.",
      error: false,
    });
  }

  const editor = pending?.kind === "edit" ? pending.draft : undefined;
  const action = editor?.command.action;
  const unavailable =
    action?.kind === "application" &&
    action.application &&
    !applications.some((item) => item.id === action.application && item.available);

  return (
    <section className="ai-card command-settings" aria-labelledby="command-settings-title">
      <h3 id="command-settings-title" className="section-label">
        Comandos
      </h3>
      <p>Associe frases a aplicativos, sites ou programas. Testar solicita a abertura uma vez.</p>
      {settings.loading && <p role="status">Carregando comandos…</p>}
      {settings.loadError ? (
        <>
          <p role="alert" className="status-error">
            {settings.loadError}
          </p>
          <button type="button" className="outline-action" onClick={() => void settings.reload()}>
            Tentar carregar novamente
          </button>
        </>
      ) : (
        <>
          <button
            type="button"
            className="outline-action"
            disabled={busy || settings.loading || Boolean(testing)}
            onClick={() => edit()}
          >
            Novo comando
          </button>
          {!settings.loading && settings.list.length === 0 && <p>Nenhum comando cadastrado.</p>}
          <ul className="command-settings-list">
            {settings.list.map((command) => (
              <li key={command.id}>
                <strong>{command.name}</strong>
                <small>{describeCommand(command.action, applications)}</small>
                <small>{command.phrases.join(" · ")}</small>
                <div className="command-buttons">
                  <label>
                    <input
                      type="checkbox"
                      checked={command.enabled}
                      disabled={busy || Boolean(testing)}
                      aria-label={`Ativar ${command.name}`}
                      onChange={(event) =>
                        void save({ ...command, enabled: event.currentTarget.checked }, true, false)
                      }
                    />
                    {command.enabled ? "Ativo" : "Desativado"}
                  </label>
                  <button
                    type="button"
                    onClick={() => edit(command)}
                    disabled={busy || Boolean(testing)}
                  >
                    Editar
                  </button>
                  <button
                    type="button"
                    onClick={() => void test(command)}
                    disabled={busy || Boolean(testing)}
                  >
                    Testar
                  </button>
                  <button
                    type="button"
                    disabled={busy || Boolean(testing)}
                    onClick={() => {
                      setFormError("");
                      setPending({ kind: "delete", command });
                    }}
                  >
                    Excluir
                  </button>
                </div>
              </li>
            ))}
          </ul>
          {testing && (
            <button type="button" className="outline-action" onClick={cancelTest}>
              Cancelar teste
            </button>
          )}
          {!settings.loading &&
            presets.some(
              (preset) =>
                !settings.list.some(({ action }) => isSameDestination(action, preset.action)),
            ) && (
              <div className="command-presets">
                <h4>Exemplos</h4>
                {presets
                  .filter(
                    (preset) =>
                      !settings.list.some(({ action }) => isSameDestination(action, preset.action)),
                  )
                  .map((preset) => (
                    <button
                      type="button"
                      className="outline-action"
                      key={preset.name}
                      disabled={busy || Boolean(testing)}
                      onClick={() => edit(undefined, preset)}
                    >
                      {preset.name}
                    </button>
                  ))}
              </div>
            )}
        </>
      )}
      {feedback && (
        <p
          role={feedback.error ? "alert" : "status"}
          className={feedback.error ? "status-error" : undefined}
        >
          {feedback.message}
        </p>
      )}

      {editor && action && pending?.kind === "edit" && (
        <ConversationDialog
          labelId="command-edit-title"
          onDismiss={() => {
            if (!busy) setPending(null);
          }}
        >
          <h2 id="command-edit-title">
            {editor.command.revision ? "Editar comando" : "Novo comando"}
          </h2>
          <form className="command-editor" onSubmit={submit}>
            {pending.reviewed?.action.kind === "program" ? (
              <div className="command-review">
                <strong>Revise a ação avançada</strong>
                <dl>
                  <dt>Programa</dt>
                  <dd>
                    <code>{pending.reviewed.action.program}</code>
                  </dd>
                  <dt>Argumentos em ordem</dt>
                  <dd>
                    {pending.reviewed.action.args.length ? (
                      <ol>
                        {pending.reviewed.action.args.map((arg, index) => (
                          <li key={index}>
                            <code>{JSON.stringify(arg)}</code>
                          </li>
                        ))}
                      </ol>
                    ) : (
                      "Sem argumentos"
                    )}
                  </dd>
                </dl>
                <p>
                  O programa recebe cada argumento separadamente. Use um executável em que você
                  confia.
                </p>
              </div>
            ) : (
              <>
                <label>
                  Nome
                  <input
                    value={editor.command.name}
                    onChange={(event) => patch({ name: event.currentTarget.value })}
                    maxLength={80}
                    required
                  />
                </label>
                <label>
                  Frases de ativação
                  <textarea
                    value={editor.phrases}
                    onChange={(event) => {
                      const phrases = event.currentTarget.value;
                      changeDraft((draft) => ({ ...draft, phrases }));
                    }}
                    rows={3}
                    maxLength={2600}
                    required
                  />
                </label>
                <small>Use uma frase por linha. Por exemplo, “Abre o Spotify”.</small>
                <label>
                  Tipo de ação
                  <select
                    value={action.kind}
                    onChange={(event) => {
                      const kind = event.currentTarget.value as CommandAction["kind"];
                      changeDraft((draft) => ({
                        ...draft,
                        command: { ...draft.command, action: emptyAction(kind) },
                        args: "",
                      }));
                    }}
                  >
                    <option value="application">Abrir aplicativo instalado</option>
                    <option value="site">Abrir site no Firefox</option>
                    <option value="program">Abrir programa com argumentos</option>
                  </select>
                </label>
                {action.kind === "application" && (
                  <>
                    <label>
                      Aplicativo
                      <select
                        required
                        value={action.application}
                        onChange={(event) =>
                          patch({ action: { ...action, application: event.currentTarget.value } })
                        }
                      >
                        <option value="">Selecione um aplicativo</option>
                        {action.application &&
                          !applications.some((app) => app.id === action.application) && (
                            <option value={action.application}>
                              {action.application === "spotify"
                                ? "Spotify"
                                : action.application === "vs_code"
                                  ? "Visual Studio Code"
                                  : action.application}{" "}
                              · instalação a verificar
                            </option>
                          )}
                        {applications.map((app) => (
                          <option key={app.id} value={app.id}>
                            {app.name}
                            {app.available ? "" : " · indisponível"}
                          </option>
                        ))}
                      </select>
                    </label>
                    {appError && <small role="alert">{appError}</small>}
                    {unavailable && (
                      <small>
                        O aplicativo está indisponível ou a instalação ainda não foi verificada.
                      </small>
                    )}
                  </>
                )}
                {action.kind === "site" && (
                  <>
                    <label>
                      Endereço HTTP ou HTTPS
                      <input
                        type="url"
                        required
                        value={action.url}
                        placeholder="https://exemplo.com/"
                        onChange={(event) =>
                          patch({ action: { ...action, url: event.currentTarget.value } })
                        }
                      />
                    </label>
                    <label>
                      Abrir em
                      <select
                        value={action.mode}
                        onChange={(event) =>
                          patch({
                            action: {
                              ...action,
                              mode: event.currentTarget.value === "window" ? "window" : "tab",
                            },
                          })
                        }
                      >
                        <option value="tab">Nova aba</option>
                        <option value="window">Nova janela</option>
                      </select>
                    </label>
                  </>
                )}
                {action.kind === "program" && (
                  <>
                    <label>
                      Programa
                      <input
                        required
                        value={action.program}
                        placeholder="flatpak"
                        onChange={(event) =>
                          patch({ action: { ...action, program: event.currentTarget.value } })
                        }
                      />
                    </label>
                    <label>
                      Argumentos
                      <textarea
                        value={editor.args}
                        onChange={(event) => {
                          const args = event.currentTarget.value;
                          changeDraft((draft) => ({ ...draft, args }));
                        }}
                        rows={3}
                        placeholder={"run\ncom.spotify.Client"}
                      />
                    </label>
                    <small>
                      Informe um executável direto e um argumento por linha. Para Flatpak, use{" "}
                      <code>run</code> e o ID do aplicativo. A execução recebe cada argumento
                      literalmente.
                    </small>
                  </>
                )}
                <label className="command-checkbox">
                  <input
                    type="checkbox"
                    checked={editor.command.enabled}
                    onChange={(event) => patch({ enabled: event.currentTarget.checked })}
                  />{" "}
                  Comando ativo
                </label>
                <label className="command-checkbox">
                  <input
                    type="checkbox"
                    checked={editor.command.confirm}
                    onChange={(event) => patch({ confirm: event.currentTarget.checked })}
                  />{" "}
                  Pedir confirmação antes de executar
                </label>
              </>
            )}
            {formError && (
              <p className="status-error" role="alert">
                {formError}
              </p>
            )}
            <div className="rename-dialog-actions">
              <button
                type="button"
                disabled={busy}
                onClick={() =>
                  pending.reviewed ? setPending({ kind: "edit", draft: editor }) : setPending(null)
                }
              >
                {pending.reviewed ? "Voltar" : "Cancelar"}
              </button>
              <button type="submit" className="rename-save" disabled={busy}>
                {action.kind === "program" && !pending.reviewed ? "Revisar ação" : "Salvar comando"}
              </button>
            </div>
          </form>
        </ConversationDialog>
      )}

      {pending?.kind === "delete" && (
        <ConversationDialog
          labelId="command-delete-title"
          descriptionId="command-delete-description"
          onDismiss={() => {
            if (!busy) setPending(null);
          }}
        >
          <h2 id="command-delete-title">Excluir comando?</h2>
          <p id="command-delete-description">
            O comando “{pending.command.name}” e suas frases serão removidos deste dispositivo.
          </p>
          {formError && (
            <p className="status-error" role="alert">
              {formError}
            </p>
          )}
          <div className="rename-dialog-actions">
            <button type="button" disabled={busy} onClick={() => setPending(null)} autoFocus>
              Cancelar
            </button>
            <button
              type="button"
              className="destructive"
              disabled={busy}
              onClick={() => void remove(pending.command)}
            >
              Excluir comando
            </button>
          </div>
        </ConversationDialog>
      )}
    </section>
  );
}

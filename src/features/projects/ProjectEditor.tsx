import { useEffect, useRef, useState, type FormEvent } from "react";
import { ConversationDialog } from "../chat/ConversationDialog";
import { githubRepository, githubTime, looksLikeGithub, type GithubRepository } from "../github/githubService";
import {
  chooseProjectFolder,
  projectError,
  type Project,
  type ProjectInput,
} from "./projectsService";

export function ProjectEditor({
  project,
  fetchOnOpen = false,
  onSave,
  onClose,
}: {
  project?: Project;
  fetchOnOpen?: boolean;
  onSave: (input: ProjectInput) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(project?.name ?? "");
  const [path, setPath] = useState(project?.path ?? null);
  const [description, setDescription] = useState(project?.description ?? "");
  const [category, setCategory] = useState(project?.category ?? "");
  const [technologies, setTechnologies] = useState(
    (project?.technologies ?? []).join(", "),
  );
  const [repositoryUrl, setRepositoryUrl] = useState(project?.repositoryUrl ?? "");
  const [files, setFiles] = useState<string[]>([]);
  const [github, setGithub] = useState(project?.github ?? null);
  const [preview, setPreview] = useState<GithubRepository>();
  const [detected, setDetected] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const requested = useRef(false);

  async function fetchGithub(url: string) {
    setBusy(true);
    setError("");
    setPreview(undefined);
    try {
      setPreview(await githubRepository(url.trim()));
    } catch (failure) {
      setError(projectError(failure));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    if (!fetchOnOpen || !project?.repositoryUrl || requested.current) return;
    requested.current = true;
    void fetchGithub(project.repositoryUrl);
  }, [fetchOnOpen, project?.repositoryUrl]);

  async function changeFolder() {
    setBusy(true);
    setError("");
    try {
      const selected = await chooseProjectFolder();
      if (selected) {
        setPath(selected.path);
        setFiles(selected.files);
        if (!name.trim()) setName(selected.name);
        if (!technologies.trim() && !project) setTechnologies(selected.technologies.join(", "));
        if (selected.githubUrl && !repositoryUrl.trim()) {
          setRepositoryUrl(selected.githubUrl);
          setDetected(true);
        }
      }
    } catch (failure) {
      setError(projectError(failure));
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || preview) return;
    setBusy(true);
    setError("");
    try {
      await onSave({
        name,
        path,
        description,
        category,
        technologies: technologies.split(","),
        repositoryUrl: repositoryUrl.trim() || null,
        github,
      });
    } catch (failure) {
      setError(projectError(failure));
      setBusy(false);
    }
  }

  return (
    <ConversationDialog labelId="project-editor-title" onDismiss={() => !busy && onClose()}>
      <h2 id="project-editor-title">{project ? "Editar projeto" : "Adicionar projeto"}</h2>
      <form className="project-editor" onSubmit={(event) => void submit(event)} aria-busy={busy}>
        <label>
          Nome
          <input autoFocus required value={name} onChange={(event) => setName(event.target.value)} />
        </label>
        <div className="project-path-field">
          <span id="project-path-label">Pasta</span>
          {path ? <code aria-labelledby="project-path-label">{path}</code>
            : <span className="project-muted">Sem pasta local vinculada</span>}
          <button type="button" className="outline-action" disabled={busy} onClick={() => void changeFolder()}>
            {path ? "Alterar pasta" : "Selecionar pasta"}
          </button>
        </div>
        {files.length > 0 && <p className="project-muted">Encontrado na raiz · {files.join(", ")}</p>}
        <label>
          Descrição (opcional)
          <textarea rows={3} value={description} onChange={(event) => setDescription(event.target.value)} />
        </label>
        <label>
          Categoria (opcional)
          <input value={category} onChange={(event) => setCategory(event.target.value)} />
        </label>
        <label>
          Tecnologias (opcional)
          <input
            value={technologies}
            onChange={(event) => setTechnologies(event.target.value)}
            placeholder="Separe por vírgulas"
          />
        </label>
        <label>
          Endereço do repositório (opcional)
          <input
            value={repositoryUrl}
            disabled={busy}
            onChange={(event) => {
              setRepositoryUrl(event.target.value);
              setDetected(false);
              setPreview(undefined);
            }}
            placeholder="https://github.com/dono/repositorio"
          />
        </label>
        {detected && <p className="project-muted">Endereço GitHub detectado na pasta.</p>}
        <button type="button" className="outline-action github-import-button"
          disabled={busy || !repositoryUrl.trim()} onClick={() => void fetchGithub(repositoryUrl)}>
          Buscar dados do GitHub
        </button>
        {busy && <p className="project-muted" role="status">Aguarde…</p>}
        {preview && (
          <RepositoryReview
            data={preview}
            current={{ name, description, technologies }}
            onClose={() => setPreview(undefined)}
            onApply={(fields) => {
              if (fields.name !== undefined) setName(fields.name);
              if (fields.description !== undefined) setDescription(fields.description);
              if (fields.technologies !== undefined) setTechnologies(fields.technologies);
              setRepositoryUrl(preview.url);
              setGithub(preview);
              setPreview(undefined);
              setDetected(false);
            }}
          />
        )}
        {!path && <p className="project-muted">Um cadastro sem pasta pode usar um endereço do GitHub. Os arquivos ainda não foram baixados.</p>}
        {github && github.fetchedAt !== project?.github?.fetchedAt && repositoryUrl === github.url && !preview &&
          <p className="project-muted" role="status">Dados de {github.fullName} revisados para salvar.</p>}
        {error && <p className="project-error" role="alert">{error}</p>}
        <div className="rename-dialog-actions">
          <button type="button" disabled={busy} onClick={onClose}>Cancelar</button>
          <button type="submit" className="rename-save"
            disabled={busy || !!preview || !name.trim() || (!path && !looksLikeGithub(repositoryUrl))}>
            {busy ? "Aguarde…" : "Salvar projeto"}
          </button>
        </div>
      </form>
    </ConversationDialog>
  );
}

type SuggestedFields = { name: string; description: string; technologies: string };
const fieldLabels = { name: "Nome", description: "Descrição", technologies: "Tecnologias" };
const reviewFields = Object.keys(fieldLabels) as (keyof SuggestedFields)[];

function RepositoryReview({
  data, current, onApply, onClose,
}: {
  data: GithubRepository;
  current: SuggestedFields;
  onApply: (fields: Partial<SuggestedFields>) => void;
  onClose: () => void;
}) {
  const suggested = {
    name: data.name,
    description: data.description ?? "",
    technologies: [...new Set([data.language, ...data.languages].filter(Boolean))].join(", "),
  };
  const changes = reviewFields.filter((field) => suggested[field] && suggested[field] !== current[field]);
  const [selected, setSelected] = useState<Record<string, boolean>>(
    Object.fromEntries(changes.map((field) => [field, !current[field].trim()])),
  );
  return (
    <section className="github-review" aria-labelledby="github-review-title">
      <h3 id="github-review-title">Revisar dados de {data.fullName}</h3>
      <dl>
        <dt>Endereço</dt><dd>{data.url}</dd>
        <dt>Visibilidade</dt><dd>{githubVisibility(data.visibility)}</dd>
        {data.language && <><dt>Linguagem principal</dt><dd>{data.language}</dd></>}
        {data.topics.length > 0 && <><dt>Tópicos</dt><dd>{data.topics.join(", ")}</dd></>}
        {data.updatedAt && <><dt>Atualizado no GitHub</dt><dd>{githubTime(data.updatedAt)}</dd></>}
      </dl>
      {changes.map((field) => (
        <label key={field} className="github-review-field">
          <input type="checkbox" checked={selected[field] ?? false}
            onChange={(event) => {
              const checked = event.currentTarget.checked;
              setSelected((values) => ({ ...values, [field]: checked }));
            }} />
          <span>
            <strong>Usar {fieldLabels[field].toLocaleLowerCase("pt-BR")} do GitHub</strong>
            <span>Atual · {current[field] || "Vazio"}</span>
            <span>GitHub · {suggested[field]}</span>
          </span>
        </label>
      ))}
      <div className="rename-dialog-actions">
        <button type="button" onClick={onClose}>Descartar consulta</button>
        <button type="button" className="rename-save" onClick={() =>
          onApply(Object.fromEntries(changes.filter((field) => selected[field]).map((field) => [field, suggested[field]])))
        }>Aplicar dados revisados</button>
      </div>
    </section>
  );
}

export function githubVisibility(value: string) {
  return ({ public: "Público", private: "Privado", internal: "Interno" } as Record<string, string>)[value] ?? value;
}

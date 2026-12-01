import { useEffect, useState, type FormEvent } from "react";
import { openUrl } from "@tauri-apps/plugin-opener";
import { githubError, githubTime } from "./githubService";
import type { useGithub } from "./useGithub";

export function GithubSettings({ github }: { github: ReturnType<typeof useGithub> }) {
  const { connection, device, busy, error, load } = github;
  const [clientId, setClientId] = useState<string>();
  const [reconnecting, setReconnecting] = useState(false);
  const idValue = clientId ?? connection?.clientId ?? "";
  const connected = connection?.user;

  useEffect(() => { void load(); }, [load]);

  function connect(event: FormEvent) {
    event.preventDefault();
    void github.connect(idValue.trim());
  }

  return (
    <section className="ai-card github-settings" aria-labelledby="github-settings-title">
      <h3 id="github-settings-title">GitHub</h3>
      <p role="status">
        {connected ? <>{error ? "Conta salva" : "Conta conectada"} <strong>@{connected.login}</strong></>
          : !connection && busy ? "Verificando chaveiro…" : "Nenhuma conta conectada."}
      </p>
      {connection?.verifiedAt && <p className="project-muted">Verificada em {githubTime(connection.verifiedAt)}</p>}

      {device ? (
        <div className="github-device">
          <p>No navegador, confirme este código na página github.com/login/device.</p>
          <code className="github-device-code">{device.userCode}</code>
          <p className="project-muted" role="status">Aguardando autorização até {githubTime(device.expiresAt)}.</p>
          <button type="button" className="outline-action" onClick={() => {
            void openUrl(device.verificationUrl).catch((failure: unknown) => github.setError(githubError(failure)));
          }}>Abrir GitHub para autorizar</button>
          <button type="button" className="outline-action" disabled={busy} onClick={() => void github.cancel()}>Cancelar conexão</button>
        </div>
      ) : (
        <>
          {(!connected || reconnecting) && (
            <form className="github-connect" onSubmit={connect}>
              <label className="model-select-label">
                Client ID do GitHub App
                <input value={idValue} onChange={(event) => setClientId(event.currentTarget.value)} required />
              </label>
              <p className="project-muted">Use um GitHub App com Device Flow. A leitura de repositórios privados depende da instalação e da permissão de metadados.</p>
              <button type="submit" className="outline-action" disabled={busy || !idValue.trim()}>
                Conectar conta
              </button>
            </form>
          )}
          {connected && (
            <>
              <button type="button" className="outline-action" disabled={busy} onClick={() => void github.load(true)}>Atualizar conexão</button>
              {!reconnecting && <button type="button" className="outline-action" disabled={busy} onClick={() => setReconnecting(true)}>Conectar novamente</button>}
            </>
          )}
          {(connected || (!connection && error)) && (
            <button type="button" className="outline-action" disabled={busy} onClick={() => void github.disconnect()}>
              {connected ? "Desconectar conta" : "Limpar credencial salva"}
            </button>
          )}
        </>
      )}
      {busy && <p className="project-muted" role="status">Aguarde…</p>}
      {error && <p className="project-error" role="alert">{error}</p>}
    </section>
  );
}

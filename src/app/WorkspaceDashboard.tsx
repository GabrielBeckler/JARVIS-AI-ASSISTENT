import type { ReactNode } from "react";
import { Icon } from "../components/Icon";
import { ThemedSelect } from "../components/ThemedSelect";
import { SystemDashboard } from "../features/system/SystemDashboard";
import type { Project } from "../features/projects/projectsService";
import { GithubSettings } from "../features/github/GithubSettings";
import type { useGithub } from "../features/github/useGithub";
import type { useWakeWord } from "../features/voice/useWakeWord";
import { dashboardTabs, nextDashboardTab, type DashboardTab } from "./dashboardTabs.js";

export type ServiceStatus = "checking" | "available" | "unavailable";
export type ModelStatus = "checking" | "missing" | "ready" | "unknown";

type Props = {
  panel: DashboardTab;
  model: string;
  modelStatus: ModelStatus;
  serviceStatus: ServiceStatus;
  statusError: string;
  overallStatusLabel: string;
  statusClass: string;
  keepAlive: string;
  wake: ReturnType<typeof useWakeWord>;
  commands: ReactNode;
  github: ReturnType<typeof useGithub>;
  project?: Project;
  onShowProjects: (id?: number) => void;
  onPanelChange: (panel: DashboardTab) => void;
  onModelChange: (model: string) => void;
  onKeepAliveChange: (keepAlive: string) => void;
  onCheckOllama: () => void;
};

export function WorkspaceDashboard({
  panel,
  model,
  modelStatus,
  serviceStatus,
  statusError,
  overallStatusLabel,
  statusClass,
  keepAlive,
  wake,
  commands,
  github,
  project,
  onShowProjects,
  onPanelChange,
  onModelChange,
  onKeepAliveChange,
  onCheckOllama,
}: Props) {
  return (
    <aside id="right-rail" className="right-rail">
      <div className="dashboard-head">
        <h2>Dashboard</h2>
      </div>
      <div className="dashboard-tabs" role="tablist" aria-label="Painel do dashboard">
        {dashboardTabs.map((tab) => (
          <button
            key={tab}
            id={`dashboard-tab-${tab}`}
            type="button"
            role="tab"
            aria-selected={panel === tab}
            aria-controls="dashboard-panel"
            tabIndex={panel === tab ? 0 : -1}
            onClick={() => onPanelChange(tab)}
            onKeyDown={(event) => {
              const nextTab = nextDashboardTab(tab, event.key);
              if (nextTab == null) return;
              event.preventDefault();
              onPanelChange(nextTab);
              document.getElementById(`dashboard-tab-${nextTab}`)?.focus();
            }}
            className={panel === tab ? "active" : ""}
          >
            {tab === "system" ? "Sistema" : tab === "ai" ? "IA" : "Projeto"}
          </button>
        ))}
      </div>
      <div
        id="dashboard-panel"
        className="dashboard-tabpanel"
        role="tabpanel"
        aria-label="Conteúdo do dashboard"
        aria-labelledby={`dashboard-tab-${panel}`}
        tabIndex={0}
      >
        {panel === "system" && <SystemDashboard />}
        {panel === "ai" && (
          <div className="dashboard-content" tabIndex={0} aria-label="Configurações do workspace">
            {commands}
            <GithubSettings github={github} />
            <div className="ai-card">
              <div className="ai-card-top">
                <span className="ai-symbol">
                  <Icon name="spark" size={18} />
                </span>
                <span className={`connection-status ${statusClass}`}>{overallStatusLabel}</span>
              </div>
              <span className="section-label">Modelo ativo</span>
              <strong className="model-name">{model}</strong>
              <p className="service-availability">
                Serviço:{" "}
                {serviceStatus === "checking"
                  ? "verificando"
                  : serviceStatus === "available"
                    ? "disponível"
                    : "indisponível"}
              </p>
              <p className={`model-availability ${modelStatus === "missing" ? "missing" : ""}`}>
                Modelo:{" "}
                {modelStatus === "checking"
                  ? "verificando"
                  : modelStatus === "ready"
                    ? "pronto"
                    : modelStatus === "missing"
                      ? "ausente"
                      : "desconhecido"}
              </p>
              {statusError && <p className="status-error">{statusError}</p>}
              <label className="model-select-label">
                Modelo
                <input
                  value={model}
                  onChange={(event) => onModelChange(event.target.value)}
                  aria-label="Nome do modelo Ollama"
                />
              </label>
              <div className="model-select-label">
                <span id="keep-alive-label">Manter modelo carregado</span>
                <ThemedSelect
                  id="keep-alive"
                  labelId="keep-alive-label"
                  value={keepAlive}
                  onChange={onKeepAliveChange}
                  options={[
                    { value: "0", label: "Descarregar ao terminar" },
                    { value: "5m", label: "5 minutos" },
                    { value: "10m", label: "10 minutos" },
                  ]}
                />
              </div>
              <p className="keep-alive-note">
                Manter carregado acelera próximas chamadas, mas reserva memória para os pesos do
                modelo e o contexto. O custo depende do modelo e de quanto dele cabe na GPU.
              </p>
              <button className="outline-action" onClick={() => void onCheckOllama()}>
                Verificar serviço e modelo
              </button>
            </div>
            {wake.snapshot && (
              <fieldset className="ai-card wake-settings">
                <legend className="section-label">Escuta por Jota</legend>
                <label>
                  <input
                    type="checkbox"
                    checked={wake.snapshot.closeToTray}
                    disabled={wake.updating || !wake.snapshot.trayAvailable}
                    onChange={(event) =>
                      void wake.configure({ closeToTray: event.currentTarget.checked })
                    }
                  />{" "}
                  Manter o J na bandeja ao fechar a janela
                </label>
                <label>
                  <input
                    type="checkbox"
                    checked={wake.snapshot.autostart}
                    disabled={wake.updating || !wake.snapshot.trayAvailable}
                    onChange={(event) => void wake.autostart(event.currentTarget.checked)}
                  />{" "}
                  Iniciar o J na bandeja após o login
                </label>
                {!wake.snapshot.trayAvailable && (
                  <p className="keep-alive-note">
                    A bandeja do sistema não está disponível nesta sessão.
                  </p>
                )}
                <p className="keep-alive-note">
                  O microfone segue o controle de escuta do chat. No login, o J mantém a última
                  escolha.
                </p>
              </fieldset>
            )}
            <div className="dashboard-note">
              <span className="note-icon">i</span>
              <p>
                O histórico salvo é preservado. O envio inclui instruções de sistema e os turnos
                completos mais recentes até um orçamento aproximado de 10 mil caracteres. Caractere
                não equivale a token e o contexto varia por modelo; uma instrução ou pergunta muito
                longa pode exceder o orçamento. Respostas nunca são cortadas.
              </p>
            </div>
          </div>
        )}
        {panel === "project" && (
          <div className="dashboard-content dashboard-project-info" aria-label="Projeto">
            <span className="project-symbol"><Icon name="folder" size={18} /></span>
            <strong>{project?.name ?? "Nenhum projeto selecionado"}</strong>
            {project?.description && <p>{project.description}</p>}
            <button type="button" className="outline-action" onClick={() => onShowProjects(project?.id)}>
              {project ? "Ver detalhes" : "Gerenciar projetos"}
            </button>
          </div>
        )}
      </div>
    </aside>
  );
}

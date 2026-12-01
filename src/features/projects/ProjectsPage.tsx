import { useEffect, useRef, useState, type ReactNode } from "react";
import { Icon } from "../../components/Icon";
import { ConversationDialog } from "../chat/ConversationDialog";
import type { StoredConversation } from "../chat/chat.js";
import { ProjectEditor } from "./ProjectEditor";
import { projectsMatching } from "./projectIntent.js";
import {
  chooseProjectFolder,
  openProjectRepository,
  projectError,
  projectFolderStatus,
  runProjectAction,
  type FolderStatus,
  type FolderSuggestion,
  type Project,
  type ProjectAction,
} from "./projectsService";
import type { useProjects } from "./useProjects";

type Props = {
  catalog: ReturnType<typeof useProjects>;
  selected: Project | undefined;
  conversations: StoredConversation[];
  onSelect: (id: number | null) => void;
  onOpenConversation: (id: string) => void;
};

export default function ProjectsPage({ catalog, selected, conversations, onSelect, onOpenConversation }: Props) {
  const [search, setSearch] = useState("");
  const [archived, setArchived] = useState(false);
  const [editor, setEditor] = useState<{ project?: Project; suggestion?: FolderSuggestion }>();
  const [confirmation, setConfirmation] = useState<Project>();
  const [confirmationError, setConfirmationError] = useState("");
  const [picking, setPicking] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const filtered = projectsMatching(catalog.projects, search, archived);
  const favorites = filtered.filter((project) => project.favorite);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    setError("");
    setNotice("");
  }, [selected?.id]);

  async function addProject() {
    setPicking(true);
    setError("");
    try {
      const suggestion = await chooseProjectFolder();
      if (suggestion) setEditor({ suggestion });
    } catch (failure) {
      setError(projectError(failure));
    } finally {
      setPicking(false);
    }
  }

  async function perform(operation: () => Promise<string | void>) {
    setNotice("");
    setError("");
    try {
      const message = await operation();
      if (message) setNotice(message);
    } catch (failure) {
      setError(projectError(failure));
    }
  }

  function openFolder(project: Project) {
    void perform(async () => {
      const result = await runProjectAction(project.id, "open_folder");
      if (result.status !== "success") throw new Error(result.message);
      return result.message;
    });
  }

  function options(project: Project) {
    return (
      <ProjectOptions name={project.name} busy={catalog.saving}>
        {(close) => (
          <>
            <button type="button" onClick={() => { close(); setEditor({ project }); }}>
              Editar
            </button>
            <button type="button" onClick={() => {
              close();
              void perform(async () => {
                await catalog.flags(project.id, { favorite: !project.favorite });
                return project.favorite ? "Projeto removido dos favoritos." : "Projeto adicionado aos favoritos.";
              });
            }}>
              {project.favorite ? "Desfavoritar" : "Favoritar"}
            </button>
            <button type="button" onClick={() => {
              close();
              void perform(async () => {
                await catalog.flags(project.id, { archived: !project.archived });
                return project.archived ? "Projeto desarquivado." : "Projeto arquivado.";
              });
            }}>
              {project.archived ? "Desarquivar" : "Arquivar"}
            </button>
            <button type="button" className="project-danger" onClick={() => {
              close();
              setConfirmationError("");
              setConfirmation(project);
            }}>
              Remover cadastro
            </button>
          </>
        )}
      </ProjectOptions>
    );
  }

  return (
    <section className="projects-page" aria-labelledby="projects-heading">
      <div className="projects-content">
        <header className="projects-heading">
          <div>
            {selected && (
              <button type="button" className="project-back" onClick={() => {
                setArchived(selected.archived);
                onSelect(null);
              }}>
                <span aria-hidden="true">← </span>Todos os projetos
              </button>
            )}
            <h1 id="projects-heading" ref={heading} tabIndex={-1}>{selected?.name ?? "Projetos"}</h1>
            {!selected && <p>Organize pastas existentes e reúna as conversas de cada projeto.</p>}
          </div>
          {!selected && (
            <button
              type="button"
              className="project-primary"
              disabled={catalog.status !== "ready" || picking}
              onClick={() => void addProject()}
            >
              <Icon name="plus" size={16} />{picking ? "Selecionando pasta…" : "Adicionar projeto"}
            </button>
          )}
        </header>

        {error && <p className="project-error" role="alert">{error}</p>}
        {notice && <p className="project-notice" role="status">{notice}</p>}
        {catalog.status === "loading" && <p role="status">Carregando projetos…</p>}
        {catalog.status === "error" && (
          <div className="project-empty-state">
            <p className="project-error" role="alert">{catalog.error}</p>
            <button type="button" className="outline-action" onClick={() => void catalog.reload()}>
              Tentar novamente
            </button>
          </div>
        )}
        {catalog.status === "ready" && (selected ? (
          <ProjectDetails
            key={selected.id + ":" + selected.path}
            project={selected}
            conversations={conversations.filter((item) => catalog.links[item.id] === selected.id)}
            onEdit={() => setEditor({ project: selected })}
            onOpenConversation={onOpenConversation}
            options={options(selected)}
          />
        ) : (
          <>
            <div className="project-filters">
              <label className="project-search">
                <Icon name="search" size={17} />
                <input
                  aria-label="Pesquisar projetos"
                  placeholder="Pesquisar projetos"
                  value={search}
                  onChange={(event) => setSearch(event.target.value)}
                />
              </label>
              <div className="project-filter-buttons" role="group" aria-label="Filtrar projetos">
                <button type="button" aria-pressed={!archived} onClick={() => setArchived(false)}>Ativos</button>
                <button type="button" aria-pressed={archived} onClick={() => setArchived(true)}>Arquivados</button>
              </div>
            </div>
            {favorites.length > 0 && (
              <section aria-labelledby="project-favorites-title" className="project-favorites">
                <h2 id="project-favorites-title">Favoritos</h2>
                <ul>
                  {favorites.map((project) => (
                    <li key={project.id}>
                      <button type="button" onClick={() => onSelect(project.id)}>
                        <span aria-hidden="true">★</span> {project.name}
                      </button>
                    </li>
                  ))}
                </ul>
              </section>
            )}
            {filtered.length === 0 ? (
              <div className="project-empty-state">
                <Icon name="folder" size={24} />
                <h2>{search.trim() ? "Nenhum resultado" : archived ? "Nenhum projeto arquivado" : "Nenhum projeto ativo"}</h2>
                <p>{search.trim() ? "Experimente outro termo." : archived ? "Projetos arquivados aparecem aqui." : "Use Adicionar projeto para vincular uma pasta do computador."}</p>
              </div>
            ) : (
              <ul className="project-list" aria-label={archived ? "Projetos arquivados" : "Projetos ativos"}>
                {filtered.map((project) => (
                  <li key={project.id} className="project-card">
                    <div className="project-card-heading">
                      <span className="project-symbol"><Icon name="folder" size={18} /></span>
                      <h2>
                        <button type="button" onClick={() => onSelect(project.id)}>{project.name}</button>
                      </h2>
                      <ProjectBadges project={project} />
                    </div>
                    {project.description && <p>{project.description}</p>}
                    <ProjectTags project={project} />
                    <div className="project-actions">
                      <button type="button" className="outline-action" onClick={() => openFolder(project)}>Abrir pasta</button>
                      {options(project)}
                    </div>
                  </li>
                ))}
              </ul>
            )}
          </>
        ))}
      </div>
      {editor && (
        <ProjectEditor
          {...editor}
          onClose={() => setEditor(undefined)}
          onSave={async (input) => {
            const saved = await catalog.save(editor.project?.id ?? null, input);
            setEditor(undefined);
            onSelect(saved.id);
          }}
        />
      )}
      {confirmation && (
        <ConversationDialog
          labelId="remove-project-title"
          descriptionId="remove-project-description"
          onDismiss={() => !catalog.saving && setConfirmation(undefined)}
        >
          <h2 id="remove-project-title">Remover cadastro de {confirmation.name}?</h2>
          <p id="remove-project-description">A pasta, os arquivos e as conversas serão preservados. Os vínculos com este projeto serão removidos.</p>
          {confirmationError && <p role="alert" className="project-error">{confirmationError}</p>}
          <div className="rename-dialog-actions">
            <button type="button" autoFocus disabled={catalog.saving} onClick={() => setConfirmation(undefined)}>Cancelar</button>
            <button type="button" className="destructive" disabled={catalog.saving} onClick={() => {
              setConfirmationError("");
              void catalog.remove(confirmation.id).then(() => {
                setConfirmation(undefined);
                if (selected?.id === confirmation.id) onSelect(null);
                else window.requestAnimationFrame(() => heading.current?.focus({ preventScroll: true }));
              }, (failure: unknown) => setConfirmationError(projectError(failure)));
            }}>
              Remover cadastro
            </button>
          </div>
        </ConversationDialog>
      )}
    </section>
  );
}

function ProjectOptions({
  name, busy, children,
}: {
  name: string;
  busy: boolean;
  children: (close: () => void) => ReactNode;
}) {
  const details = useRef<HTMLDetailsElement>(null);
  const summary = useRef<HTMLElement>(null);
  const close = () => {
    if (details.current) details.current.open = false;
    summary.current?.focus();
  };
  return (
    <details ref={details} className="project-options" onKeyDown={(event) => {
      if (event.key !== "Escape" || !details.current?.open) return;
      event.preventDefault();
      close();
    }}>
      <summary ref={summary} aria-label={`Opções de ${name}`}>
        <Icon name="more" size={17} /> Opções
      </summary>
      <fieldset disabled={busy}>{children(close)}</fieldset>
    </details>
  );
}

function ProjectTags({ project }: { project: Project }) {
  if (!project.category && !project.technologies.length) return null;
  return (
    <ul className="project-tags" aria-label="Categoria e tecnologias">
      {project.category && <li data-category="true">{project.category}</li>}
      {project.technologies.map((technology) => <li key={technology}>{technology}</li>)}
    </ul>
  );
}

function ProjectBadges({ project }: { project: Project }) {
  if (!project.favorite && !project.archived) return null;
  return (
    <div className="project-badges">
      {project.favorite && <span><span aria-hidden="true">★ </span>Favorito</span>}
      {project.archived && <span>Arquivado</span>}
    </div>
  );
}

function ProjectDetails({
  project, conversations, options, onEdit, onOpenConversation,
}: {
  project: Project;
  conversations: StoredConversation[];
  options: ReactNode;
  onEdit: () => void;
  onOpenConversation: Props["onOpenConversation"];
}) {
  const [folder, setFolder] = useState<FolderStatus>();
  const [folderError, setFolderError] = useState("");
  const [folderChecks, setFolderChecks] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [readme, setReadme] = useState<{ content: string; truncated: boolean }>();

  useEffect(() => {
    let current = true;
    void projectFolderStatus(project.id).then(
      (value) => { if (current) setFolder(value); },
      (failure) => { if (current) setFolderError(projectError(failure)); },
    );
    return () => { current = false; };
  }, [project.id, folderChecks]);

  async function perform(action: ProjectAction | "repository") {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (action === "repository") {
        await openProjectRepository(project.id);
        setNotice("Abertura do repositório solicitada ao navegador.");
      } else {
        const result = await runProjectAction(project.id, action);
        if (result.status !== "success") throw new Error(result.message);
        if (action === "read_readme") {
          setReadme({ content: result.content ?? "", truncated: result.truncated });
          setNotice("README carregado.");
        } else setNotice(result.message);
      }
    } catch (failure) {
      setError(projectError(failure));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="project-details">
      <ProjectBadges project={project} />
      {project.description && <p className="project-description">{project.description}</p>}
      <ProjectTags project={project} />
      <dl>
        <dt>Pasta</dt>
        <dd><code>{project.path}</code></dd>
        {project.repositoryUrl && <><dt>Repositório</dt><dd>{project.repositoryUrl}</dd></>}
      </dl>
      {!folder && !folderError && <p className="project-muted" role="status">Verificando a pasta…</p>}
      {folderError && <p className="project-error" role="alert">{folderError}</p>}
      <div className="project-actions">
        <button type="button" className="project-primary" disabled={!folder || busy} onClick={() => void perform("open_code")}>Abrir no VS Code</button>
        <button type="button" className="outline-action" disabled={!folder || busy} onClick={() => void perform("open_folder")}>Abrir pasta</button>
        <button type="button" className="outline-action" onClick={onEdit}>{folderError ? "Editar ou alterar pasta" : "Editar projeto"}</button>
        {folderError && (
          <button type="button" className="outline-action" onClick={() => {
            setFolderError("");
            setFolderChecks((checks) => checks + 1);
          }}>
            Verificar pasta novamente
          </button>
        )}
        {project.repositoryUrl && (
          <button type="button" className="outline-action" disabled={busy} onClick={() => void perform("repository")}>Abrir repositório</button>
        )}
        {folder?.readmeName && (
          <button type="button" className="outline-action" disabled={busy} onClick={() => void perform("read_readme")}>Ler README</button>
        )}
        {options}
      </div>
      {busy && <p className="project-muted" role="status">Aguarde…</p>}
      {error && <p className="project-error" role="alert">{error}</p>}
      {notice && <p className="project-notice" role="status">{notice}</p>}
      {readme && (
        <section className="project-readme" aria-labelledby="project-readme-title">
          <h2 id="project-readme-title">{folder?.readmeName ?? "README"}</h2>
          {readme.truncated && <p className="project-muted">Mostrando o início do arquivo.</p>}
          <pre tabIndex={0}>{readme.content || "(Arquivo vazio)"}</pre>
        </section>
      )}
      <section className="project-conversations" aria-labelledby="project-conversations-title">
        <h2 id="project-conversations-title">Conversas vinculadas</h2>
        {conversations.length ? (
          <ul>
            {conversations.map((conversation) => (
              <li key={conversation.id}>
                <button type="button" onClick={() => onOpenConversation(conversation.id)}>
                  <Icon name="chat" size={16} />{conversation.title || "Conversa sem título"}
                  {conversation.archived && <span> · Arquivada</span>}
                </button>
              </li>
            ))}
          </ul>
        ) : <p className="project-muted">Para adicionar uma conversa, selecione o projeto no próprio chat.</p>}
      </section>
    </div>
  );
}

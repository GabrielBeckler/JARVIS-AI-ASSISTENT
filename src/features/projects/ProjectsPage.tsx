import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from "react";
import { Icon } from "../../components/Icon";
import { PopupMenu } from "../../components/PopupMenu";
import { ConversationDialog } from "../chat/ConversationDialog";
import type { StoredConversation } from "../chat/chat.js";
import { GithubCalendar } from "../github/GithubCalendar";
import { githubTime, looksLikeGithub } from "../github/githubService";
import type { useGithub } from "../github/useGithub";
import { ProjectEditor, githubVisibility } from "./ProjectEditor";
import { projectsMatching } from "./projectIntent.js";
import {
  openProjectRepository,
  projectError,
  projectFolderStatus,
  projectGitStatus,
  runProjectAction,
  type FolderStatus,
  type GitStatus,
  type Project,
  type ProjectAction,
} from "./projectsService";
import type { useProjects } from "./useProjects";

type Props = {
  catalog: ReturnType<typeof useProjects>;
  github: ReturnType<typeof useGithub>;
  selected: Project | undefined;
  conversations: StoredConversation[];
  onSelect: (id: number | null) => void;
  onOpenConversation: (id: string) => void;
};

export default function ProjectsPage({ catalog, github, selected, conversations, onSelect, onOpenConversation }: Props) {
  const [search, setSearch] = useState("");
  const [archived, setArchived] = useState(false);
  const [editor, setEditor] = useState<{ project?: Project; fetchOnOpen?: boolean }>();
  const [confirmation, setConfirmation] = useState<Project>();
  const [confirmationError, setConfirmationError] = useState("");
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
            <button type="button" role="menuitem" tabIndex={-1} onClick={() => { close(); setEditor({ project }); }}>
              Editar
            </button>
            <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
              close();
              void perform(async () => {
                await catalog.flags(project.id, { favorite: !project.favorite });
                return project.favorite ? "Projeto removido dos favoritos." : "Projeto adicionado aos favoritos.";
              });
            }}>
              {project.favorite ? "Desfavoritar" : "Favoritar"}
            </button>
            <button type="button" role="menuitem" tabIndex={-1} onClick={() => {
              close();
              void perform(async () => {
                await catalog.flags(project.id, { archived: !project.archived });
                if (!selected) {
                  window.requestAnimationFrame(() => {
                    if (document.activeElement === document.body) {
                      heading.current?.focus({ preventScroll: true });
                    }
                  });
                }
                return project.archived ? "Projeto desarquivado." : "Projeto arquivado.";
              });
            }}>
              {project.archived ? "Desarquivar" : "Arquivar"}
            </button>
            <button type="button" role="menuitem" tabIndex={-1} className="destructive" onClick={() => {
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
              disabled={catalog.status !== "ready"}
              onClick={() => setEditor({})}
            >
              <Icon name="plus" size={16} />Adicionar projeto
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
            onUpdateGithub={() => setEditor({ project: selected, fetchOnOpen: true })}
            onOpenConversation={onOpenConversation}
            options={options(selected)}
          />
        ) : (
          <>
            <GithubCalendar github={github} />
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
                <p>{search.trim() ? "Experimente outro termo." : archived ? "Projetos arquivados aparecem aqui." : "Adicione uma pasta do computador ou um repositório GitHub."}</p>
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
                    {!project.path && <p>Sem pasta local vinculada</p>}
                    <ProjectTags project={project} />
                    <div className="project-actions">
                      {project.path && <button type="button" className="outline-action" onClick={() => openFolder(project)}>Abrir pasta</button>}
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
  name,
  busy,
  children,
}: {
  name: string;
  busy: boolean;
  children: (close: () => void) => ReactNode;
}) {
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const [open, setOpen] = useState<"first" | "last" | null>(null);
  const label = `Opções de ${name}`;
  const dismiss = useCallback((restoreFocus: boolean) => {
    setOpen(null);
    if (restoreFocus) trigger.current?.focus({ preventScroll: true });
  }, []);

  return (
    <>
      <button
        type="button"
        className="project-options"
        ref={trigger}
        aria-label={label}
        aria-haspopup="menu"
        aria-expanded={open !== null}
        aria-controls={open ? menuId : undefined}
        aria-disabled={busy || undefined}
        onClick={(event) => {
          event.stopPropagation();
          if (open) dismiss(true);
          else if (!busy) setOpen("first");
        }}
        onKeyDown={(event) => {
          if (event.key === "Escape" && open) {
            event.preventDefault();
            event.stopPropagation();
            dismiss(true);
          } else if (!busy && (event.key === "ArrowDown" || event.key === "ArrowUp")) {
            event.preventDefault();
            setOpen(event.key === "ArrowUp" ? "last" : "first");
          }
        }}
      >
        <Icon name="more" size={17} /> Opções
      </button>
      {open && trigger.current && (
        <PopupMenu
          id={menuId}
          anchor={trigger.current}
          label={label}
          focusLast={open === "last"}
          onDismiss={dismiss}
        >
          {children(() => dismiss(true))}
        </PopupMenu>
      )}
    </>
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
  project, conversations, options, onEdit, onUpdateGithub, onOpenConversation,
}: {
  project: Project;
  conversations: StoredConversation[];
  options: ReactNode;
  onEdit: () => void;
  onUpdateGithub: () => void;
  onOpenConversation: Props["onOpenConversation"];
}) {
  const [folder, setFolder] = useState<FolderStatus>();
  const [git, setGit] = useState<GitStatus | null>();
  const [gitError, setGitError] = useState("");
  const [folderError, setFolderError] = useState("");
  const [folderChecks, setFolderChecks] = useState(0);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [readme, setReadme] = useState<{ content: string; truncated: boolean }>();
  const repoData = project.github;
  const githubLinked = project.repositoryUrl && looksLikeGithub(project.repositoryUrl);

  useEffect(() => {
    if (!project.path) return;
    let current = true;
    void projectFolderStatus(project.id).then(
      (value) => { if (current) setFolder(value); },
      (failure) => { if (current) setFolderError(projectError(failure)); },
    );
    return () => { current = false; };
  }, [project.id, project.path, folderChecks]);

  useEffect(() => {
    if (!folder) return;
    let current = true;
    setGitError("");
    void projectGitStatus(project.id).then(
      (value) => { if (current) setGit(value); },
      (failure) => { if (current) setGitError(projectError(failure)); },
    );
    return () => { current = false; };
  }, [project.id, folder]);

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
        <dd>{project.path ? <code>{project.path}</code> : "Sem pasta local vinculada"}</dd>
        {project.repositoryUrl && <><dt>Repositório</dt><dd>{project.repositoryUrl}</dd></>}
      </dl>
      {project.path && !folder && !folderError && <p className="project-muted" role="status">Verificando a pasta…</p>}
      {!project.path && <p className="project-muted">Os arquivos ainda não foram baixados. Vincule uma pasta para usar as ações locais.</p>}
      {folderError && <p className="project-error" role="alert">{folderError}</p>}
      <div className="project-actions">
        <button type="button" className="project-primary" disabled={!folder || busy} onClick={() => void perform("open_code")}>Abrir no VS Code</button>
        <button type="button" className="outline-action" disabled={!folder || busy} onClick={() => void perform("open_folder")}>Abrir pasta</button>
        <button type="button" className="outline-action" onClick={onEdit}>{folderError ? "Editar ou alterar pasta" : "Editar projeto"}</button>
        {!project.path && <button type="button" className="outline-action" onClick={onEdit}>Vincular pasta local</button>}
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
        {githubLinked && (
          <button type="button" className="outline-action" onClick={onUpdateGithub}>Atualizar dados do GitHub</button>
        )}
        {folder?.readmeName && (
          <button type="button" className="outline-action" disabled={busy} onClick={() => void perform("read_readme")}>Ler README</button>
        )}
        {options}
      </div>
      {busy && <p className="project-muted" role="status">Aguarde…</p>}
      {error && <p className="project-error" role="alert">{error}</p>}
      {notice && <p className="project-notice" role="status">{notice}</p>}
      {githubLinked && (
        <section className="project-github-details" aria-labelledby="project-github-title">
          <h2 id="project-github-title">Repositório GitHub</h2>
          {repoData ? (
            <>
              <dl>
                <dt>Repositório</dt><dd>{repoData.fullName}</dd>
                <dt>Visibilidade</dt><dd>{githubVisibility(repoData.visibility)}</dd>
                {repoData.language && <><dt>Linguagem principal</dt><dd>{repoData.language}</dd></>}
                {repoData.languages.length > 0 && <><dt>Linguagens</dt><dd>{repoData.languages.join(", ")}</dd></>}
                {repoData.topics.length > 0 && <><dt>Tópicos</dt><dd>{repoData.topics.join(", ")}</dd></>}
                {repoData.updatedAt && <><dt>Atualizado no GitHub</dt><dd>{githubTime(repoData.updatedAt)}</dd></>}
              </dl>
              <p className="project-muted">Última importação em {githubTime(repoData.fetchedAt)}</p>
              {Date.now() - repoData.fetchedAt >= 7 * 86400 * 1000 &&
                <p className="project-muted">Esta cópia tem mais de sete dias.</p>}
            </>
          ) : <p className="project-muted">Ainda não há dados importados deste repositório.</p>}
        </section>
      )}
      {gitError && <p className="project-muted" role="status">{gitError}</p>}
      {git && (
        <section className="project-git-details" aria-labelledby="project-git-title">
          <h2 id="project-git-title">Git local</h2>
          <dl>
            {git.branch && <><dt>Branch</dt><dd>{git.branch}</dd></>}
            {git.lastCommit && <><dt>Último commit</dt><dd>{git.lastCommit}</dd></>}
            <dt>Arquivos</dt>
            <dd>{git.changes
              ? git.changes.tracked + git.changes.untracked === 0
                ? "Sem alterações"
                : git.changes.tracked + " rastreados com alterações · " + git.changes.untracked + " não rastreados"
              : "Estado indisponível"}</dd>
            {git.remote && <><dt>Remoto</dt><dd>{git.remote}</dd></>}
          </dl>
        </section>
      )}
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

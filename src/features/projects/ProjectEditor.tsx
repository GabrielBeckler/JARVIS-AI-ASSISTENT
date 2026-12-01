import { useState, type FormEvent } from "react";
import { ConversationDialog } from "../chat/ConversationDialog";
import {
  chooseProjectFolder,
  projectError,
  type FolderSuggestion,
  type Project,
  type ProjectInput,
} from "./projectsService";

export function ProjectEditor({
  project,
  suggestion,
  onSave,
  onClose,
}: {
  project?: Project;
  suggestion?: FolderSuggestion;
  onSave: (input: ProjectInput) => Promise<void>;
  onClose: () => void;
}) {
  const [name, setName] = useState(project?.name ?? suggestion?.name ?? "");
  const [path, setPath] = useState(project?.path ?? suggestion?.path ?? "");
  const [description, setDescription] = useState(project?.description ?? "");
  const [category, setCategory] = useState(project?.category ?? "");
  const [technologies, setTechnologies] = useState(
    (project?.technologies ?? suggestion?.technologies ?? []).join(", "),
  );
  const [repositoryUrl, setRepositoryUrl] = useState(project?.repositoryUrl ?? "");
  const [files, setFiles] = useState(suggestion?.files ?? []);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function changeFolder() {
    setBusy(true);
    setError("");
    try {
      const selected = await chooseProjectFolder();
      if (selected) {
        setPath(selected.path);
        setFiles(selected.files);
        if (!name.trim()) setName(selected.name);
      }
    } catch (failure) {
      setError(projectError(failure));
    } finally {
      setBusy(false);
    }
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setError("");
    try {
      await onSave({
        name,
        path,
        description,
        category,
        technologies: technologies.split(","),
        repositoryUrl: repositoryUrl || null,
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
          <code aria-labelledby="project-path-label">{path}</code>
          <button type="button" className="outline-action" disabled={busy} onClick={() => void changeFolder()}>
            Alterar pasta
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
            type="url"
            value={repositoryUrl}
            onChange={(event) => setRepositoryUrl(event.target.value)}
            placeholder="https://"
          />
        </label>
        {error && <p className="project-error" role="alert">{error}</p>}
        <div className="rename-dialog-actions">
          <button type="button" disabled={busy} onClick={onClose}>Cancelar</button>
          <button type="submit" className="rename-save" disabled={busy || !name.trim() || !path}>
            {busy ? "Aguarde…" : "Salvar projeto"}
          </button>
        </div>
      </form>
    </ConversationDialog>
  );
}

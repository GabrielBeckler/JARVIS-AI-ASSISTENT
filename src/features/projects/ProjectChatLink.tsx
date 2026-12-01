import { useState } from "react";
import { Icon } from "../../components/Icon";
import { projectError, type Project } from "./projectsService";

export function ProjectChatLink({
  active, projects, disabled, onLink, onOpen,
}: {
  active: Project | undefined;
  projects: Project[];
  disabled: boolean;
  onLink: (id: number | null) => Promise<void>;
  onOpen: (id: number) => void;
}) {
  const [error, setError] = useState("");
  if (!projects.length) return null;

  return (
    <div className="chat-project">
      <label>
        <Icon name="folder" size={16} />
        <span>Projeto da conversa</span>
        <select
          value={active?.id ?? ""}
          disabled={disabled}
          onChange={(event) => {
            const value = event.target.value;
            setError("");
            void onLink(value ? Number(value) : null).catch((failure: unknown) => {
              setError(projectError(failure));
            });
          }}
        >
          <option value="">Sem projeto</option>
          {projects.map((project) => (
            <option key={project.id} value={project.id}>
              {project.name}{project.archived ? " · Arquivado" : ""}
            </option>
          ))}
        </select>
      </label>
      {active && <button type="button" className="outline-action" onClick={() => onOpen(active.id)}>Ver projeto</button>}
      {error && <p role="alert" className="project-error">{error}</p>}
    </div>
  );
}

import { useCallback, useEffect, useRef, useState } from "react";
import {
  linkProject,
  loadProjects,
  projectError,
  removeProject,
  saveProject,
  setProjectFlags,
  type Project,
  type ProjectCatalog,
  type ProjectInput,
} from "./projectsService";

export function useProjects(ready: boolean) {
  const [catalog, setCatalog] = useState<ProjectCatalog>({
    projects: [],
    links: {},
  });
  const [status, setStatus] = useState<"loading" | "ready" | "error">(
    "loading",
  );
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const locked = useRef(false);

  const reload = useCallback(async () => {
    if (locked.current) return;
    locked.current = true;
    setStatus("loading");
    setError("");
    try {
      setCatalog(await loadProjects());
      setStatus("ready");
    } catch (failure) {
      setError(projectError(failure));
      setStatus("error");
    } finally {
      locked.current = false;
    }
  }, []);

  useEffect(() => {
    if (ready) void reload();
  }, [ready, reload]);

  async function mutate<T>(operation: () => Promise<T>) {
    if (locked.current || status !== "ready")
      throw new Error("O cadastro de projetos está ocupado.");
    locked.current = true;
    setSaving(true);
    try {
      return await operation();
    } finally {
      locked.current = false;
      setSaving(false);
    }
  }

  function updateProject(project: Project) {
    setCatalog((current) => ({
      ...current,
      projects: [
        ...current.projects.filter((item) => item.id !== project.id),
        project,
      ].sort(
        (left, right) =>
          left.name.localeCompare(right.name, "pt-BR") || left.id - right.id,
      ),
    }));
    return project;
  }

  return {
    ...catalog,
    status,
    error,
    saving,
    reload,
    save: (id: number | null, input: ProjectInput) =>
      mutate(async () => updateProject(await saveProject(id, input))),
    flags: (id: number, flags: { favorite?: boolean; archived?: boolean }) =>
      mutate(async () => updateProject(await setProjectFlags(id, flags))),
    remove: (id: number) =>
      mutate(async () => {
        await removeProject(id);
        setCatalog((current) => ({
          projects: current.projects.filter((project) => project.id !== id),
          links: Object.fromEntries(
            Object.entries(current.links).filter(
              ([, projectId]) => projectId !== id,
            ),
          ),
        }));
      }),
    link: (conversationId: string, id: number | null) =>
      mutate(async () => {
        await linkProject(conversationId, id);
        setCatalog((current) => {
          const links = { ...current.links };
          if (id === null) delete links[conversationId];
          else links[conversationId] = id;
          return { ...current, links };
        });
      }),
  };
}

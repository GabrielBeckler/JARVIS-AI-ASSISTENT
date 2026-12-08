import { invoke } from "@tauri-apps/api/core";
import { ensureDatabase, queueChatStoreWrite } from "../chat/chatStore";
import type { LocalToolResult } from "../files/localToolService";
import type { GithubRepository } from "../github/githubService";

export type ProjectInput = {
  name: string;
  path: string | null;
  description: string;
  category: string;
  technologies: string[];
  repositoryUrl: string | null;
  github: GithubRepository | null;
};

export type Project = ProjectInput & {
  id: number;
  favorite: boolean;
  archived: boolean;
};
export type ProjectCatalog = {
  projects: Project[];
  links: Record<string, number>;
};
export type FolderSuggestion = {
  path: string;
  name: string;
  files: string[];
  technologies: string[];
  githubUrl: string | null;
};
export type FolderStatus = { readmeName: string | null };
export type GitStatus = {
  branch: string | null;
  lastCommit: string | null;
  remote: string | null;
  changes: { tracked: number; untracked: number } | null;
};
export type ProjectAction = "open_code" | "open_folder" | "read_readme";

async function call<T>(command: string, args = {}): Promise<T> {
  return invoke<T>(command, { ...args, databaseUrl: await ensureDatabase() });
}

export const loadProjects = () => call<ProjectCatalog>("projects_load");
export const chooseProjectFolder = () =>
  invoke<FolderSuggestion | null>("project_choose_folder");
export const saveProject = (id: number | null, input: ProjectInput) =>
  call<Project>("project_save", { id, input });
export const setProjectFlags = (
  id: number,
  flags: { favorite?: boolean; archived?: boolean },
) => call<Project>("project_flags", { id, ...flags });
export const removeProject = (id: number) =>
  call<void>("project_remove", { id });
export const linkProject = (conversationId: string, projectId: number | null) =>
  queueChatStoreWrite(() =>
    call<void>("project_link_conversation", { conversationId, projectId }),
  );
export const projectFolderStatus = (id: number) =>
  call<FolderStatus>("project_folder_status", { id });
export const projectGitStatus = (id: number) =>
  call<GitStatus | null>("project_git_status", { id });
export const runProjectAction = (id: number, action: ProjectAction) =>
  call<LocalToolResult>("project_action", { id, action });
export const openProjectRepository = (id: number) =>
  call<void>("project_open_repository", { id });

export function projectError(error: unknown) {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  return "Não foi possível concluir a operação do projeto.";
}

import type { Project } from "./projectsService";

export function projectsMatching(
  projects: Project[],
  search: string,
  archived: boolean,
): Project[];
export function projectRequestFor(
  input: string,
  projects: Project[],
  activeId?: number,
): {
  action: "open_code" | "read_readme";
  projects: Project[];
  choose: boolean;
  message?: string;
} | null;

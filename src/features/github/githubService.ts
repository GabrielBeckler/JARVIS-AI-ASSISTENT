import { invoke } from "@tauri-apps/api/core";

export type GithubRepository = {
  url: string;
  fullName: string;
  name: string;
  description: string | null;
  language: string | null;
  languages: string[];
  topics: string[];
  visibility: string;
  updatedAt: string | null;
  fetchedAt: number;
};

export type GithubConnection = {
  user: { login: string; createdYear: number } | null;
  clientId: string | null;
  verifiedAt: number | null;
};

export type GithubDevice = {
  userCode: string;
  verificationUrl: string;
  expiresAt: number;
  retryAfter: number;
};

type PollResult =
  | { status: "pending"; retryAfter: number }
  | { status: "connected"; connection: GithubConnection };

export const contributionLevels = [
  "NONE",
  "FIRST_QUARTILE",
  "SECOND_QUARTILE",
  "THIRD_QUARTILE",
  "FOURTH_QUARTILE",
] as const;
export type ContributionLevel = (typeof contributionLevels)[number];
export type ContributionDay = {
  date: string;
  weekday: number;
  contributionCount: number;
  contributionLevel: ContributionLevel;
};
export type ContributionCalendar = {
  login: string;
  year: number;
  fetchedAt: number;
  totalContributions: number;
  weeks: { contributionDays: ContributionDay[] }[];
};

export const githubRepository = (url: string) =>
  invoke<GithubRepository>("github_repository", { url });
export const githubConnection = (verify = false) =>
  invoke<GithubConnection>("github_connection", { verify });
export const githubConnect = (clientId: string) =>
  invoke<GithubDevice>("github_connect", { clientId });
export const githubPoll = () => invoke<PollResult>("github_poll");
export const githubCancel = () => invoke<void>("github_cancel");
export const githubDisconnect = () =>
  invoke<GithubConnection>("github_disconnect");
export const githubCalendar = (year: number) =>
  invoke<ContributionCalendar>("github_calendar", { year });

// A quick UI check. Rust validates and canonicalizes the address before making a request.
export const looksLikeGithub = (value: string) =>
  /^(?:https?:\/\/github\.com\/|ssh:\/\/git@github\.com\/|git@github\.com:)/i.test(
    value.trim(),
  );

const dateTimeFormat = new Intl.DateTimeFormat("pt-BR", {
  dateStyle: "short",
  timeStyle: "short",
});
export function githubTime(value: number | string) {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? "Data indisponível"
    : dateTimeFormat.format(date);
}

export function githubError(error: unknown) {
  if (typeof error === "string") return error;
  if (error instanceof Error) return error.message;
  return "Não foi possível concluir a operação do GitHub.";
}

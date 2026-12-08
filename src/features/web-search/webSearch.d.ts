import type { EssayRequest } from "../chat/essayRequest.js";

type HistoryMessage = {
  role: string;
  content: string;
  delivery?: string;
  model?: string;
};
export type WebSource = { title: string; url: string; index?: number };
export type ResearchPlan = {
  topic: string;
  query: string;
  alternate?: string;
  education: boolean;
  youth: boolean;
  detailed: boolean;
  verified: boolean;
};
export function searchQueryFor(
  message: string,
  options?: {
    systemQuestion?: boolean;
    history?: readonly HistoryMessage[];
  },
): string | undefined;
export function planWebResearch(
  content: string,
  history: readonly HistoryMessage[],
  essay: EssayRequest | null,
): ResearchPlan | undefined;
export function appendWebSources(
  answer: string,
  sources?: WebSource[],
  notice?: string,
): string;
export function withoutWebSources(answer: string): string;
export function webSourcesMarkdown(answer: string): string;

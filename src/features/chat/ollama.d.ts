import type { BrowserTarget } from "../browser/browserIntent.js";
import type { OllamaMessage } from "../../services/ollamaService";

export type { OllamaMessage };
export type ChatMetrics = {
  firstContentMs: number | null;
  totalElapsedMs: number | null;
  ollamaTotalMs: number | null;
  tokensPerSecond: number | null;
  searchMs?: number | null;
  contextMs?: number | null;
  generationMs?: number | null;
};
export type StoredMessage = OllamaMessage & {
  id?: string;
  model?: string;
  createdAt?: number;
  requestId?: string;
  delivery?: "pending" | "sent" | "failed";
  metrics?: ChatMetrics;
  selectedBrowserTarget?: BrowserTarget;
};

type OllamaModel = { name?: string; model?: string | null };

export function createLocalChatInstructions(evidence?: {
  clock?: object;
  system?: object;
  hasWebSearch?: boolean;
}): OllamaMessage;
export function isModelInstalled(
  models: readonly OllamaModel[],
  requestedModel: string,
): boolean;
export function toChatContext(
  messages: readonly StoredMessage[],
): OllamaMessage[];
export function limitChatContext(
  messages: readonly StoredMessage[],
  maxChars?: number,
): OllamaMessage[];
export function shouldUseFastMode(
  prompt: string,
  hasHistory?: boolean,
): boolean;
export function resolveChatThinking(
  prompt: string,
  isDictated: boolean,
): false | undefined;

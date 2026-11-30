import { Channel, invoke } from "@tauri-apps/api/core";
import type { WebSource } from "../features/web-search/webSearch.js";

export type OllamaErrorKind =
  | "configuration"
  | "connection"
  | "timeout"
  | "model_not_found"
  | "http"
  | "invalid_response"
  | "empty_response"
  | "channel_closed"
  | "cancelled"
  | "web_search";
export type OllamaError = { kind: OllamaErrorKind; message: string; status: number | null };
export type OllamaModel = { name: string; model?: string | null };
export type OllamaMessage = { role: "system" | "user" | "assistant"; content: string };
export type OllamaChatCompletion = {
  model: string;
  content: string;
  totalDuration: number | null;
  loadDuration: number | null;
  promptEvalDuration: number | null;
  evalDuration: number | null;
  promptEvalCount: number | null;
  evalCount: number | null;
  sources?: WebSource[];
};

export type OllamaRequest = { completion: Promise<OllamaChatCompletion> };

export function normalizeOllamaError(error: unknown): OllamaError {
  if (error && typeof error === "object" && "kind" in error && "message" in error) {
    const value = error as Partial<OllamaError>;
    return {
      kind:
        value.kind &&
        [
          "configuration",
          "connection",
          "timeout",
          "model_not_found",
          "http",
          "invalid_response",
          "empty_response",
          "channel_closed",
          "cancelled",
          "web_search",
        ].includes(value.kind)
          ? value.kind
          : "invalid_response",
      message:
        typeof value.message === "string"
          ? value.message
          : "Falha inesperada na comunicação com o Ollama.",
      status: typeof value.status === "number" ? value.status : null,
    };
  }
  const message =
    typeof error === "string"
      ? error
      : error instanceof Error && error.message.trim()
        ? error.message
        : "Falha inesperada na comunicação com o Ollama.";
  return { kind: "invalid_response", message, status: null };
}

export function listOllamaModels(baseUrl: string): Promise<OllamaModel[]> {
  return invoke<OllamaModel[]>("ollama_list_models", { baseUrl });
}

export function cancelOllamaChat(requestId: string): Promise<boolean> {
  return invoke<boolean>("ollama_cancel_chat", { requestId });
}

export function streamOllamaChat(
  baseUrl: string,
  model: string,
  messages: OllamaMessage[],
  think: boolean | undefined,
  requestId: string,
  keepAlive: string,
  onContent: (content: string) => void,
  webQuery?: string,
  onGenerating?: () => void,
): OllamaRequest {
  const onEvent = new Channel<{ type: "content"; content: string } | { type: "generating" }>(
    (event) => {
      if (event.type === "content") onContent(event.content);
      else onGenerating?.();
    },
  );
  return {
    completion: invoke<OllamaChatCompletion>("ollama_chat", {
      baseUrl,
      model,
      messages,
      think,
      requestId,
      keepAlive,
      onEvent,
      webQuery,
    }),
  };
}

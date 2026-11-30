import type { OllamaMessage, StoredMessage } from "./ollama.js";
import type { SystemSnapshot } from "../system/systemMonitor";
import type { systemQuestionFor } from "../system/systemContext.js";

type ChatPlan = { clock: boolean; system: ReturnType<typeof systemQuestionFor>; webQuery?: string };
export function planChatRequest(content: string, history: readonly StoredMessage[]): ChatPlan;
export function prepareChatRequest(
  content: string,
  history: readonly StoredMessage[],
  plan: ChatPlan,
  options: {
    dictated: boolean;
    getSnapshot: () => Promise<SystemSnapshot>;
    clock?: () => Record<string, string>;
    isCurrent: () => boolean;
  },
): Promise<{ messages: OllamaMessage[]; think: false | undefined } | null>;

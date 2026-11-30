import {
  createLocalChatInstructions,
  limitChatContext,
  resolveChatThinking,
  toChatContext,
} from "./ollama.js";
import {
  isClockQuestion,
  readSystemClock,
  systemEvidence,
  systemQuestionFor,
} from "../system/systemContext.js";
import { searchQueryFor } from "../web-search/webSearch.js";

/** @param {string} content @param {readonly import("./ollama.js").StoredMessage[]} history */
export function planChatRequest(content, history) {
  return {
    clock: isClockQuestion(content),
    system: systemQuestionFor(content, history),
    webQuery: searchQueryFor(content, { history }),
  };
}

/**
 * @param {string} content
 * @param {readonly import("./ollama.js").StoredMessage[]} history
 * @param {ReturnType<typeof planChatRequest>} plan
 * @param {{
 *   dictated: boolean,
 *   getSnapshot: () => Promise<import("../system/systemMonitor").SystemSnapshot>,
 *   clock?: () => Record<string, string>,
 *   isCurrent: () => boolean,
 * }} options
 */
export async function prepareChatRequest(
  content,
  history,
  plan,
  { dictated, getSnapshot, clock = readSystemClock, isCurrent },
) {
  if (!isCurrent()) return null;
  const clockReading = plan.clock ? clock() : undefined;
  let system;
  if (plan.system) {
    let snapshot = null;
    try {
      snapshot = await getSnapshot();
    } catch {
      // An unavailable collector is evidence for this turn.
    }
    if (!isCurrent()) return null;
    system = systemEvidence(plan.system, snapshot);
  }
  const instructions = createLocalChatInstructions({
    clock: clockReading,
    system,
    hasWebSearch: Boolean(plan.webQuery),
  });
  return {
    messages: limitChatContext(
      [instructions, ...toChatContext(history), { role: "user", content }],
      plan.webQuery ? 7_000 : undefined,
    ),
    think: plan.webQuery || plan.clock ? false : resolveChatThinking(content, dictated),
  };
}

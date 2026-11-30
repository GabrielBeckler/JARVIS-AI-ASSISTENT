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
import { planWebResearch } from "../web-search/webSearch.js";
import { essayRequestFor, usesOnlyProvidedText } from "./essayRequest.js";

/** @param {string} content @param {readonly import("./ollama.js").StoredMessage[]} history */
export function planChatRequest(content, history) {
  const essay = essayRequestFor(content);
  const providedOnly = usesOnlyProvidedText(content);
  const research = planWebResearch(content, history, essay);
  return {
    clock: !providedOnly && isClockQuestion(content),
    system: providedOnly ? null : systemQuestionFor(content, history),
    webQuery: research?.query,
    ...(research && { research }),
    ...(essay && { essay: { ...essay, topic: essay.topic || research?.topic } }),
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
  const clockReading = plan.clock || plan.research ? clock() : undefined;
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
    hasWebSearch: Boolean(plan.research),
  });
  return {
    messages: limitChatContext(
      [instructions, ...toChatContext(history), { role: "user", content }],
      plan.essay ? 5_500 : plan.research ? 6_500 : undefined,
    ),
    think:
      plan.research || plan.essay || plan.clock ? false : resolveChatThinking(content, dictated),
  };
}

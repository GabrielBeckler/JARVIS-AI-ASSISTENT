import { browserChoiceFor } from "../browser/browserIntent.js";

export const COMMAND_TOOL_MODEL = "Comandos";

function normalize(text) {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim()
    .replace(/^(?:(?:oi|ei|hey) )?(?:jota|j)(?: |$)/u, "")
    .replace(/^(?:por favor )+/u, "")
    .replace(/(?: (?:por favor|para mim|pra mim))+$/u, "")
    .trim();
}

const explanation = /^(?:como\b|o que\b|voce (?:consegue|pode|sabe)\b|explique\b|nao\b)/u;
const browserDestination = /\b(?:(?:no|pelo) (?:navegador|nave gador|firefox)|na vegador)\b/u;
const appPrefix = /^(?:abra|abre|abrir) (?:(?:o|a|um|uma) )?(?:aplicativ[oa]|app|programa)\b/u;
const reserved =
  /^(?:sim|confirmo|execute|pode abrir|pode executar|cancelar|cancele|desista|(?:(?:abra|escolha|execute) )?(?:a )?opcao(?: .*|$))$/u;

/** @param {string} text */
export function isActivationPhrase(text) {
  const phrase = normalize(text);
  return Boolean(phrase && !explanation.test(phrase) && !reserved.test(phrase));
}

function key(text) {
  return text
    .replace(browserDestination, "no navegador")
    .replace(
      /^(?:abra|abre|abrir)\b(?: (?:o|a|um|uma))?(?: (?:aplicativ[oa]|app|programa))?(?: (?:do|da|de))?(?= |$)/u,
      "abrir",
    );
}

function isRelevant(action, browser, app) {
  return (!browser || action.kind === "site") && (!app || action.kind !== "site");
}

function challenge(commands, forceConfirmation) {
  if (forceConfirmation || commands.length > 1 || commands[0].confirm) {
    return { kind: "offer", commands, uncertain: forceConfirmation };
  }
  return { kind: "run", command: commands[0], confirmed: false };
}

function oneEditApart(left, right) {
  const a = [...left];
  const b = [...right];
  if (a.length > b.length) return oneEditApart(right, left);
  if (a.length < 5 || b.length - a.length > 1) return false;
  let i = 0;
  while (i < a.length && a[i] === b[i]) i += 1;
  if (i === a.length) return true;
  return a.slice(i + (a.length === b.length ? 1 : 0)).join("") === b.slice(i + 1).join("");
}

/** @param {string} text @param {readonly import("./commandsService").CustomCommand[]} commands @param {boolean} fromVoice */
export function matchCustomCommand(text, commands, fromVoice) {
  const normalized = normalize(text);
  if (!isActivationPhrase(text)) return null;
  const browser = browserDestination.test(normalized);
  const app = appPrefix.test(normalized);
  const phrase = key(normalized);
  const candidates = commands.filter(({ action }) => isRelevant(action, browser, app));
  const exact = candidates.filter(({ phrases }) =>
    phrases.some((value) => key(normalize(value)) === phrase),
  );
  const spotifyUnclear =
    /^(?:a vida e spotify|abri lhes platifai|a abrir e spotify|abri o spotifai)$/u.test(normalized);
  if (exact.some(({ enabled }) => enabled))
    return challenge(
      exact.filter(({ enabled }) => enabled),
      spotifyUnclear,
    );
  if (exact.length)
    return {
      kind: "notice",
      message: "O comando correspondente está desativado nas configurações.",
    };

  const mayBeOpening = fromVoice && /^(?:abra|abre|abrir|abri) /u.test(normalized);
  if (spotifyUnclear || mayBeOpening) {
    const comparison = spotifyUnclear ? "abrir spotify" : phrase.replace(/^abri /u, "abrir ");
    const approximations = candidates.filter(
      ({ enabled, action, phrases }) =>
        enabled &&
        (!spotifyUnclear || action.kind !== "site") &&
        phrases.some((value) => {
          const configured = key(normalize(value));
          return (
            configured === comparison ||
            (fromVoice && configured.startsWith("abrir ") && oneEditApart(configured, comparison))
          );
        }),
    );
    if (approximations.length) return challenge(approximations, true);
    if (spotifyUnclear)
      return {
        kind: "notice",
        message:
          "Você quis abrir o aplicativo Spotify? Diga “abrir o aplicativo Spotify” ou especifique o navegador.",
      };
  }
  if (!browser && !app && phrase === "abrir spotify") {
    return {
      kind: "notice",
      message:
        "Cadastre um comando para “abrir Spotify” em Configurações → Comandos, ou especifique o aplicativo ou o navegador.",
    };
  }
  if (phrase === "abrir") return { kind: "notice", message: "O que você quer abrir?" };
  return null;
}

/** @param {string} text @param {number} count */
export function commandDecision(text, count) {
  const answer = normalize(text);
  if (/^(?:nao(?: obrigado)?|cancelar|cancele|desista)$/u.test(answer)) return { kind: "cancel" };
  if (/^(?:sim|sim pode abrir|pode abrir|pode executar|confirmo|execute)$/u.test(answer)) {
    return count === 1 ? { kind: "select", index: 0 } : { kind: "choose" };
  }
  const index = browserChoiceFor(text, count);
  if (index !== null) return { kind: "select", index };
  if (/^(?:(?:abra|escolha|execute) )?(?:a )?opcao\b/u.test(answer)) return { kind: "choose" };
  return null;
}

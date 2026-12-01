export const BROWSER_TOOL_MODEL = "Navegação";

const youtube = "You\\s*Tube";
const browser = "(?:Firefox|nave\\s*gador)";
const place = `(?:(?:no|pelo)\\s+(${browser}|${youtube})|na\\s+vegador)`;
const destination = new RegExp(
  `[\\s,]+(?:(?:em|numa?|na|no)\\s+(?:uma?\\s+)?(nova\\s+(?:aba|janela)|(?:aba|janela)\\s+nova)(?:\\s+(?:do|no)\\s+(?:${browser}|(${youtube})))?|${place})$`,
  "iu",
);
const leadingDestination = new RegExp(`^${place}(?:[\\s,]+|$)`, "iu");
const youtubeName = new RegExp(`^${youtube}$`, "iu");
const mediaName = new RegExp(`^(canal|v[ií]deo)(?:\\s+d[eo]\\s+(${youtube}))?(?:\\s+(.+))?$`, "iu");
const spokenPrefix = /^(?:(?:oi|ei|hey)[\s,!.]+)?(?:jota|j)[\s,!.:—–]+/iu;
const leadingNoise = /^(?:\[[^\]\r\n]{1,80}\][\s,.:…—–]*)+/u;
const commandPunctuation = /[.!?]+$/u;
const commandVerb =
  /^(abra|abre|abrir|pesquise|pesquisa|pesquisar|busque|busca|procure|procura)(?:[\s,]+|$)/iu;
const nextSearch =
  /^(?:uma?\s+)?(?:nova\s+(aba|janela)|(aba|janela)\s+nova)(?:\s+no\s+(?:Firefox|navegador))?[, ]+(?:e\s+)?(?=(?:pesquis(?:e|a|ar)|busque|busca|procur(?:e|a))\b)/iu;
const siteNames = new Map([
  ["chatgpt", ["ChatGPT", "https://chatgpt.com/"]],
  ["youtube", ["YouTube", "https://www.youtube.com/"]],
  ["spotify", ["Spotify", "https://open.spotify.com/"]],
]);

function stripPrefix(content) {
  return content
    .trim()
    .replace(leadingNoise, "")
    .replace(spokenPrefix, "")
    .replace(/^por favor[\s,]+/iu, "");
}

function namedSite(name) {
  const key = name.toLowerCase().replace(/\s+/gu, "");
  const match = siteNames.get(key);
  return match && { label: match[0], url: match[1] };
}

/** @param {string} input @param {boolean} [requireExplicit] @returns {import("./browserIntent.js").BrowserIntent | null} */
function parseCommand(input, requireExplicit = false) {
  const calledByName = spokenPrefix.test(input.trim().replace(leadingNoise, ""));
  const command = stripPrefix(input);
  const verb = command.match(commandVerb);
  if (!verb) return null;
  let opening = /^abr/iu.test(verb[1]);
  let target = command
    .slice(verb[0].length)
    .trim()
    .replace(/[, ]+por favor[.!?]*$/iu, "");
  let mode = /** @type {"tab" | "window"} */ ("tab");
  let explicitBrowser = false;
  let onYouTube = false;
  const sequence = opening ? nextSearch.exec(target) : null;
  if (sequence) {
    mode = (sequence[1] ?? sequence[2]).toLowerCase() === "janela" ? "window" : "tab";
    const search = target.slice(sequence[0].length).match(commandVerb);
    if (!search) return null;
    target = target.slice(sequence[0].length + search[0].length).trim();
    opening = false;
    explicitBrowser = true;
  }
  for (
    let suffix = destination.exec(target.replace(commandPunctuation, ""));
    suffix;
    suffix = destination.exec(target.replace(commandPunctuation, ""))
  ) {
    target = target.slice(0, suffix.index).trim();
    explicitBrowser = true;
    onYouTube ||= Boolean(suffix[2] || youtubeName.test(suffix[3] ?? ""));
    if (suffix[1] && /janela/iu.test(suffix[1])) mode = "window";
  }
  const prefix = leadingDestination.exec(target.replace(commandPunctuation, ""));
  if (prefix) {
    target = target.slice(prefix[0].length).trim();
    explicitBrowser = true;
    onYouTube ||= youtubeName.test(prefix[1] ?? "");
  }

  const plain = target
    .replace(/^(?:pra mim\s+)?(?:(?:o|a|os|as|um|uma)\s+)?/iu, "")
    .replace(commandPunctuation, "")
    .trim();
  const media = mediaName.exec(plain);
  if (media && (onYouTube || media[2])) {
    const isChannel = /^canal$/iu.test(media[1]);
    const query = media[3]?.trim();
    if (!query)
      return {
        kind: "clarify",
        message: isChannel
          ? "Qual canal você quer procurar no YouTube?"
          : "Qual vídeo você quer procurar no YouTube?",
      };
    if (!isChannel && /^(?:de|sobre)\s+/iu.test(query))
      return {
        kind: "search",
        query: query.replace(/^(?:de|sobre)\s+/iu, ""),
        engine: "youtube",
        mode,
      };
    return { kind: "youtube", media: isChannel ? "channel" : "video", query, mode };
  }

  const local =
    /^(?:(?:no|na|nos|nas|em)\s+(?:(?:meu|minha|meus|minhas)\s+)?(?:arquivo|pasta|projeto|computador|documento)\b|(?:(?:o|a|os|as|um|uma|meus|minhas)\s+)?(?:arquivos?|documentos?|pastas?|projetos?)\b)/iu;
  if (!opening) {
    const research =
      /\b(?:(?:na|pela)\s+(?:web|internet)|online|(?:cite|traga|compare|liste|consulte)\s+(?:(?:as?|umas?)\s+)?(?:fontes?|refer[eê]ncias?)|com\s+(?:fontes?|refer[eê]ncias?)|e\s+(?:resuma|explique|compare|me\s+diga|cite|responda))\b/iu;
    if (local.test(target))
      return explicitBrowser
        ? { kind: "clarify", message: "Qual assunto público você quer pesquisar no navegador?" }
        : null;
    if (
      !explicitBrowser &&
      ((requireExplicit && !calledByName) || !/^pesquis/iu.test(verb[1]) || research.test(target))
    )
      return null;
    const query = target.replace(/^(?:sobre|por)\s+/iu, "").trim();
    return query.replace(commandPunctuation, "").trim() && !/^(?:sobre|por)[.!?]*$/iu.test(query)
      ? { kind: "search", query, engine: onYouTube ? "youtube" : "web", mode }
      : { kind: "clarify", message: "Qual assunto você quer pesquisar?" };
  }

  const application = plain.match(
    /^(?:aplicativo(?:\s+de\s+desktop)?|app|programa)(?:\s+(?:do|da|de))?\s+(.+)$/iu,
  );
  if (application && (!requireExplicit || explicitBrowser)) {
    const site = namedSite(application[1]);
    if (site && explicitBrowser) return { kind: "url", ...site, mode };
    if (/^firefox$/iu.test(application[1])) return { kind: "blank", mode };
    const spotify = site?.label === "Spotify";
    return {
      kind: "application",
      mode,
      ...(site && { site }),
      ...(spotify && { application: "spotify" }),
    };
  }
  if (/^(?:nova\s+(?:aba|janela)|(?:aba|janela)\s+nova)$/iu.test(plain))
    return { kind: "blank", mode: /janela/iu.test(plain) ? "window" : mode };
  if (/^(?:firefox|navegador)$/iu.test(plain)) return { kind: "blank", mode };

  // Trailing punctuation in a literal URL belongs to that address unless a destination follows it.
  const address = target.replace(/^(?:(?:o|um)\s+)?(?:site\s+)?/iu, "");
  if (/^www\./iu.test(address)) return { kind: "url", url: `https://${address}`, mode };
  if (/^[a-z][a-z\d+.\-]*:/iu.test(address) && !/^[a-z]:[\\/]/iu.test(address))
    return { kind: "url", url: address, mode };

  const site = namedSite(plain.replace(/^site\s+(?:(?:do|da|de)\s+)?/iu, ""));
  if (site && !onYouTube) return { kind: "url", ...site, mode };
  if (!explicitBrowser && (requireExplicit || !/^site\b/iu.test(plain))) return null;
  if (local.test(target))
    return { kind: "clarify", message: "Qual página pública você quer abrir no Firefox?" };
  if (!plain || /^(?:site|endere[cç]o|p[aá]gina|pesquisa|busca|canal|v[ií]deo)$/iu.test(plain))
    return { kind: "clarify", message: "Qual site ou assunto você quer abrir no navegador?" };
  if (/[;\r\n]|&&|\|\||`|\$\(/u.test(plain))
    return { kind: "clarify", message: "Qual site ou assunto você quer abrir?" };
  const query = plain.replace(/^(?:pesquisa|busca)\s+(?:por|sobre)\s+/iu, "");
  return { kind: "search", query, engine: onYouTube ? "youtube" : "web", mode };
}

/** @param {string} content @returns {import("./browserIntent.js").BrowserIntent | null} */
export function browserRequestFor(content) {
  const direct = parseCommand(content);
  if (direct) return direct;
  // Only recover a complete final command after a speech boundary, never arbitrary embedded verbs.
  if (
    /[“”"«»]/u.test(content) ||
    /\b(?:frase|exemplo|transcreva|copie|citou|disse)\b/iu.test(content)
  )
    return null;
  // A URL or a shell-like separator belongs to a literal input, not a second spoken command.
  const boundary = [...content.matchAll(/(?:…|\.{2,}|[.!?](?=\s)|\r?\n)\s*/gu)].pop();
  if (!boundary || /&&|\|\||`|\$\(/u.test(content)) return null;
  const before = content.slice(0, boundary.index);
  if (/:\/\/|\bn[aã]o\s+(?:abra|abre|abrir|execute|pesquise)\b/iu.test(before)) return null;
  return parseCommand(content.slice(boundary.index + boundary[0].length), true);
}

/** @param {string} content @param {number} count @param {boolean} [acceptConfirmation] */
export function browserChoiceFor(content, count, acceptConfirmation = true) {
  const text = stripPrefix(content).replace(commandPunctuation, "").trim();
  if (
    acceptConfirmation && count === 1 &&
    /^(?:sim|pode abrir|(?:sim[, ]+)?(?:abra|abre|abrir)\s+(?:o site|a pesquisa|os resultados))$/iu.test(
      text,
    )
  )
    return 0;
  const option = text.match(
    /^(?:(?:abra|abre|escolha|quero)\s+)?(?:a\s+)?op[cç][aã]o\s+([1-5]|um|dois|tr[eê]s|quatro|cinco)$/iu,
  );
  const ordinal = text.match(
    /^(?:(?:abra|abre|escolha|quero)\s+)?(?:a\s+)?(primeira|segunda|terceira|quarta|quinta)(?:\s+op[cç][aã]o)?$/iu,
  );
  const words = ["um", "dois", "tres", "quatro", "cinco"];
  const index = option
    ? /^\d$/.test(option[1])
      ? Number(option[1]) - 1
      : words.indexOf(option[1].toLowerCase().normalize("NFD").replace(/\p{M}/gu, ""))
    : ordinal
      ? ["primeira", "segunda", "terceira", "quarta", "quinta"].indexOf(ordinal[1].toLowerCase())
      : -1;
  return index >= 0 && index < count ? index : null;
}

export const BROWSER_TOOL_MODEL = "Navegação";

const youtube = "You\\s*Tube";
const browser = "(?:Firefox|navegador)";
const destination = new RegExp(
  `[\\s,]+(?:(?:em|numa?|na|no)\\s+(?:uma?\\s+)?(nova\\s+(?:aba|janela)|(?:aba|janela)\\s+nova)(?:\\s+(?:do|no)\\s+(?:${browser}|(${youtube})))?|(?:no|pelo)\\s+(${browser}|${youtube}))$`,
  "iu",
);
const spokenPrefix = /^(?:(?:oi|ei|hey)[\s,!.]+)?(?:jota|j)[\s,!.:—–]+/iu;
const leadingDestination = new RegExp(`^(?:no|pelo)\\s+(${browser}|${youtube})[\\s,]+`, "iu");
const commandPunctuation = /[.!?]+$/u;
const siteNames = new Map([
  ["chatgpt", ["ChatGPT", "https://chatgpt.com/"]],
  ["youtube", ["YouTube", "https://www.youtube.com/"]],
]);

function stripPrefix(content) {
  return content
    .trim()
    .replace(spokenPrefix, "")
    .replace(/^por favor[\s,]+/iu, "");
}

function namedSite(name) {
  const key = name.toLowerCase().replace(/\s+/gu, "");
  return siteNames.get(key);
}

/** @param {string} content @returns {import("./browserIntent.js").BrowserIntent | null} */
export function browserRequestFor(content) {
  const command = stripPrefix(content);
  const verb = command.match(
    /^(abra|abre|abrir|pesquise|pesquisa|pesquisar|busque|busca|procure|procura)(?:[\s,]+|$)/iu,
  );
  if (!verb) return null;
  const opening = /^abr/iu.test(verb[1]);
  let target = command
    .slice(verb[0].length)
    .trim()
    .replace(/[, ]+por favor[.!?]*$/iu, "");
  let mode = /** @type {"tab" | "window"} */ ("tab");
  let explicitBrowser = false;
  let onYouTube = false;
  for (
    let suffix = destination.exec(target.replace(commandPunctuation, ""));
    suffix;
    suffix = destination.exec(target.replace(commandPunctuation, ""))
  ) {
    target = target.slice(0, suffix.index).trim();
    explicitBrowser = true;
    onYouTube ||= Boolean(suffix[2] || new RegExp(`^${youtube}$`, "iu").test(suffix[3] ?? ""));
    if (suffix[1] && /janela/iu.test(suffix[1])) mode = "window";
  }
  const prefix = leadingDestination.exec(target);
  if (prefix) {
    target = target.slice(prefix[0].length);
    explicitBrowser = true;
    onYouTube ||= new RegExp(`^${youtube}$`, "iu").test(prefix[1]);
  }

  if (!opening) {
    const local =
      /^(?:(?:no|na|nos|nas|em)\s+(?:(?:meu|minha|meus|minhas)\s+)?(?:arquivo|pasta|projeto|computador|documento)|(?:o|a|os|as|meus|minhas)\s+(?:arquivos?|documentos?|pastas?|projetos?))/iu;
    const research =
      /\b(?:(?:na|pela)\s+(?:web|internet)|online|(?:cite|traga|compare|liste|consulte)\s+(?:(?:as?|umas?)\s+)?(?:fontes?|refer[eê]ncias?)|com\s+(?:fontes?|refer[eê]ncias?)|e\s+(?:resuma|explique|compare|me\s+diga|cite|responda))\b/iu;
    if (!explicitBrowser && (local.test(target) || research.test(target))) return null;
    if (!explicitBrowser && !/^pesquis/iu.test(verb[1])) return null;
    const query = target
      .replace(/^sobre\s+/iu, "")
      .replace(/^por\s+/iu, "")
      .trim();
    return query
      ? { kind: "search", query, engine: onYouTube ? "youtube" : "web", mode }
      : explicitBrowser
        ? { kind: "clarify", message: "Qual assunto você quer pesquisar no Firefox?" }
        : null;
  }

  target = target.replace(/^(?:pra mim\s+)?(?:(?:o|a|um|uma)\s+)?/iu, "");
  const plain = target.replace(commandPunctuation, "").trim();
  const application = plain.match(
    /^(?:aplicativo(?:\s+de\s+desktop)?|app|programa)(?:\s+(?:do|da|de))?\s+(.+)$/iu,
  );
  if (application) {
    const appSite = namedSite(application[1]);
    if (appSite && explicitBrowser) {
      return { kind: "url", url: appSite[1], label: appSite[0], mode };
    }
    if (/^firefox$/iu.test(application[1])) return { kind: "blank", mode };
    return {
      kind: "application",
      ...(appSite && { site: { label: appSite[0], url: appSite[1] } }),
      mode,
    };
  }
  if (/^(?:nova\s+(?:aba|janela)|(?:aba|janela)\s+nova)$/iu.test(plain))
    return { kind: "blank", mode: /janela/iu.test(plain) ? "window" : mode };
  if (/^firefox$/iu.test(plain)) return { kind: "blank", mode };

  // Let explicit URLs reach backend validation, including unsupported schemes.
  const address = target.replace(/^site\s+/iu, "");
  if (/^www\./iu.test(address)) return { kind: "url", url: `https://${address}`, mode };
  if (/^[a-z][a-z\d+.\-]*:/iu.test(address) && !/^[a-z]:[\\/]/iu.test(address))
    return { kind: "url", url: address, mode };

  const media = plain.match(
    new RegExp(`^(canal|v[ií]deo)(?:\\s+d[eo]\\s+${youtube})?\\s+(.+)$`, "iu"),
  );
  if (media && (onYouTube || new RegExp(`^\\S+\\s+d[eo]\\s+${youtube}\\s`, "iu").test(plain)))
    return {
      kind: "youtube",
      media: /^canal$/iu.test(media[1]) ? "channel" : "video",
      query: media[2],
      mode,
    };

  const site = namedSite(plain.replace(/^site\s+(?:(?:do|da|de)\s+)?/iu, ""));
  if (site) return { kind: "url", url: site[1], label: site[0], mode };
  return explicitBrowser || /^site\b/iu.test(plain)
    ? { kind: "clarify", message: "Informe o endereço HTTP ou HTTPS do site que você quer abrir." }
    : null;
}

/** @param {string} content @param {number} count */
export function browserChoiceFor(content, count) {
  const text = stripPrefix(content).replace(commandPunctuation, "").trim();
  if (
    count === 1 &&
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

/** @param {import("./browserIntent.js").BrowserIntent} intent */
export function browserHistoryText(intent) {
  switch (intent.kind) {
    case "url":
      return intent.label ? `Abrir ${intent.label} no Firefox.` : "Abrir um endereço no Firefox.";
    case "search":
      return "Abrir uma pesquisa no Firefox.";
    case "youtube":
      return intent.media === "channel"
        ? "Localizar um canal no YouTube."
        : "Localizar um vídeo no YouTube.";
    case "blank":
      return intent.mode === "window"
        ? "Abrir uma nova janela do Firefox."
        : "Abrir uma nova aba do Firefox.";
    case "application":
      return "Abrir um aplicativo de desktop.";
    case "clarify":
      return "Pedido de navegação no Firefox.";
  }
}

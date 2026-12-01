import { invoke } from "@tauri-apps/api/core";
/** @typedef {import("./browserIntent.js").BrowserTarget} BrowserTarget */
/** @typedef {import("./browserService.js").BrowserOption} BrowserOption */

/** @param {BrowserTarget} target */
function describe(target) {
  if (target.kind === "url") return target.label ? `de ${target.label}` : "do endereço solicitado";
  if (target.kind === "search")
    return target.engine === "youtube"
      ? "dos resultados de busca no YouTube"
      : "da página de resultados da busca";
  return "da página em branco";
}

/**
 * @param {import("./browserIntent.js").BrowserIntent} request
 * @param {string} requestId
 * @param {() => boolean} isCurrent
 * @param {typeof invoke} [call]
 * @returns {Promise<{message: string, options?: BrowserOption[]} | null>}
 */
export async function runBrowserRequest(request, requestId, isCurrent, call = invoke) {
  if (!isCurrent()) return null;
  if (request.kind === "clarify") return { message: request.message };
  if (request.kind === "application") {
    if (request.application) {
      const result = await call("browser_open_application", {
        application: request.application,
        requestId,
      });
      if (!isCurrent()) return null;
      if (result === "launched") return { message: "Solicitei a abertura do aplicativo Spotify." };
      if (result !== "unavailable")
        throw new Error("Resposta inesperada do lançador de aplicativos.");
    }
    if (!request.site) {
      return {
        message: "O J pode abrir os aplicativos de desktop Firefox e Spotify.",
      };
    }
    const { label, url } = request.site;
    return {
      message: request.application
        ? `Não encontrei o aplicativo ${label} instalado. Quer abrir o site?`
        : `A abertura do aplicativo ${label} ainda está indisponível no J. Quer abrir o site?`,
      options: [
        {
          title: `Abrir o site do ${label}`,
          url,
          target: { kind: "url", url, label, mode: request.mode },
        },
      ],
    };
  }
  /** @type {BrowserTarget} */
  let target;
  let mediaLabel;
  if (request.kind === "youtube") {
    const lookup = await call("browser_find_youtube", {
      query: request.query,
      media: request.media,
      requestId,
    });
    if (!isCurrent()) return null;
    mediaLabel =
      request.media === "channel" ? "do canal do YouTube" : "da página do vídeo no YouTube";
    /** @param {{title: string, url: string}} candidate @returns {BrowserOption} */
    const toOption = ({ title, url }) => ({
      title,
      url,
      target: { kind: "url", url, mode: request.mode },
    });
    const searchOption = {
      title: "Pesquisar no YouTube",
      target: { kind: "search", query: request.query, engine: "youtube", mode: request.mode },
    };
    if (lookup.status === "choices") {
      return {
        message:
          lookup.candidates.length > 1
            ? "Encontrei mais de uma página plausível. Escolha uma opção para abrir no Firefox."
            : "Encontrei uma página parecida. Confira a opção ou pesquise diretamente no YouTube.",
        options: [...lookup.candidates.slice(0, 4).map(toOption), searchOption],
      };
    }
    if (lookup.status !== "found") {
      return {
        message:
          lookup.status === "unavailable"
            ? "O serviço de pesquisa está indisponível. Quer abrir a página de resultados do YouTube?"
            : "A busca não retornou uma correspondência confiável. Quer pesquisar diretamente no YouTube?",
        options: [searchOption],
      };
    }
    target = toOption(lookup.candidate).target;
  } else {
    target = request;
  }

  if (!isCurrent()) return null;
  await call("browser_open", { target, mode: target.mode, requestId });
  if (!isCurrent()) return null;
  const place = target.mode === "window" ? "em uma nova janela" : "em uma nova aba";
  return { message: `Solicitei ao Firefox a abertura ${mediaLabel ?? describe(target)} ${place}.` };
}

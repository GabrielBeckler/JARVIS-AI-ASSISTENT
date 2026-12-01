import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BROWSER_TOOL_MODEL,
  browserChoiceFor,
  browserRequestFor,
} from "../src/features/browser/browserIntent.js";
import { toChatContext } from "../src/features/chat/ollama.js";
import { planChatRequest } from "../src/features/chat/chatRequest.js";

test("encaminha os comandos explícitos de texto e voz para o Firefox", () => {
  assert.deepEqual(browserRequestFor("Jota, abra o ChatGPT no navegador."), {
    kind: "url",
    url: "https://chatgpt.com/",
    label: "ChatGPT",
    mode: "tab",
  });
  assert.equal(browserRequestFor("Oi, Jota! abre o You Tube.").label, "YouTube");
  assert.equal(
    browserRequestFor("Ei, Jota, abra https://www.mozilla.org no Firefox.").url,
    "https://www.mozilla.org",
  );
  assert.deepEqual(browserRequestFor("Jota, pesquise inteligência artificial na educação."), {
    kind: "search",
    query: "inteligência artificial na educação.",
    engine: "web",
    mode: "tab",
  });
  assert.deepEqual(browserRequestFor("Jota, pesquise receitas de pão em uma nova janela."), {
    kind: "search",
    query: "receitas de pão",
    engine: "web",
    mode: "window",
  });
  assert.equal(browserRequestFor("Abrir uma nova aba no Firefox.").mode, "tab");
  assert.equal(browserRequestFor("Abre o Firefox numa nova janela.").mode, "window");
  assert.equal(browserRequestFor("Abra o ChatGPT em uma nova janela do Firefox.").mode, "window");
  assert.equal(browserRequestFor("Busque vídeos de pão no YouTube.").engine, "youtube");
  assert.equal(browserRequestFor("Jota. Abra no Firefox o ChatGPT.").label, "ChatGPT");
  assert.equal(
    browserRequestFor("Ei, Jota, busque no YouTube por pão caseiro").query,
    "pão caseiro",
  );
});

test("distingue uma página de canal, de vídeo e de aplicativo de desktop", () => {
  assert.deepEqual(browserRequestFor("Jota, abra o canal Alô Zoca no YouTube."), {
    kind: "youtube",
    query: "Alô Zoca",
    media: "channel",
    mode: "tab",
  });
  assert.deepEqual(
    browserRequestFor("Ei, Jota, abre o vídeo Receita de pão no YouTube numa janela nova"),
    {
      kind: "youtube",
      query: "Receita de pão",
      media: "video",
      mode: "window",
    },
  );
  const desktop = browserRequestFor("Abra o aplicativo ChatGPT");
  assert.equal(desktop.kind, "application");
  assert.equal(desktop.site.label, "ChatGPT");
  assert.equal(browserRequestFor("Abra o aplicativo Planilha Interna").site, undefined);
  assert.equal(browserRequestFor("Abra o arquivo video.mp4"), null);
});

test("perguntas, ações em arquivos e pedidos de evidências mantêm o fluxo atual", () => {
  for (const statement of [
    "Como abrir o Firefox?",
    "Explique como pesquisar no YouTube.",
    "O que é o ChatGPT?",
    "Pesquise na internet sobre Fedora.",
    "Pesquise inteligência artificial na educação e cite fontes.",
    "Pesquise no meu arquivo as informações do projeto.",
    "Procure o arquivo de projetos.",
    "Não abra o YouTube.",
  ]) {
    assert.equal(browserRequestFor(statement), null, statement);
  }
  assert.ok(planChatRequest("Pesquise na internet sobre o lançamento de GTA VI.", []).webQuery);
});

test("uma opção exige uma indicação explícita e válida", () => {
  assert.equal(browserChoiceFor("Jota, abra a opção dois", 3), 1);
  assert.equal(browserChoiceFor("Ei, Jota, escolha a terceira opção.", 3), 2);
  assert.equal(browserChoiceFor("Sim, abra o site.", 1), 0);
  assert.equal(browserChoiceFor("sim", 2), null);
  assert.equal(browserChoiceFor("Abra o YouTube.", 1), null);
  assert.equal(browserChoiceFor("opção 3", 2), null);
});

test("mantém a mensagem original fora do contexto do modelo quando o J usa a ferramenta", () => {
  const original = "  Abra https://example.test/?token=segredo#sessao no Firefox  ";
  const command = browserRequestFor(original);
  assert.equal(command.url, "https://example.test/?token=segredo#sessao");
  const injection = browserRequestFor("Abra javascript:alert(1) no Firefox.");
  assert.equal(injection.url, "javascript:alert(1)");
  assert.equal(browserRequestFor("Abra file:///home/user/segredo.txt no Firefox.").kind, "url");
  assert.deepEqual(
    toChatContext([
      {
        role: "user",
        content: original,
        model: BROWSER_TOOL_MODEL,
        requestId: "browser",
      },
      { role: "assistant", content: "Solicitei abertura", requestId: "browser" },
      { role: "user", content: "Oi", requestId: "chat" },
    ]),
    [{ role: "user", content: "Oi" }],
  );
});

test("a procura de mídia abre um resultado único com o modo pedido", async () => {
  const { runBrowserRequest } = await import("../src/features/browser/browserService.js");
  const requested = browserRequestFor("Abra o canal Alô Zoca no YouTube em uma nova janela");
  const calls = [];
  const result = await runBrowserRequest(
    requested,
    "request",
    () => true,
    async (command, args) => {
      calls.push([command, args]);
      return {
        status: "found",
        candidate: { title: "Alô Zoca", url: "https://www.youtube.com/@alozoca" },
      };
    },
  );
  assert.equal(calls[0][0], "browser_find_youtube");
  assert.deepEqual(calls[1], [
    "browser_open",
    {
      target: { kind: "url", url: "https://www.youtube.com/@alozoca", mode: "window" },
      mode: "window",
      requestId: "request",
    },
  ]);
  assert.match(result.message, /solicitei.*canal.*nova janela/i);
});

test("retém opções ambíguas e o fallback do YouTube até a escolha", async () => {
  const { runBrowserRequest } = await import("../src/features/browser/browserService.js");
  const requested = browserRequestFor("Abra o canal Alô Zoca no YouTube");
  const candidates = [
    { title: "Alô Zoca", url: "https://www.youtube.com/@alozoca" },
    { title: "Alô Zoca Oficial", url: "https://www.youtube.com/@alozocaoficial" },
  ];
  for (const status of ["choices", "missing", "unavailable"]) {
    const result = await runBrowserRequest(
      requested,
      "request",
      () => true,
      async (command) => {
        assert.equal(command, "browser_find_youtube");
        return { status, candidates };
      },
    );
    if (status === "choices") {
      assert.deepEqual(
        result.options.slice(0, 2).map(({ title, url }) => ({ title, url })),
        candidates,
      );
      assert.equal(result.options[2].target.engine, "youtube");
    } else {
      assert.equal(result.options[0].target.engine, "youtube");
      assert.equal(result.options[0].target.query, "Alô Zoca");
      assert.match(
        result.message,
        status === "missing" ? /correspondência confiável/iu : /indisponível/iu,
      );
    }
  }
  const application = browserRequestFor("Abra o aplicativo ChatGPT");
  const prompt = await runBrowserRequest(
    application,
    "desktop",
    () => true,
    async () => {
      assert.fail("uma solicitação de app não pode abrir o site sozinha");
    },
  );
  assert.equal(prompt.options[0].target.url, "https://chatgpt.com/");
});

test("cancelar ou trocar de conversa antes do resultado impede a abertura", async () => {
  const { runBrowserRequest } = await import("../src/features/browser/browserService.js");
  const requested = browserRequestFor("Abra o canal Alô Zoca no YouTube");
  let selectedConversation = "first";
  let finishLookup;
  const lookup = new Promise((resolve) => {
    finishLookup = resolve;
  });
  const result = runBrowserRequest(
    requested,
    "request",
    () => selectedConversation === "first",
    async (command) => {
      assert.equal(command, "browser_find_youtube");
      return lookup;
    },
  );
  selectedConversation = "second";
  finishLookup({
    status: "found",
    candidate: { title: "Alô Zoca", url: "https://www.youtube.com/@alozoca" },
  });
  assert.equal(await result, null);
  assert.equal(
    await runBrowserRequest(
      requested,
      "cancelled",
      () => false,
      async () => {
        assert.fail("cancelamento deve impedir o envio");
      },
    ),
    null,
  );
});

test("interpreta pedidos naturais sem confundir assunto, site, aplicativo e instrução", () => {
  const spotify = { kind: "url", url: "https://open.spotify.com/", label: "Spotify", mode: "tab" };
  for (const text of [
    "Jota, abra o Spotify no navegador.",
    "Abre o Spotify no Firefox.",
    "[ruído transcrito] ... abrir Spotify no navegador",
    "Alguém está conversando … abrir Spotify no navegador",
    "Como abro o Spotify? Abra o Spotify no navegador.",
  ])
    assert.deepEqual(browserRequestFor(text), spotify, text);

  for (const text of [
    "Abra uma receita de bolo no navegador.",
    "Jota, abrir receita de bolo na vegador.",
    "Movimento e barulho... Jota, procure receita de bolo no Firefox.",
  ])
    assert.deepEqual(
      browserRequestFor(text),
      {
        kind: "search",
        query: "receita de bolo",
        engine: "web",
        mode: "tab",
      },
      text,
    );

  assert.equal(browserRequestFor("J, pesquise receita de bolo.").kind, "search");
  assert.equal(browserRequestFor("Ruído... J, pesquise receita de bolo.").kind, "search");
  assert.equal(
    browserRequestFor("Abra uma nova janela e pesquise receita de bolo.").mode,
    "window",
  );
  assert.deepEqual(browserRequestFor("Abra um vídeo de receita de bolo no YouTube."), {
    kind: "search",
    query: "receita de bolo",
    engine: "youtube",
    mode: "tab",
  });
  assert.deepEqual(browserRequestFor("Procure o canal Dona Zoca no YouTube."), {
    kind: "youtube",
    query: "Dona Zoca",
    media: "channel",
    mode: "tab",
  });
  assert.equal(
    browserRequestFor("Abra o vídeo Nâ Vegador Oficial no YouTube.").query,
    "Nâ Vegador Oficial",
  );
  assert.equal(browserRequestFor("Abra no navegador.").kind, "clarify");
  assert.equal(browserRequestFor("Procure o canal no YouTube.").kind, "clarify");
  assert.equal(
    browserRequestFor("Abra https://www.mozilla.org no Firefox.").url,
    "https://www.mozilla.org",
  );

  for (const text of [
    "Como abro o Spotify?",
    "A TV falou sobre o Spotify no navegador.",
    "Ele disse: ... abra o Spotify no navegador",
    "Explique a frase “abrir Spotify no navegador”.",
    "Não abra o Spotify. ... abra o Spotify no navegador.",
    "[ruído transcrito] ... no navegador",
  ])
    assert.equal(browserRequestFor(text), null, text);
});

test("preserva o texto digitado e transcrito na restauração, na falha e na exportação", async () => {
  const { exportConversationMarkdown, restoreConversations, updateMessage } =
    await import("../src/features/chat/chat.js");
  const original = "  Jota, abrir receita de bolo na vegador.\n";
  const request = browserRequestFor(original);
  const saved = [
    {
      id: "voice",
      title: "Navegação no Firefox",
      messages: [
        {
          id: "message",
          role: "user",
          model: BROWSER_TOOL_MODEL,
          content: original,
          delivery: "pending",
        },
      ],
    },
  ];
  const reopened = restoreConversations(JSON.stringify(saved), []);
  assert.equal(reopened[0].messages[0].content, original);
  assert.equal(reopened[0].messages[0].delivery, "failed");
  assert.ok(exportConversationMarkdown(reopened[0]).includes(`## Você\n\n${original}`));
  assert.deepEqual(browserRequestFor(reopened[0].messages[0].content), request);
  const retried = updateMessage(reopened, "voice", "message", { delivery: "sent" });
  assert.equal(retried[0].messages[0].content, original);
  assert.equal(toChatContext(retried[0].messages).length, 0);
});

test("Spotify instalado usa o aplicativo e a ausência oferece o site mediante confirmação", async () => {
  const { runBrowserRequest } = await import("../src/features/browser/browserService.js");
  const request = browserRequestFor("Abrir aplicativo Spotify");
  assert.equal(request.kind, "application");
  for (const state of ["launched", "unavailable"]) {
    const result = await runBrowserRequest(
      request,
      "spotify",
      () => true,
      async (command, args) => {
        assert.equal(command, "browser_open_application");
        assert.deepEqual(args, { application: "spotify", requestId: "spotify" });
        return state;
      },
    );
    if (state === "launched") {
      assert.match(result.message, /abertura do aplicativo Spotify/);
      assert.equal(result.options, undefined);
    } else {
      assert.match(result.message, /Não encontrei o aplicativo Spotify/);
      assert.equal(result.options[0].target.url, "https://open.spotify.com/");
    }
  }
  await assert.rejects(
    runBrowserRequest(
      browserRequestFor("Abra Spotify no Firefox"),
      "failure",
      () => true,
      async () => {
        throw new Error("Falha ao iniciar Firefox");
      },
    ),
    /Falha ao iniciar Firefox/,
  );
});

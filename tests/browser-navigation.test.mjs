import assert from "node:assert/strict";
import { test } from "node:test";
import {
  BROWSER_TOOL_MODEL,
  browserChoiceFor,
  browserHistoryText,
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

test("mantém argumentos no comando explícito e fora do histórico e do modelo", () => {
  const command = browserRequestFor("Abra https://example.test/?token=segredo#sessao no Firefox");
  assert.equal(command.url, "https://example.test/?token=segredo#sessao");
  assert.equal(browserHistoryText(command), "Abrir um endereço no Firefox.");
  const injection = browserRequestFor("Abra javascript:alert(1) no Firefox.");
  assert.equal(injection.url, "javascript:alert(1)");
  assert.equal(browserRequestFor("Abra file:///home/user/segredo.txt no Firefox.").kind, "url");
  assert.deepEqual(
    toChatContext([
      {
        role: "user",
        content: browserHistoryText(command),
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

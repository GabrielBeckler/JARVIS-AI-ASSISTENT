import assert from "node:assert/strict";
import { test } from "node:test";
import {
  COMMAND_TOOL_MODEL,
  commandDecision,
  isActivationPhrase,
  matchCustomCommand,
} from "../src/features/commands/commandIntent.js";
import { browserRequestFor } from "../src/features/browser/browserIntent.js";
import { toChatContext } from "../src/features/chat/ollama.js";

const spotify = {
  id: "spotify",
  name: "Abrir Spotify",
  enabled: true,
  confirm: false,
  phrases: ["Abre o Spotify"],
  action: { kind: "application", application: "spotify" },
};
const vsCode = {
  ...spotify,
  id: "code",
  name: "Abrir VS Code",
  phrases: ["Abre o VS Code", "Abrir o Visual Studio Code"],
  action: { kind: "application", application: "vs_code" },
};
const web = {
  ...spotify,
  id: "web",
  name: "Spotify Web Player",
  phrases: ["Abra o Spotify no navegador"],
  action: { kind: "site", url: "https://open.spotify.com/", mode: "tab" },
};
const route = (text, list = [spotify, vsCode, web], voice = false) =>
  matchCustomCommand(text, list, voice);

test("aceita variações de abertura e mantém a finalidade explícita de navegador ou aplicativo", () => {
  for (const phrase of [
    "Jota, abra o Spotify.",
    "J, abrir o Spotify.",
    "Abra o aplicativo Spotify.",
    "Abre o Spotify para mim.",
    "abrir a aplicativa Spotify.",
  ]) {
    assert.deepEqual(route(phrase), { kind: "run", command: spotify, confirmed: false }, phrase);
  }
  assert.equal(route("Abre o VS Code")?.command, vsCode);
  assert.equal(route("Abra o Visual Studio Code por favor")?.command, vsCode);
  assert.equal(route("Abra o Spotify no Firefox")?.command, web);
  assert.equal(route("Abra o Spotify no navegador", [spotify]), null);
  assert.equal(browserRequestFor("Abra o Spotify no navegador").url, "https://open.spotify.com/");
  assert.equal(route("Abra Spotify", [])?.kind, "notice");
  assert.equal(route("Abra um projeto no VS Code"), null);
});

test("recusa execução de perguntas, negação, confirmações descontextualizadas e comandos desativados", () => {
  for (const phrase of [
    "Como abrir o Spotify?",
    "Você consegue abrir o Spotify?",
    "O que é o Spotify?",
    "Jota, não abra o Spotify",
    "sim",
    "cancele",
  ]) {
    assert.equal(isActivationPhrase(phrase), false, phrase);
    assert.equal(route(phrase, [{ ...spotify, phrases: [phrase] }]), null, phrase);
  }
  assert.equal(route("Abre o Spotify", [{ ...spotify, enabled: false }])?.kind, "notice");
  assert.equal(route("Abra um aplicativo desconhecido"), null);
});

test("usa a frase cadastrada literalmente e pede a escolha quando há comandos igualmente compatíveis", () => {
  const alternative = { ...web, phrases: ["Abra Spotify"] };
  const personalized = { ...spotify, phrases: ["Hora da música"] };
  assert.equal(route("Ei, Jota, hora da musica!", [personalized])?.command, personalized);
  assert.equal(route("Abre Spotify", [spotify, alternative])?.commands.length, 2);
  assert.equal(route("Abra Spotify no navegador", [spotify, alternative]), null);
  assert.deepEqual(commandDecision("sim", 2), { kind: "choose" });
  assert.deepEqual(commandDecision("Jota, segunda opção", 2), { kind: "select", index: 1 });
  assert.deepEqual(commandDecision("Não, obrigado", 2), { kind: "cancel" });
  assert.deepEqual(commandDecision("Pode executar", 1), { kind: "select", index: 0 });
  assert.equal(commandDecision("O que é o Spotify?", 1), null);
});

test("sugestões para transcrições duvidosas sempre exigem confirmação", () => {
  for (const phrase of ["A vida é Spotify.", "Jota, abri-lhes platifai.", "A abrir e Spotify."]) {
    assert.deepEqual(
      route(phrase, [spotify], true),
      { kind: "offer", commands: [spotify], uncertain: true },
      phrase,
    );
  }
  assert.equal(route("A vida é Spotify", [], true)?.kind, "notice");
  assert.equal(
    route("A vida é Spotify", [{ ...spotify, phrases: ["A vida é Spotify"] }], true).kind,
    "offer",
  );
  assert.equal(route("Abra o spotifi", [spotify], true)?.kind, "offer");
  assert.equal(route("Abra o spotifi", [spotify], false), null);
  assert.equal(route("Abra Spotify", [{ ...spotify, confirm: true }])?.kind, "offer");
});

test("preserva o texto recebido e mantém os turnos da ferramenta fora do contexto do modelo", () => {
  const original = "  Jota, abri-lhes platifai!\n";
  assert.equal(route(original, [spotify], true)?.kind, "offer");
  const history = [
    { role: "user", model: COMMAND_TOOL_MODEL, requestId: "command", content: original },
    { role: "assistant", requestId: "command", content: "Confirme o comando." },
    { role: "user", requestId: "chat", content: "Explique o que é o Spotify." },
  ];
  assert.equal(history[0].content, original);
  assert.deepEqual(toChatContext(history), [
    { role: "user", content: "Explique o que é o Spotify." },
  ]);
});

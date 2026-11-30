import test from "node:test";
import assert from "node:assert/strict";
import { createLocalChatInstructions, toChatContext } from "../src/features/chat/ollama.js";
import {
  appendWebSources,
  searchQueryFor,
  webSourcesMarkdown,
  withoutWebSources,
} from "../src/features/web-search/webSearch.js";

test("automatically searches questions about public facts and current information", () => {
  assert.equal(searchQueryFor("Como está o lançamento de GTA VI?"), "Como está o lançamento de GTA VI?");
  assert.match(searchQueryFor("Qual é a última versão do Fedora?"), /Fedora.*site:fedoramagazine\.org/);
  assert.equal(searchQueryFor("Quem fundou a Rockstar Games?"), "Quem fundou a Rockstar Games?");
  assert.equal(searchQueryFor("Ei, Aurion, pesquise na internet sobre GTA VI."), "GTA VI.");
  assert.equal(searchQueryFor("Pesquise na internet sobre"), undefined);
  assert.equal(searchQueryFor("Ei, Jota, pesquise na internet sobre GTA VI."), "GTA VI.");
  assert.equal(searchQueryFor("Busque online: versão atual do Fedora"), "versão atual do Fedora");
  assert.equal(searchQueryFor("Qual o preço de uma GPU RTX 2050?"), "Qual o preço de uma GPU RTX 2050?");
  assert.equal(searchQueryFor("Pesquise na internet as especificações da GPU RTX 2050"), "as especificações da GPU RTX 2050");
});

test("keeps local tasks, known hardware facts and conversational questions offline", () => {
  assert.equal(searchQueryFor("Qual a versão do Fedora você está mesmo?", { systemQuestion: true }), undefined);
  assert.equal(searchQueryFor("Qual é a temperatura da minha GPU?"), undefined);
  assert.equal(searchQueryFor("Procure no meu arquivo os preços antigos"), undefined);
  assert.equal(searchQueryFor("Explique a frase 'pesquise na internet sobre isso'.\nO texto está abaixo."), undefined);
  assert.equal(searchQueryFor("Escreva uma mensagem sobre o lançamento de GTA VI."), undefined);
  assert.equal(searchQueryFor("Quero que você me fale o que é uma memória RAM em uma frase."), undefined);
  assert.equal(searchQueryFor("Quanto é 2 + 2?"), undefined);
  assert.equal(searchQueryFor("Qual é a palavra que eu acabei de mencionar?"), undefined);
  assert.equal(searchQueryFor("Qual é o número que você acabou de dizer?"), undefined);
  assert.equal(searchQueryFor("Qual a data de hoje?"), undefined);
  assert.equal(searchQueryFor("Em que ano estamos?"), undefined);
  assert.equal(searchQueryFor("Qual Fedora está instalado?"), undefined);
  assert.equal(searchQueryFor("Quanto espaço livre tenho?"), undefined);
  assert.equal(searchQueryFor("Não pesquise na internet sobre o lançamento de GTA VI."), undefined);
  assert.equal(searchQueryFor("Qual o lançamento de GTA VI? Responda sem usar a web."), undefined);
  assert.equal(searchQueryFor("Procure por notícias usando minha API key: secreto."), undefined);
});

test("sends only public terms when local and web information are both requested", () => {
  const publicQuery = searchQueryFor("Qual é a versão mais recente do Fedora?");
  assert.equal(searchQueryFor("Minha versão do Fedora é a mais recente? Minha pasta é /home/pessoa/secreto."), publicQuery);
  assert.equal(searchQueryFor("Qual Fedora está instalado? E qual a versão mais recente do Fedora?"), publicQuery);
  assert.equal(searchQueryFor("Como está a bateria do meu notebook? Quais são as últimas notícias da NVIDIA?"), "Quais são as últimas notícias da NVIDIA");
  assert.equal(searchQueryFor("Pesquise receitas no meu documento privado"), undefined);
  assert.equal(searchQueryFor("Qual a notícia recente em ./pasta/segredo.txt?"), undefined);
  assert.equal(searchQueryFor("Pesquise no projeto/privado.txt"), undefined);
  assert.equal(searchQueryFor("Qual era o preço no arquivo orçamento.xlsx?"), undefined);
});

test("uses the topic from the latest sourced exchange for a contextual follow-up", () => {
  const query = "Como está o lançamento de GTA VI?";
  const history = [
    { role: "user", content: query },
    { role: "assistant", content: appendWebSources("Saiu.", [{ title: "Rockstar", url: "https://www.rockstargames.com/" }]) },
  ];
  assert.equal(searchQueryFor("E no PC?", { history }), `${query} E no PC?`);
  assert.equal(searchQueryFor("E no meu PC?", { history }), undefined);
  assert.equal(searchQueryFor("E no PC?", { history: [...history, { role: "user", content: "Olá" }, { role: "assistant", content: "Olá!" }] }), undefined);
});

test("keeps the returned links with the answer while replaying only the spoken text", () => {
  const answer = "O lançamento foi confirmado [1].";
  const url = "https://example.org/news?q=(aurion)";
  const saved = appendWebSources(answer, [{ title: "Notícia [oficial]", url }]);
  assert.match(saved, /Fontes da web/);
  assert.ok(saved.includes(`[Notícia \\[oficial\\]](<${url}>)`));
  assert.equal(withoutWebSources(saved), answer);
  assert.ok(webSourcesMarkdown(saved).includes(url));
  assert.equal(toChatContext([{ role: "assistant", content: saved }])[0].content, "O lançamento foi confirmado.");
  assert.equal(appendWebSources(answer), answer);
  assert.equal(withoutWebSources("Resposta antiga"), "Resposta antiga");
  assert.match(createLocalChatInstructions({ hasWebSearch: true }).content, /resultados desta busca web/);
  assert.doesNotMatch(appendWebSources(saved), /Fontes da web/);
});

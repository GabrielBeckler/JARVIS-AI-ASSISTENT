import test from "node:test";
import assert from "node:assert/strict";
import { createRequestContext, isCurrentRequest } from "../src/features/chat/chat.js";
import { planChatRequest, prepareChatRequest } from "../src/features/chat/chatRequest.js";
import { essayRequestFor } from "../src/features/chat/essayRequest.js";
import {
  appendWebSources,
  webSourcesMarkdown,
  withoutWebSources,
} from "../src/features/web-search/webSearch.js";

const research = "Faça uma pesquisa sobre como as IAs influenciam o estudo dos jovens.";
const asked =
  "Faça uma redação dissertativo-argumentativa sobre inteligência artificial no mundo dos jovens, seguindo as normas do ENEM.";
const history = [
  { role: "user", content: research, delivery: "sent" },
  { role: "assistant", content: "Não consegui encontrar evidência direta.", delivery: "sent" },
];

test("recognizes ENEM, common misspellings, and explicit alternatives to the default structure", () => {
  assert.equal(essayRequestFor(asked).paragraphs, 4);
  assert.equal(
    essayRequestFor("Faça uma redasão enme com cinco parágrafos sobre acesso à educação.")
      .paragraphs,
    5,
  );
  assert.equal(
    essayRequestFor(
      "Escreva um texto dissertativo argumentativo de 3 parágrafos sobre coleta seletiva.",
    ).paragraphs,
    3,
  );
  assert.equal(
    essayRequestFor("Faça uma redação ENEM com título sobre transporte público.").title,
    true,
  );
  assert.equal(essayRequestFor("Explique como escrever uma redação ENEM."), null);
  assert.equal(essayRequestFor("Monte um esboço de redação ENEM em tópicos."), null);
});

test("creates two focused searches and revisits the topic even if the earlier answer had no sources", () => {
  const initial = planChatRequest(research, []).research;
  assert.equal(initial.detailed, true);
  assert.match(initial.query, /IA generativa.*adolescentes/);
  assert.match(initial.alternate, /critical thinking/);
  const continued = planChatRequest("Aprofunde os riscos de dependência.", history).research;
  assert.match(continued.query, /adolescentes.*riscos de dependência/);
  assert.equal(
    planChatRequest("Aprofunde usando /home/user/privado.txt.", history).research,
    undefined,
  );

  const next = planChatRequest(asked, history);
  assert.equal(next.essay.paragraphs, 4);
  assert.match(next.essay.topic, /inteligência artificial no mundo dos jovens/);
  assert.equal(next.research.education, true);
  const follow = planChatRequest(
    "Agora faça uma redação ENEM com 5 parágrafos sobre isso.",
    history,
  );
  assert.match(follow.essay.topic, /estudo dos jovens/);
  assert.equal(follow.essay.paragraphs, 5);
  const report = planChatRequest(
    "Escreva um relatório sobre IA na educação com fontes oficiais.",
    [],
  );
  assert.equal(report.essay, undefined);
  assert.equal(report.research.detailed, true);
});

test("keeps an exclusive supplied base in the local model's context without generating a web query", async () => {
  const content =
    "Com base apenas no texto abaixo, escreva uma redação ENEM sobre IA e educação com quatro parágrafos.\n\nUse somente o Relatório-Exemplo da Escola de Referência.";
  const plan = planChatRequest(content, history);
  assert.equal(plan.research, undefined);
  assert.equal(plan.essay.providedOnly, true);
  const result = await prepareChatRequest(content, history, plan, {
    dictated: true,
    isCurrent: () => true,
    getSnapshot: () => {
      throw Error("não exige leitura de hardware");
    },
  });
  assert.equal(result.think, false);
  assert.equal(result.messages.at(-1).content, content);
  assert.equal(
    planChatRequest("Reescreva usando somente o texto fornecido, sem pesquisa externa.", history)
      .research,
    undefined,
  );
});

test("keeps requested prose, validated source numbers, and limitations separate in history", () => {
  const essay = "Introdução.\n\nArgumento um.\n\nArgumento dois.\n\nConclusão.";
  const saved = appendWebSources(
    essay,
    [{ index: 2, title: "Fonte pública", url: "https://example.edu/" }],
    "Os trechos sustentam parte do pedido.",
  );
  assert.equal(withoutWebSources(saved), essay);
  assert.match(webSourcesMarkdown(saved), /\[2\].*https:\/\/example.edu/);
  assert.match(webSourcesMarkdown(saved), /sustentam parte/);
  assert.equal(withoutWebSources(appendWebSources(essay, [], "Sem fonte verificável.")), essay);
});

test("keeps editorial preparation bound to the original request after another chat becomes active", async () => {
  const origin = createRequestContext("origem", "solicitacao", "qwen3.5:4b");
  const active = new Map([
    [origin.conversationId, origin.requestId],
    ["outra", "nova"],
  ]);
  const options = {
    dictated: true,
    getSnapshot: async () => null,
    isCurrent: () => isCurrentRequest(active, origin.conversationId, origin.requestId),
  };
  const plan = planChatRequest(asked, history);
  const result = await prepareChatRequest(asked, history, plan, options);
  assert.equal(result.messages.at(-1).content, asked);
  active.delete(origin.conversationId);
  assert.equal(await prepareChatRequest(asked, history, plan, options), null);
});

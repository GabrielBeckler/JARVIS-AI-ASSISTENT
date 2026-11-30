import test from "node:test";
import assert from "node:assert/strict";
import { createRequestContext, isCurrentRequest } from "../src/features/chat/chat.js";
import { planChatRequest, prepareChatRequest } from "../src/features/chat/chatRequest.js";
import {
  isClockQuestion,
  isSystemQuestion,
  readSystemClock,
  systemEvidence,
  systemQuestionFor,
} from "../src/features/system/systemContext.js";

const metric = (value, unit, reason = null) => ({ value, unit, reason });
const bytes = (gib) => metric(gib * 1_073_741_824, "bytes");
const snapshot = {
  timestampMs: 1_000,
  platformName: "Fedora Linux 44 (KDE Plasma Desktop Edition)",
  desktopEnvironment: "KDE",
  sessionType: "wayland",
  cpu: { name: "CPU local", nameReason: null, usagePercent: metric(22.3, "%") },
  memory: {
    usedBytes: bytes(8),
    totalBytes: bytes(16),
    usedPercent: metric(50, "%"),
    speedMtS: metric(null, "MT/s", "EDAC sem dados"),
  },
  gpu: {
    name: "GPU local", nameReason: null, usagePercent: metric(17, "%"),
    vramUsedBytes: bytes(2), vramTotalBytes: bytes(4),
  },
  temperatures: { cpuCelsius: metric(65, "°C"), gpuCelsius: metric(58.5, "°C") },
  storage: [{ label: "Sistema (/)", totalBytes: bytes(500), availableBytes: bytes(120) }],
  battery: [{ name: "BAT0", chargePercent: metric(56, "%"), status: "Discharging" }],
  network: [{ interface: "wlan0", estado: "up", link: true }],
};

const user = (content) => ({ role: "user", content, delivery: "sent" });
const systemData = (prepared, label) => {
  const line = prepared.messages[0].content.split("\n").find((line) => line.startsWith(label));
  return JSON.parse(line.slice(line.indexOf("(JSON): ") + 8));
};

test("routes clock questions locally and samples the OS clock afresh for each turn", async () => {
  const moments = [
    ["2026-11-30T01:15:20Z", "America/Sao_Paulo", "2026-11-29", "22:15:20", "GMT-03:00"],
    ["2027-01-01T01:08:03Z", "Asia/Kathmandu", "2027-01-01", "06:53:03", "GMT+05:45"],
    ["2027-07-01T10:00:00Z", "America/New_York", "2027-07-01", "06:00:00", "GMT-04:00"],
  ];
  for (const [index, prompt] of ["Que dia é hoje?", "Que horas são?", "Em que ano estamos?"].entries()) {
    const [instant, zone, date, time, offset] = moments[index];
    const plan = planChatRequest(prompt, []);
    assert.deepEqual(plan, { clock: true, system: null, webQuery: undefined });
    const prepared = await prepareChatRequest(prompt, [], plan, {
      dictated: false, isCurrent: () => true,
      clock: () => readSystemClock(() => new Date(instant), zone),
      getSnapshot: () => assert.fail("clock questions do not require a hardware snapshot"),
    });
    const reading = systemData(prepared, "Relógio do sistema");
    assert.equal(reading.dataLocal, date);
    assert.equal(reading.horarioLocal, time);
    assert.equal(reading.deslocamentoUTC, offset);
    assert.equal(reading.fusoHorario, new Intl.DateTimeFormat("pt-BR", { timeZone: zone }).resolvedOptions().timeZone);
    assert.match(prepared.messages[0].content, /data e o horário coletados são reais.*além/);
    assert.match(prepared.messages[0].content, /não trate esses valores como simulação/);
    assert.equal(prepared.think, false);
  }
  assert.equal(isClockQuestion("Que horas são em Buenos Aires?"), false);
  assert.match(readSystemClock(() => new Date(NaN)).falha, /Não foi possível/);
  assert.match(readSystemClock(() => new Date(), "Fuso/Inexiste").falha, /fuso/);
});

test("routes installed Fedora, public release and mixed comparisons through the real request builder", async () => {
  let calls = 0;
  const options = {
    dictated: false, isCurrent: () => true,
    getSnapshot: async () => { calls += 1; return { ...snapshot, timestampMs: Date.now() }; },
  };
  const installed = "Qual Fedora está instalado?";
  const publicRelease = "Qual é a versão mais recente do Fedora?";
  const comparison = "Minha versão do Fedora é a mais recente?";
  const localPlan = planChatRequest(installed, []);
  assert.equal(localPlan.system.platform, true);
  assert.equal(localPlan.webQuery, undefined);
  const local = await prepareChatRequest(installed, [], localPlan, options);
  const reading = systemData(local, "Leitura do computador");
  assert.equal(reading.especificacoes.sistemaOperacional, snapshot.platformName);
  assert.match(reading.coletaUTC, /T.+Z$/);
  assert.equal(calls, 1);
  assert.equal(isSystemQuestion("Qual a versão do Fedora você está mesmo?"), true);
  assert.equal(isSystemQuestion("Qual a versão do Aurion instalada?"), false);

  const publicPlan = planChatRequest(publicRelease, []);
  assert.equal(publicPlan.system, null);
  assert.match(publicPlan.webQuery, /Fedora.*site:fedoramagazine\.org/);
  await prepareChatRequest(publicRelease, [], publicPlan, options);
  assert.equal(calls, 1);

  const privateHistory = [user("Leia /home/pessoa/privado.txt"), { role: "assistant", content: "segredo local", model: "ferramenta local" }];
  const mixedPlan = planChatRequest(comparison, privateHistory);
  assert.equal(mixedPlan.system.platform, true);
  assert.equal(mixedPlan.webQuery, publicPlan.webQuery);
  const mixed = await prepareChatRequest(comparison, privateHistory, mixedPlan, options);
  assert.match(mixed.messages[0].content, /identifique a leitura do computador e a informação da web/);
  assert.equal(systemData(mixed, "Leitura do computador").especificacoes.sistemaOperacional, snapshot.platformName);
  assert.equal(calls, 2);
  assert.doesNotMatch(JSON.stringify(mixed), /segredo local/);
});

test("routes a GPU follow-up in the same conversation and refreshes only the relevant temperature", async () => {
  const gpuQuestion = "Qual é minha placa de vídeo?";
  const temperature = "E a temperatura?";
  const history = [user(gpuQuestion)];
  const options = {
    dictated: true, isCurrent: () => true,
    getSnapshot: async () => ({ ...snapshot, timestampMs: Date.now() }),
  };
  const gpu = await prepareChatRequest(gpuQuestion, [], planChatRequest(gpuQuestion, []), options);
  assert.equal(systemData(gpu, "Leitura do computador").especificacoes.gpu, "GPU local");
  const plan = planChatRequest(temperature, history);
  assert.equal(plan.webQuery, undefined);
  const next = await prepareChatRequest(temperature, history, plan, {
    ...options,
    getSnapshot: async () => ({
      ...snapshot, timestampMs: Date.now(),
      temperatures: { ...snapshot.temperatures, gpuCelsius: metric(60, "°C") },
    }),
  });
  assert.deepEqual(systemData(next, "Leitura do computador").leiturasInstantaneas, { temperaturaGPU: "60 °C" });
  assert.equal(isSystemQuestion(temperature, []), false);
  assert.equal(isSystemQuestion(temperature, [...history, user("Oi")]), false);
  assert.equal(systemQuestionFor("E o uso?", [...history, user(temperature)]).gpu, true);
  assert.equal(isSystemQuestion("Qual temperatura para assar pão?", history), false);
  assert.equal(isSystemQuestion("Jota, me fale o que é uma memória RAM em uma frase.", history), false);
});

test("uses fresh relevant measurements and withholds dynamic values from a stale sample", () => {
  const fields = systemQuestionFor("Como está o desempenho do meu computador?");
  const fresh = systemEvidence(fields, snapshot, 1_100);
  assert.equal(fresh.coletaUTC, "1970-01-01T00:00:01.000Z");
  assert.equal(fresh.especificacoes.ambienteGrafico, "KDE");
  assert.equal(fresh.especificacoes.ramTotal, "16.00 GiB");
  assert.equal(fresh.especificacoes.velocidadeRAM, "N/D (EDAC sem dados)");
  assert.equal(fresh.leiturasInstantaneas.usoCPU, "22.3 %");
  assert.equal(fresh.leiturasInstantaneas.temperaturaGPU, "58.5 °C");
  assert.equal(fresh.leiturasInstantaneas.armazenamento[0].disponivel, "120.00 GiB");
  assert.equal(fresh.leiturasInstantaneas.bateria[0].carga, "56 %");
  assert.equal(fresh.leiturasInstantaneas.rede[0].link, true);
  assert.equal(systemQuestionFor("Quanto espaço livre tenho?").storage, true);

  const stale = systemEvidence(fields, snapshot, 7_000);
  assert.match(stale.estadoDaAmostra, /amostra está desatualizada/);
  assert.equal(stale.especificacoes.gpu, "GPU local");
  assert.match(stale.leiturasInstantaneas.temperaturaGPU, /N\/D/);
  assert.doesNotMatch(JSON.stringify(stale), /58\.5|120\.00|56 %/);
  assert.match(systemEvidence(fields, null).falha, /coleta local desta pergunta falhou/i);
  const missing = systemEvidence(fields, { ...snapshot, battery: null, network: null }, 1_100);
  assert.match(missing.leiturasInstantaneas.bateria, /N\/D/);
  assert.match(missing.leiturasInstantaneas.rede, /N\/D/);
});

test("uses the same tool routing for sent text and dictation and preserves fast voice mode", async () => {
  const prompt = "Explique como está o desempenho do meu computador.";
  const plan = planChatRequest(prompt, []);
  const options = { isCurrent: () => true, getSnapshot: async () => { throw new Error("coleta simulada indisponível"); } };
  const typed = await prepareChatRequest(prompt, [], plan, { ...options, dictated: false });
  const dictated = await prepareChatRequest(prompt, [], plan, { ...options, dictated: true });
  assert.deepEqual(typed.messages, dictated.messages);
  assert.match(systemData(dictated, "Leitura do computador").falha, /coleta local/);
  assert.equal(typed.think, undefined);
  assert.equal(dictated.think, false);
});

test("keeps collection bound to the origin across a conversation switch and discards a cancelled request", async () => {
  const question = "Qual Fedora está instalado?";
  const active = new Map([["origin", "req-1"]]);
  const start = () => {
    let resolve;
    const collecting = new Promise((done) => { resolve = done; });
    const request = createRequestContext("origin", "req-1", "qwen3.5:4b");
    const prepared = prepareChatRequest(question, [], planChatRequest(question, []), {
      dictated: false, getSnapshot: () => collecting,
      isCurrent: () => isCurrentRequest(active, request.conversationId, request.requestId),
    });
    return { prepared, resolve };
  };
  const first = start();
  active.set("another", "req-2");
  first.resolve(snapshot);
  assert.equal(systemData(await first.prepared, "Leitura do computador").especificacoes.sistemaOperacional, snapshot.platformName);
  const cancelled = start();
  active.delete("origin");
  cancelled.resolve(snapshot);
  assert.equal(await cancelled.prepared, null);
});

// Synthetic inputs only. Run without flags for the context benchmark.
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { performance } from "node:perf_hooks";
import { planChatRequest, prepareChatRequest } from "../src/features/chat/chatRequest.js";

const remote = process.argv.includes("--ollama");
const prompt = "Responda em uma frase: o que é memória RAM?";
const model = process.env.BENCH_MODEL || "qwen3.5:4b";
const url = "http://127.0.0.1:11434";
const longHistory = Array.from({ length: 400 }, () => [
  { role: "user", content: "Descreva memória." },
  { role: "assistant", content: "Memória armazena dados. ".repeat(100) },
]).flat();

for (const [scenario, history] of [["nova", []], ["repetição", []], ["longa", longHistory]]) {
  const samples = [];
  let prepared;
  let plan;
  for (let i = 0; i < 36; i++) {
    plan = planChatRequest(prompt, history);
    const start = performance.now();
    prepared = await prepareChatRequest(prompt, history, plan, {
      dictated: false, isCurrent: () => true,
      getSnapshot() { throw new Error("Coleta inesperada"); },
    });
    if (i >= 5) samples.push(performance.now() - start);
  }
  if (plan.system || plan.research) throw new Error("Rota inesperada");
  const { messages, think } = prepared;
  const result = {
    scenario, history: history.length, messages: messages.length,
    characters: messages.reduce((sum, m) => sum + [...m.content].length, 0),
    contextMedianMs: +samples.sort((a, b) => a - b)[15].toFixed(3),
  };
  if (remote) {
    const ps = await (await fetch(url + "/api/ps")).json();
    result.residentBefore = ps.models.some(m => m.name === model);
    const start = performance.now();
    const response = await fetch(url + "/api/chat", {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ model, messages, think, stream: true, keep_alive: "5m" }),
      signal: AbortSignal.timeout(120_000),
    });
    if (!response.ok) throw new Error("Ollama HTTP " + response.status);
    let done = false;
    result.firstMs = null;
    const lines = createInterface({ input: Readable.fromWeb(response.body), crlfDelay: Infinity });
    for await (const line of lines) {
      if (!line.trim()) continue;
      const event = JSON.parse(line);
      if (event.message?.content && result.firstMs == null)
        result.firstMs = Math.round(performance.now() - start);
      if (!event.done) continue;
      done = true;
      result.totalMs = Math.round(performance.now() - start);
      for (const [key, field] of Object.entries({
        loadMs: "load_duration", promptMs: "prompt_eval_duration", evalMs: "eval_duration",
      })) result[key] = event[field] == null ? null : Math.round(event[field] / 1e6);
      result.inputTokens = event.prompt_eval_count ?? null;
      result.outputTokens = event.eval_count ?? null;
    }
    if (!done) throw new Error("Fluxo incompleto");
  }
  console.log(JSON.stringify(result));
}

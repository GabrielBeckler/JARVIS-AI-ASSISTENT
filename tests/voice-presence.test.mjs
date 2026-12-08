import assert from "node:assert/strict";
import test from "node:test";
import { voicePresence } from "../src/features/voice/voicePresence.js";

const idle = { active: false, paused: false, voiceStage: "idle" };
const active = { ...idle, active: true };

test("shows listening only when capture is confirmed for the current session", () => {
  assert.equal(voicePresence(idle).label, "Aguardando início");
  assert.equal(voicePresence(active).label, "Preparando o microfone");
  assert.equal(voicePresence({ ...active, sessionStage: "connecting" }).state, "waiting");
  assert.equal(voicePresence({ ...active, sessionStage: "listening" }).state, "listening");
  assert.equal(voicePresence({ ...active, sessionStage: "interrupting" }).state, "listening");
  assert.equal(voicePresence({ ...active, sessionStage: "transcribing" }).state, "transcribing");
  assert.equal(voicePresence({ ...active, paused: true, sessionStage: "listening" }).state, "paused");
  assert.equal(voicePresence({ ...active, paused: true, sessionStage: "transcribing" }).state, "paused");
});

test("distinguishes request phases from synthesis and active playback", () => {
  const pending = { ...active, pending: true };
  assert.equal(voicePresence(pending).state, "thinking");
  assert.deepEqual(voicePresence({ ...pending, phase: "Pesquisando fontes" }), {
    state: "working", label: "Pesquisando fontes",
  });
  assert.equal(voicePresence({ ...pending, phase: "Lendo arquivo" }).label, "Lendo arquivo");
  assert.equal(voicePresence({ ...active, phase: "Pesquisando fontes" }).state, "waiting");
  assert.equal(voicePresence({ ...pending, voiceStage: "synthesizing" }).label, "Preparando a voz");
  assert.equal(voicePresence({ ...pending, paused: true, voiceStage: "playing" }).state, "speaking");
  assert.notEqual(voicePresence({ ...pending, voiceStage: "stopping" }).state, "speaking");
  assert.notEqual(voicePresence({ ...active, voiceStage: "waiting" }).state, "speaking");
});

test("reports voice failures without masking a recovered microphone", () => {
  const listening = { ...active, sessionStage: "listening" };
  assert.equal(voicePresence({ ...listening, microphoneError: "Sem fonte" }).label, "Microfone indisponível");
  assert.equal(voicePresence({ ...active, voiceStage: "error" }).label, "Falha no áudio");
  assert.equal(voicePresence({ ...listening, voiceStage: "error" }).label, "Ouvindo");
});

import assert from "node:assert/strict";
import { test } from "node:test";
import { browserChoiceFor } from "../src/features/browser/browserIntent.js";
import { projectRequestFor, projectsMatching } from "../src/features/projects/projectIntent.js";

const base = { description: "", category: "", technologies: [], archived: false };
const first = {
  ...base, id: 1, name: "OdontoFlow", description: "Agenda clínica",
  category: "Saúde", technologies: ["React", "TypeScript"],
};
const second = { ...base, id: 2, name: "Odonto Flow", technologies: ["Rust"] };
const archived = { ...base, id: 3, name: "Índice", archived: true };

test("pesquisa campos cadastrados com ou sem acentos e respeita o filtro", () => {
  const all = [first, second, archived];
  assert.deepEqual(projectsMatching(all, "odontoflow", false), [first]);
  assert.deepEqual(projectsMatching(all, "CLINICA saúde type", false), [first]);
  assert.deepEqual(projectsMatching(all, "rust", false), [second]);
  assert.deepEqual(projectsMatching(all, "indice", false), []);
  assert.deepEqual(projectsMatching(all, "indice", true), [archived]);
});

test("resolve o projeto vinculado individualmente para VS Code e README", () => {
  const all = [first, second, archived];
  assert.deepEqual(projectRequestFor("Abra este projeto no VS Code.", all, first.id), {
    action: "open_code", projects: [first], choose: false,
  });
  assert.deepEqual(projectRequestFor("Jota, leia o README deste projeto.", all, second.id), {
    action: "read_readme", projects: [second], choose: false,
  });
  const unlinked = projectRequestFor("Leia o README deste projeto.", all);
  assert.deepEqual(unlinked.projects, [first, second]);
  assert.equal(unlinked.choose, true);
  assert.equal(projectRequestFor("Abra este projeto no VS Code.", [], 99).choose, true);
});

test("abre projeto atual por contexto e nomes explícitos sem usar vínculo de outra conversa", () => {
  const all = [first, second, archived];
  assert.deepEqual(projectRequestFor("abrir projeto", all, second.id), {
    action: "open_code", projects: [second], choose: false,
  });
  assert.deepEqual(projectRequestFor("Abrir OdontoFlow", all), {
    action: "open_code", projects: [first], choose: false,
  });
  assert.equal(projectRequestFor("abrir projeto", all).choose, true);
  assert.equal(projectRequestFor("abrir pasta Downloads", all), null);
  assert.equal(projectRequestFor("abrir projeto ausente", all).projects.length, 0);
});

test("reconhece nomes cadastrados, oferece opções e preserva pedidos de outros roteadores", () => {
  assert.deepEqual(projectRequestFor("Abra o OdontoFlow no VS Code", [first]).projects, [first]);
  assert.deepEqual(projectRequestFor("Abra “Índice” no VS Code.", [archived]).projects, [archived]);
  assert.equal(projectRequestFor("Leia o README do projeto OdontoFlow", [first]).action, "read_readme");
  assert.deepEqual(projectRequestFor("Abra OdontoFlow no VS Code", [first, second]).projects, [first]);
  assert.equal(projectRequestFor("Abra Odonto no VS Code", [first]).choose, true);
  assert.equal(projectRequestFor("Abra /tmp/OdontoFlow no VS Code", [first]), null);
  assert.equal(projectRequestFor("Abra outro no VS Code", [first]), null);
  assert.equal(projectRequestFor("Abra o OdontoFlow no Firefox", [first]), null);
  assert.equal(projectRequestFor("Não abra OdontoFlow no VS Code", [first]), null);
  assert.equal(projectRequestFor("Leia package.json deste projeto.", [first], first.id), null);
  assert.equal(browserChoiceFor("Jota, sim, abra o site", 1, false), null);
  assert.equal(browserChoiceFor("Jota, escolha a segunda opção", 2, false), 1);
});

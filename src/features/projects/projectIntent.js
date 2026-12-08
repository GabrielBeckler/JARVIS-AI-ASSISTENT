function fold(text) {
  return text.normalize("NFD").replace(/\p{M}+/gu, "").toLocaleLowerCase("pt-BR").trim();
}

function projectKey(text) {
  return fold(text).replace(/[\s_-]+/g, "");
}

export function projectsMatching(projects, search, archived) {
  const terms = fold(search).split(/\s+/).filter(Boolean);
  return projects.filter((project) => {
    if (project.archived !== archived) return false;
    const details = fold(
      [project.name, project.description, project.category, ...project.technologies].join(" "),
    );
    return terms.every((term) => details.includes(term));
  });
}

export function projectRequestFor(input, projects, activeId) {
  const text = fold(input)
    .replace(/^(?:jota|jarvis|j)[,:]\s*/, "")
    .replace(/^(?:por favor[,]?\s+|pode\s+|voce pode\s+)/, "")
    .replace(/\s*,?\s+por favor[.!?]*$/, "")
    .replace(/[.!?]+$/, "");
  const code = text.match(
    /^(?:abra|abre|abrir|inicie|iniciar)\s+(.+?)(?:\s+(?:no|pelo|usando o)\s+(?:vs\s*code|visual studio code))?$/,
  );
  const read = text.match(
    /^(?:leia|ler|mostre)\s+(?:o\s+)?readme(?:\.md)?\s+((?:d[eo]|des[st]e)\s+.+)$/,
  );
  if (!code && !read) return null;

  const action = code ? "open_code" : "read_readme";
  const raw = (code?.[1] ?? read[1]).replace(/^[“"‘']|[”"’']$/g, "");
  const projectCommand = (code || read) && /^(?:(?:o|meu|este|esse|deste|desse|do)\s+)?projeto(?:\s+(?:atual|ativo))?$/.test(raw);
  // An unqualified "open [name]" is a project command only when the name
  // resolves in the local catalog. This leaves folders, apps and browser
  // requests to their existing routers.
  const projectNameCommand = code && /^(?:o\s+)?projeto\s+/.test(raw);
  if (code && !projectCommand && !projectNameCommand) {
    const key = projectKey(raw.replace(/^o\s+/, ""));
    if (!projects.some((item) => projectKey(item.name) === key || (key.length >= 3 && projectKey(item.name).startsWith(key)))) return null;
  }
  const current = Boolean(projectCommand);
  if (current) {
    const project = projects.find((item) => item.id === activeId);
    if (project) return { action, projects: [project], choose: false };
    return {
      action,
      projects: projects.filter((item) => !item.archived),
      choose: true,
      message: "Esta conversa está sem projeto vinculado. Escolha um projeto ou vincule-o no chat.",
    };
  }

  const name = raw
    .replace(/^(?:do|de)\s+/, "")
    .replace(/^(?:o\s+)?projeto\s+/, "")
    .replace(/^o\s+/, "")
    .replace(/^[“"‘']|[”"’']$/g, "");
  const key = projectKey(name);
  if (!key || name.includes("/") || name.includes("\\")) return null;
  const literal = projects.filter((item) => fold(item.name) === fold(name));
  const exact = literal.length ? literal : projects.filter((item) => projectKey(item.name) === key);
  if (exact.length === 1) return { action, projects: exact, choose: false };
  const similar = exact.length
    ? exact
    : projects.filter((item) => key.length >= 3 && projectKey(item.name).startsWith(key));
  if (!similar.length) {
    if (projectNameCommand)
      return { action, projects: [], choose: true, message: `Não encontrei o projeto “${name}”. Confira o nome ou cadastre a pasta do projeto.` };
    return null;
  }
  return {
    action,
    projects: similar,
    choose: true,
    message: "Confira o nome e o caminho e escolha o projeto.",
  };
}

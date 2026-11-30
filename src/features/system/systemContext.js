const clockQuestion =
  /^(?:(?:que|qual (?:e )?o) (?:dia|ano|mes) (?:e hoje|estamos|estamos hoje)|que dia da semana (?:e hoje|estamos)|(?:qual (?:e )?)?(?:a )?data(?: e hora)? (?:de hoje|atual|do sistema)|(?:que|quantas) horas (?:sao|sao agora)|(?:qual (?:e )?)?(?:[ao] )?(?:hora|horario|fuso(?: horario)?) (?:atual|agora|local|do sistema)|(?:em )?que (?:ano|mes|dia) estamos|qual (?:e )?o fuso horario)[?!. ]*$/;
const localQualifier =
  /\b(?:meus?|minhas?|instalad[oa]s?|deste|desta|neste|nesta|aqui|rodando|voce esta|em uso)\b/;
const publicTopic =
  /\b(?:preco|comprar|lancamento|noticias|requisitos|recomendad[oa]|mercado|mais recente|ultim[ao]s?|melhor(?:es)?|como funciona|na internet|na web|online)\b/;
const hardwareDefinition =
  /\bo que (?:e|significa|sao)\s+(?:(?:o|a|os|as|um|uma)\s+)?(?:memoria(?: ram)?|ram|vram|cpu|gpu|processador|placa de video|hardware|bateria)\b/;
const installedPlatform =
  /\b(?:sistema operacional|distro|distribuicao linux|fedora|ubuntu|debian|arch linux|windows|macos|versao do linux)\b/;
const temperatureFollowUp =
  /^(?:(?:e|and) )?(?:(?:qual|como) (?:e |esta )?)?(?:a |o )?(?:temperatura|uso|modelo|desempenho)(?: agora| atual)?[?!. ]*$/;
const computer = /\b(?:computador|pc|notebook|hardware)\b/;

function normalize(prompt) {
  return prompt
    .trim()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/^(?:(?:ei|hey|oi)[,\s]+)?(?:aurion|jota|j)[,\s:]+/, "")
    .replace(/\s+/g, " ");
}

/** @param {string} prompt */
export function isClockQuestion(prompt) {
  return normalize(prompt)
    .split(/[?;]+/)
    .some((part) => clockQuestion.test(part.trim().replace(/^e /, "")));
}

/** @param {string} prompt @param {readonly {role: string, content: string, delivery?: string}[]} [history] */
export function systemQuestionFor(prompt, history = []) {
  const query = normalize(prompt);
  if (hardwareDefinition.test(query)) return null;
  const local = localQualifier.test(query);
  const temperature = /\b(?:temperatura|graus|quente)\b/.test(query);
  const platform = installedPlatform.test(query) && local;
  const desktop =
    /\b(?:ambiente (?:grafico|de trabalho|desktop)|sessao grafica|kde|plasma|gnome|wayland|x11)\b/.test(
      query,
    ) &&
    (local || (!publicTopic.test(query) && /\b(?:estou|uso|qual)\b/.test(query)));
  const specificCpu = /\b(?:cpu|processador)\b/.test(query);
  const specificGpu = /\b(?:gpu|placa de video|vram)\b/.test(query);
  const general =
    computer.test(query) && (local || /\b(?:hardware|desempenho|performance)\b/.test(query));
  const hardware = local || !publicTopic.test(query);
  const broad =
    general &&
    !temperature &&
    !specificCpu &&
    !specificGpu &&
    !/\b(?:bateria|armazenamento|espaco|disco|rede|wifi|wi-fi|ram|memoria|ssd|hd)\b/.test(query);
  const usage =
    broad ||
    /\b(?:uso|usad[oa]|utilizacao|desempenho|performance|livre|ocupad[oa]|carga|agora|como esta)\b/.test(
      query,
    );
  const fields = {
    platform: platform || broad,
    desktop: desktop || broad,
    cpu: hardware && (specificCpu || broad || (temperature && general && !specificGpu)),
    gpu: hardware && (specificGpu || broad || (temperature && general && !specificCpu)),
    memory:
      hardware &&
      ((/\b(?:ram|memoria)(?:\s+ram)?\b/.test(query) && !/\bmemoria de video\b/.test(query)) ||
        broad),
    vram: /\b(?:vram|memoria de video)\b/.test(query),
    storage:
      broad ||
      (/\b(?:espaco (?:livre|disponivel)|armazenamento|disco|ssd|hd)\b/.test(query) &&
        (local ||
          (!publicTopic.test(query) &&
            /\b(?:quanto|qual|como esta|capacidade|espaco|livre|disponivel)\b/.test(query)))),
    battery:
      broad ||
      (/\bbateria\b/.test(query) &&
        (local ||
          (!publicTopic.test(query) &&
            /\b(?:quanto|qual|como esta|carga|nivel|status|estado)\b/.test(query)))),
    network:
      broad ||
      (/\b(?:rede|wifi|wi-fi|conexao|ethernet|internet)\b/.test(query) &&
        (local || /\b(?:conectad[oa]|minha conexao|estado da rede)\b/.test(query))),
    temperature: temperature || broad,
    usage,
  };

  if (
    fields.platform ||
    fields.desktop ||
    fields.cpu ||
    fields.gpu ||
    fields.memory ||
    fields.vram ||
    fields.storage ||
    fields.battery ||
    fields.network
  )
    return fields;
  if (!temperatureFollowUp.test(query)) return null;

  const previous = history.findLast(
    (message) =>
      message.role === "user" &&
      message.delivery !== "failed" &&
      message.delivery !== "pending" &&
      !temperatureFollowUp.test(normalize(message.content)),
  );
  const prior = previous && systemQuestionFor(previous.content);
  if (!prior || !(prior.cpu || prior.gpu)) return null;
  return { ...fields, cpu: prior.cpu, gpu: prior.gpu, temperature, usage };
}

/** @param {string} prompt @param {readonly {role: string, content: string, delivery?: string}[]} [history] */
export function isSystemQuestion(prompt, history) {
  return systemQuestionFor(prompt, history) !== null;
}

/** @param {() => Date} [clock] @param {string} [timeZone] */
export function readSystemClock(clock = () => new Date(), timeZone) {
  try {
    const now = clock();
    const format = new Intl.DateTimeFormat("pt-BR", {
      timeZone,
      calendar: "gregory",
      numberingSystem: "latn",
      hourCycle: "h23",
      weekday: "long",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      timeZoneName: "longOffset",
    });
    const { day, month, year, hour, minute, second, weekday, timeZoneName } = Object.fromEntries(
      format.formatToParts(now).map(({ type, value }) => [type, value]),
    );
    const zone = format.resolvedOptions().timeZone;
    if (!zone || !timeZoneName) throw new Error("Fuso indisponível");
    return {
      dataLocal: `${year}-${month}-${day}`,
      horarioLocal: `${hour}:${minute}:${second}`,
      diaDaSemana: weekday,
      fusoHorario: zone,
      deslocamentoUTC: timeZoneName,
      coletadoEmUTC: now.toISOString(),
    };
  } catch {
    return { falha: "Não foi possível obter a data, o horário ou o fuso do sistema." };
  }
}

function metricText(metric) {
  if (!metric || metric.value == null || !Number.isFinite(metric.value)) {
    return `N/D (${metric?.reason?.trim() || "fonte indisponível"})`;
  }
  if (metric.unit === "bytes") return `${(metric.value / 1_073_741_824).toFixed(2)} GiB`;
  return `${Number(metric.value.toFixed(1))} ${metric.unit}`;
}

const deviceName = ({ name, nameReason }) =>
  name || `N/D (${nameReason || "nome não identificado"})`;
const staleMetric = "N/D (a amostra está desatualizada)";

/**
 * @param {NonNullable<ReturnType<typeof systemQuestionFor>>} fields
 * @param {import("./systemMonitor").SystemSnapshot | null} snapshot
 * @param {number} [now]
 */
export function systemEvidence(fields, snapshot, now = Date.now()) {
  if (!snapshot)
    return {
      falha:
        "A coleta local desta pergunta falhou. Informe que não foi possível consultar o computador.",
    };
  const validTime =
    Number.isFinite(snapshot.timestampMs) &&
    snapshot.timestampMs > 0 &&
    snapshot.timestampMs <= now;
  const stale = !validTime || now - snapshot.timestampMs > 5_000;
  const current = (metric) => (stale ? staleMetric : metricText(metric));
  return {
    coletaUTC: validTime
      ? new Date(snapshot.timestampMs).toISOString()
      : "N/D (horário da coleta indisponível)",
    estadoDaAmostra: stale
      ? "A amostra está desatualizada ou sem horário válido. Valores instantâneos indisponíveis."
      : "atual",
    especificacoes: {
      sistemaOperacional: fields.platform
        ? snapshot.platformName || "N/D (/etc/os-release não pôde ser lido)"
        : undefined,
      ambienteGrafico: fields.desktop
        ? snapshot.desktopEnvironment || "N/D (sessão gráfica não identificada)"
        : undefined,
      tipoDeSessao: fields.desktop
        ? snapshot.sessionType || "N/D (tipo de sessão não identificado)"
        : undefined,
      cpu: fields.cpu ? deviceName(snapshot.cpu) : undefined,
      gpu: fields.gpu || fields.vram ? deviceName(snapshot.gpu) : undefined,
      ramTotal: fields.memory ? metricText(snapshot.memory.totalBytes) : undefined,
      velocidadeRAM: fields.memory ? metricText(snapshot.memory.speedMtS) : undefined,
      vramTotal: fields.gpu || fields.vram ? metricText(snapshot.gpu.vramTotalBytes) : undefined,
    },
    leiturasInstantaneas: {
      usoCPU: fields.cpu && fields.usage ? current(snapshot.cpu.usagePercent) : undefined,
      temperaturaCPU:
        fields.cpu && fields.temperature ? current(snapshot.temperatures.cpuCelsius) : undefined,
      usoGPU: fields.gpu && fields.usage ? current(snapshot.gpu.usagePercent) : undefined,
      temperaturaGPU:
        fields.gpu && fields.temperature ? current(snapshot.temperatures.gpuCelsius) : undefined,
      ramUsada: fields.memory ? current(snapshot.memory.usedBytes) : undefined,
      usoRAM: fields.memory ? current(snapshot.memory.usedPercent) : undefined,
      vramUsada:
        fields.vram || (fields.gpu && fields.usage)
          ? current(snapshot.gpu.vramUsedBytes)
          : undefined,
      armazenamento: fields.storage
        ? stale
          ? staleMetric
          : (snapshot.storage?.map((volume) => ({
              volume: volume.label,
              capacidade: metricText(volume.totalBytes),
              disponivel: metricText(volume.availableBytes),
            })) ?? "N/D (espaço em disco não consultado)")
        : undefined,
      observacaoArmazenamento: fields.storage
        ? "Valores por sistema de arquivos. A raiz e a pasta pessoal podem compartilhar capacidade. Preserve as unidades e não some os valores."
        : undefined,
      bateria: fields.battery
        ? stale
          ? staleMetric
          : snapshot.battery?.map((battery) => ({
              bateria: battery.name,
              carga: metricText(battery.chargePercent),
              estado: battery.status ?? "N/D (estado não exposto pelo sistema)",
            })) || "N/D (nenhuma bateria acessível)"
        : undefined,
      rede: fields.network
        ? stale
          ? staleMetric
          : snapshot.network || "N/D (interfaces de rede não identificadas)"
        : undefined,
      observacaoRede: fields.network
        ? "Estado das interfaces locais. A coleta não mede acesso à internet."
        : undefined,
    },
  };
}

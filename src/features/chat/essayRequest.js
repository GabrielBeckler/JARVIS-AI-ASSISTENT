const numbers = [
  "zero",
  "um",
  "dois",
  "tres",
  "quatro",
  "cinco",
  "seis",
  "sete",
  "oito",
  "nove",
  "dez",
  "onze",
  "doze",
  "treze",
  "catorze",
  "quinze",
  "dezesseis",
  "dezessete",
  "dezoito",
  "dezenove",
  "vinte",
];

export function normalizeInstruction(text) {
  return text.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
}

/** @param {string} content */
export function usesOnlyProvidedText(content) {
  const first = normalizeInstruction(content.split(/\n\s*\n/, 1)[0]);
  return (
    /\b(?:use|utilize|considere|com base|baseie-se|a partir)\b.{0,85}\b(?:apenas|so|somente|exclusivamente)\b.{0,50}\b(?:texto|trecho|material|dados|base|fontes? fornecid[oa]s?|o que forneci|o que enviei)\b/s.test(
      first,
    ) ||
    /\b(?:sem (?:qualquer )?pesquisa externa|use somente as informacoes fornecidas)\b/.test(
      first,
    ) ||
    /\b(?:use|utilize|considere)\s+(?:(?:o|a|este|esse|esta|essa)\s+)?(?:texto|trecho|material|base)\s+(?:abaixo|fornecid[oa])\b/.test(
      first,
    ) ||
    /\b(?:com base|a partir) (?:no|do|neste|deste|nesse|desse) (?:texto|trecho|material) (?:abaixo|acima|fornecido)\b/.test(
      first,
    )
  );
}

/** @param {string} content */
export function topicFromInstruction(content) {
  const topic = content
    .trim()
    .split(/\n\s*\n/, 1)[0]
    .match(/\b(?:sobre\s+(?:o tema\s+)?|(?:com o )?tema\s*:\s*)(.+)/i)?.[1]
    ?.split(
      /\s*(?:[,.!?]\s*(?=(?:seguindo|conforme|no (?:modelo|formato)|nos moldes|com|use|sem|escreva|respeitando)\b)|[.!?]\s|\s+(?=(?:seguindo|conforme|nos moldes|no (?:modelo|formato|padrao|padrão)|com (?:\d+|um|dois|tr[eê]s|quatro|cinco|seis|sete|oito|nove|dez)\s+par[aá]grafos|com fontes(?: oficiais)?|com refer[eê]ncias)\b))/i,
    )[0]
    ?.trim()
    .replace(/[.!?]+$/, "");
  return topic && !/^(?:isso|esse tema|este tema|o mesmo assunto|a pesquisa anterior)$/i.test(topic)
    ? topic
    : undefined;
}

/** @param {string} content */
export function essayRequestFor(content) {
  const instruction = content.trim().split(/\n\s*\n/, 1)[0];
  const plain = normalizeInstruction(instruction);
  if (
    /\b(?:avalie|corrija|revise|analise|explique|resuma)\b.{0,36}\b(?:redac|redas|texto|en[en]m)/.test(
      plain,
    ) ||
    /\b(?:como (?:fazer|escrever|montar)|o que e|o que significa|qual e o formato)\b/.test(plain) ||
    /\b(?:em (?:formato de )?(?:topicos|tabela|lista|roteiro|carta|manifesto|poema|dialogo)|somente (?:o )?esboco|fora (?:do|das normas do) enem)\b/.test(
      plain,
    )
  )
    return null;
  const essay = /\b(?:redac(?:ao|o|aom)|redas{1,2}ao|disserta[cç]ao)\b/.test(plain);
  const exam = /\b(?:enem+m?|ennem|enme|enem[ms])\b/.test(plain);
  const argumentative = /\bdis+ertati[vc][oa][\s–—-]+argumentati[vc][oa]\b/.test(plain);
  if (!(argumentative || (essay && exam))) return null;

  const count = plain.match(/\b(\d{1,4}|[a-z]+)\s+paragrafos?\b/)?.[1];
  const requested = count
    ? Number(count) || { uma: 1, duas: 2, quatorze: 14 }[count] || numbers.indexOf(count)
    : -1;
  return {
    paragraphs: requested > 0 ? requested : 4,
    topic: topicFromInstruction(instruction),
    title:
      /\b(?:inclua (?:um )?|com (?:um )?)titulo\b/.test(plain) && !/\bsem titulo\b/.test(plain),
    providedOnly: usesOnlyProvidedText(content),
  };
}

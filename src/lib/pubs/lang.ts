/** La langue d'une pub, devinée d'après les mots courants du texte (quand Meta ne la donne pas). */
export const LANGUES: Record<string, string> = { fr: "Français", en: "Anglais", es: "Espagnol", de: "Allemand", it: "Italien", pt: "Portugais", nl: "Néerlandais", pl: "Polonais", sv: "Suédois" };
const MOTS: Record<string, string[]> = {
  fr: ["le", "la", "les", "des", "est", "pour", "vous", "et", "une", "avec", "pas", "ton", "tes"],
  en: ["the", "and", "you", "your", "with", "for", "is", "to", "this", "of", "get"],
  es: ["el", "los", "las", "para", "con", "que", "una", "tu", "del", "más", "es"],
  de: ["der", "die", "und", "das", "mit", "für", "ist", "nicht", "dein", "du", "ein"],
  it: ["il", "che", "per", "con", "una", "gli", "della", "sono", "non", "tuo", "di"],
  pt: ["não", "você", "para", "com", "uma", "os", "seu", "sua", "mais", "do", "em"],
  nl: ["het", "een", "en", "van", "voor", "je", "niet", "jouw", "met", "is", "de"],
};
export function guessLang(text: string, meta?: string[] | null): string {
  if (meta?.[0]) return meta[0].toLowerCase().slice(0, 2);
  const words = text.toLowerCase().split(/[^a-zà-ÿ]+/);
  let best = "", top = 1;
  for (const [l, list] of Object.entries(MOTS)) {
    const n = words.filter((w) => list.includes(w)).length;
    if (n > top) { best = l; top = n; }
  }
  return best;
}

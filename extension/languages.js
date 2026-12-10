// Languages the on-device reader can use. English is the default.
// The choice is stored in localStorage under LANGUAGE_STORAGE_KEY as a JSON
// array of codes, in the order below, for example ["eng","spa"].
// OCR joins the same codes with "+", for example "eng+spa".
// A language file is read only when a worker is started with that code.
// The files are bundled with the extension. Nothing is downloaded.

export const LANGUAGE_STORAGE_KEY = "screenshot-search-ocr-languages";

export const OCR_LANGUAGES = [
  { code: "eng", label: "English" },
  { code: "spa", label: "Spanish" },
  { code: "fra", label: "French" },
  { code: "por", label: "Portuguese" },
  { code: "deu", label: "German" },
];

const CODES = OCR_LANGUAGES.map((lang) => lang.code);
const KNOWN = new Set(CODES);

function labelFor(code) {
  return OCR_LANGUAGES.find((lang) => lang.code === code).label;
}

function joinLabels(labels) {
  if (labels.length <= 1) return labels[0] || "";
  if (labels.length === 2) return `${labels[0]} and ${labels[1]}`;
  return `${labels.slice(0, -1).join(", ")}, and ${labels[labels.length - 1]}`;
}

// Unknown codes are dropped. An empty selection falls back to English.
// The result follows OCR_LANGUAGES order, so English stays first when it is on.
export function normalizeLanguages(codes) {
  let list = [];
  if (Array.isArray(codes)) list = codes;
  else if (typeof codes === "string") list = codes.split(/[+\s,]+/);
  else return ["eng"];
  const seen = new Set();
  for (const raw of list) {
    const code = String(raw || "").trim().toLowerCase();
    if (KNOWN.has(code)) seen.add(code);
  }
  const ordered = CODES.filter((code) => seen.has(code));
  return ordered.length > 0 ? ordered : ["eng"];
}

export function languageString(codes) {
  return normalizeLanguages(codes).join("+");
}

export function languageList(codes) {
  return joinLabels(normalizeLanguages(codes).map(labelFor));
}

export function languageHint(codes) {
  const selected = normalizeLanguages(codes);
  const selectedLabels = selected.map(labelFor);
  const offLabels = OCR_LANGUAGES.filter((lang) => !selected.includes(lang.code)).map((lang) => lang.label);
  const reading = `Reading ${joinLabels(selectedLabels)}.`;
  if (offLabels.length === 0) {
    return `${reading} Every language file in this extension is in use. Nothing is downloaded.`;
  }
  const stay = offLabels.length === 1 ? "stays" : "stay";
  const pronoun = offLabels.length === 1 ? "it" : "them";
  return `${reading} ${joinLabels(offLabels)} ${stay} unloaded until you check ${pronoun}. Those files are already in this extension and load only when you index with them on. Nothing is downloaded.`;
}

export function readStoredLanguages(storage) {
  let raw = null;
  try {
    raw = storage.getItem(LANGUAGE_STORAGE_KEY);
  } catch {
    return ["eng"];
  }
  if (raw == null || raw === "") return ["eng"];
  try {
    return normalizeLanguages(JSON.parse(raw));
  } catch {
    return normalizeLanguages(raw);
  }
}

export function writeStoredLanguages(storage, codes) {
  const normalized = normalizeLanguages(codes);
  storage.setItem(LANGUAGE_STORAGE_KEY, JSON.stringify(normalized));
  return normalized;
}

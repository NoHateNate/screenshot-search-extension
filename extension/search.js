// Search extracted screenshot text.
// Every word must match. Case, accents, punctuation, and a few common OCR mix-ups
// are ignored. é, ñ, ç, ü, and ã lose their marks. ß folds to ss, so strasse
// matches Straße. Folding happens when comparing, not when a row is saved, so an
// index already in the browser still matches. The highlight keeps the original letters.
// A query word of 4 or more letters may also be one edit off (two edits at 8+).
// Those hits sort after exact matches. Fuzzy compares whole words, after the
// exact scan, so a short word can still match inside a longer one.

const CONFUSIONS = {
  0: "0o",
  o: "0o",
  1: "1il",
  i: "1il",
  l: "1il",
  5: "5s",
  s: "5s",
  2: "2z",
  z: "2z",
  8: "8b",
  b: "8b",
  6: "6g",
  g: "6g",
};

// Single-character swaps are cheap. Multi-character swaps (rn/m, vv/w) only
// run on longer words so a two-letter query does not match half the index.
const MULTI_MIN = 4;
const SNIPPET_RADIUS = 42;
const PREVIEW_LIMIT = 90;

const preparedCache = new WeakMap();

// Single-character confusions are free during an edit, so a misread digit does
// not use up the one-edit budget. The exact regex path still handles rn/m and vv/w.
const CANON = {
  o: "0",
  i: "1",
  l: "1",
  s: "5",
  z: "2",
  b: "8",
  g: "6",
};

let bandPrev = new Uint16Array(32);
let bandCurr = new Uint16Array(32);

export function editBudget(word) {
  const length = typeof word === "string" ? word.length : 0;
  if (length >= 8) return 2;
  if (length >= 4) return 1;
  return 0;
}

// Locale-invariant case fold of one code point. toLocaleLowerCase() follows the
// phone language, and in Turkish it maps I to ı, which the a-z filter would
// delete. ASCII A-Z is mapped by code point so a capital still matches when
// case conversion leaves it unchanged. ß folds to ss. Marks come off after that.
function foldCodePoint(ch) {
  if (ch === "|") return "i";
  const cp = ch.codePointAt(0);
  if (cp >= 0x41 && cp <= 0x5a) return String.fromCharCode(cp + 32);
  if ((cp >= 0x61 && cp <= 0x7a) || (cp >= 0x30 && cp <= 0x39)) return ch;
  if (cp === 0x130) return "i";
  let text = ch.normalize("NFKD").toLowerCase();
  let out = "";
  for (const c of text) {
    const code = c.charCodeAt(0);
    if (code >= 0x41 && code <= 0x5a) out += String.fromCharCode(code + 32);
    else if (c === "ß") out += "ss";
    else if (c === "ı") out += "i";
    else out += c;
  }
  return out.replace(/\p{M}/gu, "");
}

function matchLetters(ch) {
  const folded = foldCodePoint(ch);
  let letters = "";
  for (const c of folded) {
    if ((c >= "a" && c <= "z") || (c >= "0" && c <= "9")) letters += c;
  }
  return letters;
}

function foldWord(word) {
  let out = "";
  for (let i = 0; i < word.length; ) {
    const cp = word.codePointAt(i);
    const raw = cp > 0xffff ? String.fromCodePoint(cp) : word[i];
    out += matchLetters(raw);
    i += raw.length;
  }
  return out;
}

export function canonWord(word) {
  const folded = foldWord(typeof word === "string" ? word : "");
  let out = "";
  for (const ch of folded) out += CANON[ch] || ch;
  return out;
}

// Levenshtein distance, or max + 1 when the distance is larger than max.
export function editDistanceAtMost(a, b, max) {
  if (a === b) return 0;
  const al = a.length;
  const bl = b.length;
  const cap = max + 1;
  if (Math.abs(al - bl) > max) return cap;
  if (al === 0) return bl <= max ? bl : cap;
  if (bl === 0) return al <= max ? al : cap;
  const need = bl + 1;
  if (bandPrev.length < need) {
    bandPrev = new Uint16Array(need);
    bandCurr = new Uint16Array(need);
  }
  let prev = bandPrev;
  let curr = bandCurr;
  for (let j = 0; j <= bl; j += 1) prev[j] = j <= max ? j : cap;
  for (let i = 1; i <= al; i += 1) {
    curr[0] = i <= max ? i : cap;
    let rowMin = curr[0];
    const from = Math.max(1, i - max);
    const to = Math.min(bl, i + max);
    for (let j = 1; j < from; j += 1) curr[j] = cap;
    const aCode = a.charCodeAt(i - 1);
    for (let j = from; j <= to; j += 1) {
      const cost = aCode === b.charCodeAt(j - 1) ? 0 : 1;
      let value = prev[j] + 1;
      const inserted = curr[j - 1] + 1;
      if (inserted < value) value = inserted;
      const replaced = prev[j - 1] + cost;
      if (replaced < value) value = replaced;
      if (value > cap) value = cap;
      curr[j] = value;
      if (value < rowMin) rowMin = value;
    }
    for (let j = to + 1; j <= bl; j += 1) curr[j] = cap;
    if (rowMin > max) return cap;
    const swap = prev;
    prev = curr;
    curr = swap;
  }
  return prev[bl] <= max ? prev[bl] : cap;
}

export function analyze(text) {
  const source = typeof text === "string" ? text : "";
  let norm = "";
  const map = [];
  let started = false;
  let gap = false;

  for (let i = 0; i < source.length; ) {
    const cp = source.codePointAt(i);
    const raw = cp > 0xffff ? String.fromCodePoint(cp) : source[i];
    const letters = matchLetters(raw);
    if (!letters) {
      if (started) gap = true;
      i += raw.length;
      continue;
    }
    if (gap) {
      map.push(i);
      norm += " ";
      gap = false;
    }
    for (const ch of letters) {
      map.push(i);
      norm += ch;
    }
    started = true;
    i += raw.length;
  }

  return { source, norm, map };
}

export function queryWords(query) {
  const norm = analyze(query).norm;
  return norm ? norm.split(" ") : [];
}

function fuzzySource(word) {
  const multi = word.length >= MULTI_MIN;
  let out = "";
  for (let i = 0; i < word.length; i += 1) {
    const ch = word[i];
    const next = word[i + 1];
    if (multi && ch === "r" && next === "n") {
      out += "(?:rn|m)";
      i += 1;
      continue;
    }
    if (multi && ch === "m") {
      out += "(?:m|rn)";
      continue;
    }
    if (multi && ch === "v" && next === "v") {
      out += "(?:vv|w)";
      i += 1;
      continue;
    }
    if (multi && ch === "w") {
      out += "(?:w|vv)";
      continue;
    }
    const group = CONFUSIONS[ch];
    out += group ? `[${group}]` : ch;
  }
  return out;
}

function mergeRanges(ranges) {
  if (ranges.length === 0) return [];
  const sorted = [...ranges].sort((a, b) => a[0] - b[0] || a[1] - b[1]);
  const merged = [[sorted[0][0], sorted[0][1]]];
  for (let i = 1; i < sorted.length; i += 1) {
    const last = merged[merged.length - 1];
    const [start, end] = sorted[i];
    if (start <= last[1]) last[1] = Math.max(last[1], end);
    else merged.push([start, end]);
  }
  return merged;
}

function rangesFor(prepared, words) {
  const collected = [];
  for (const word of words) {
    const re = new RegExp(fuzzySource(word), "gi");
    let found = false;
    for (let match = re.exec(prepared.norm); match; match = re.exec(prepared.norm)) {
      found = true;
      const endNorm = match.index + match[0].length - 1;
      const start = prepared.map[match.index];
      const end = prepared.map[endNorm] + 1;
      if (end > start) collected.push([start, end]);
      if (match[0].length === 0) re.lastIndex += 1;
    }
    if (!found) return null;
  }
  return mergeRanges(collected);
}

export function previewText(text, limit = PREVIEW_LIMIT) {
  const clean = (typeof text === "string" ? text : "").replace(/\s+/g, " ").trim();
  if (clean.length <= limit) return clean;
  return `${clean.slice(0, limit - 1).trimEnd()}…`;
}

function pushSegment(segments, text, match) {
  if (!text) return;
  const prev = segments[segments.length - 1];
  if (prev && prev.match === match) prev.text += text;
  else segments.push({ text, match });
}

function segmentsFrom(source, ranges, windowed) {
  if (!ranges || ranges.length === 0) {
    const preview = previewText(source);
    return preview ? [{ text: preview, match: false }] : [];
  }

  let from = 0;
  let to = source.length;
  if (windowed) {
    const anchor = ranges[0][0];
    const anchorEnd = ranges[0][1];
    from = Math.max(0, anchor - SNIPPET_RADIUS);
    to = Math.min(source.length, Math.max(anchor + SNIPPET_RADIUS, anchorEnd));
  }

  const segments = [];
  if (from > 0) pushSegment(segments, "…", false);
  let cursor = from;
  for (const [start, end] of ranges) {
    const lo = Math.max(start, from);
    const hi = Math.min(end, to);
    if (hi <= from || lo >= to) continue;
    if (lo > cursor) pushSegment(segments, source.slice(cursor, lo), false);
    if (hi > lo) pushSegment(segments, source.slice(lo, hi), true);
    cursor = Math.max(cursor, hi);
  }
  if (cursor < to) pushSegment(segments, source.slice(cursor, to), false);
  if (to < source.length) pushSegment(segments, "…", false);
  return segments;
}

function tokensFrom(norm) {
  const tokens = [];
  const byLength = [];
  let i = 0;
  while (i < norm.length) {
    while (norm[i] === " ") i += 1;
    if (i >= norm.length) break;
    const start = i;
    while (i < norm.length && norm[i] !== " ") i += 1;
    const word = norm.slice(start, i);
    const token = { word, canon: canonWord(word), start, end: i };
    tokens.push(token);
    const bucket = byLength[token.canon.length];
    if (bucket) bucket.push(token);
    else byLength[token.canon.length] = [token];
  }
  return { tokens, byLength };
}

function preparedField(text) {
  const field = analyze(text || "");
  const indexed = tokensFrom(field.norm);
  field.tokens = indexed.tokens;
  field.byLength = indexed.byLength;
  return field;
}

function preparedFor(item) {
  let cached = preparedCache.get(item);
  if (!cached) {
    cached = {
      text: preparedField(item.text),
      name: preparedField(item.name),
    };
    preparedCache.set(item, cached);
  }
  return cached;
}

function tokenRange(prepared, token) {
  const start = prepared.map[token.start];
  const end = prepared.map[token.end - 1] + 1;
  if (!(end > start)) return null;
  return [start, end];
}

function fuzzyHits(prepared, canonQuery, budget) {
  const qLen = canonQuery.length;
  let best = null;
  const lo = qLen - budget > 0 ? qLen - budget : 0;
  const hi = qLen + budget;
  for (let len = lo; len <= hi; len += 1) {
    const bucket = prepared.byLength[len];
    if (!bucket) continue;
    for (const token of bucket) {
      if (token.canon === canonQuery) {
        if (!best || best.distance > 0) best = { distance: 0, tokens: [token] };
        else best.tokens.push(token);
        continue;
      }
      if (best && best.distance === 0) continue;
      const distance = editDistanceAtMost(canonQuery, token.canon, budget);
      if (distance > budget) continue;
      if (!best || distance < best.distance) best = { distance, tokens: [token] };
      else if (distance === best.distance) best.tokens.push(token);
    }
  }
  return best;
}

function matchField(prepared, words, canonWords, budgets) {
  const ranges = [];
  let edits = 0;
  for (let i = 0; i < words.length; i += 1) {
    const exact = rangesFor(prepared, [words[i]]);
    if (exact) {
      ranges.push(...exact);
      continue;
    }
    const budget = budgets[i];
    if (budget === 0) return null;
    const hit = fuzzyHits(prepared, canonWords[i], budget);
    if (!hit) return null;
    edits += hit.distance;
    for (const token of hit.tokens) {
      const range = tokenRange(prepared, token);
      if (range) ranges.push(range);
    }
  }
  if (ranges.length === 0) return null;
  return { ranges: mergeRanges(ranges), edits };
}

function rank(hit) {
  if (hit.matchedBy === "all") return 0;
  const fuzzy = hit.matchQuality === "fuzzy" ? 2 : 0;
  const name = hit.matchedBy === "name" ? 1 : 0;
  return fuzzy + name;
}

// items are { name, text, ... }. An empty query returns every item.
// matchedBy is "all", "text", or "name". matchQuality is "all", "exact", or "fuzzy".
// segments are { text, match }.
export function searchScreenshots(items, query) {
  const words = queryWords(query);
  const canonWords = words.map(canonWord);
  const budgets = words.map(editBudget);
  const results = [];
  for (const item of items) {
    if (words.length === 0) {
      results.push({
        item,
        segments: item.error ? [] : segmentsFrom(item.text || "", null, false),
        matchedBy: "all",
        matchQuality: "all",
        edits: 0,
      });
      continue;
    }
    const prepared = preparedFor(item);
    const textHit = matchField(prepared.text, words, canonWords, budgets);
    if (textHit) {
      results.push({
        item,
        segments: segmentsFrom(prepared.text.source, textHit.ranges, true),
        matchedBy: "text",
        matchQuality: textHit.edits > 0 ? "fuzzy" : "exact",
        edits: textHit.edits,
      });
      continue;
    }
    const nameHit = matchField(prepared.name, words, canonWords, budgets);
    if (nameHit) {
      results.push({
        item,
        segments: segmentsFrom(prepared.name.source, nameHit.ranges, true),
        matchedBy: "name",
        matchQuality: nameHit.edits > 0 ? "fuzzy" : "exact",
        edits: nameHit.edits,
      });
    }
  }
  results.sort((a, b) => {
    const byRank = rank(a) - rank(b);
    if (byRank !== 0) return byRank;
    return a.edits - b.edits;
  });
  return results;
}

import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import { gunzipSync } from "node:zlib";
import test from "node:test";
import {
  LANGUAGE_STORAGE_KEY,
  OCR_LANGUAGES,
  languageHint,
  languageList,
  languageString,
  normalizeLanguages,
  readStoredLanguages,
  writeStoredLanguages,
} from "./languages.js";

const root = new URL("./", import.meta.url);

function read(name) {
  return readFileSync(new URL(name, root), "utf8");
}

function memoryStorage(initial = {}) {
  const data = { ...initial };
  return {
    getItem(key) {
      return Object.prototype.hasOwnProperty.call(data, key) ? data[key] : null;
    },
    setItem(key, value) {
      data[key] = String(value);
    },
  };
}

test("English is the default and selected languages join in checkbox order", () => {
  assert.deepEqual(normalizeLanguages(undefined), ["eng"]);
  assert.deepEqual(normalizeLanguages([]), ["eng"]);
  assert.deepEqual(normalizeLanguages("nope"), ["eng"]);
  assert.deepEqual(normalizeLanguages(["spa", "zzz", "eng", "spa"]), ["eng", "spa"]);
  assert.equal(languageString(["deu", "fra"]), "fra+deu");
  assert.equal(languageString("eng+spa"), "eng+spa");
  assert.equal(languageString("eng,spa"), "eng+spa");
  assert.equal(languageString("eng spa"), "eng+spa");
  assert.equal(languageString(["spa"]), "spa");
  assert.equal(languageList(["eng", "spa"]), "English and Spanish");
});

test("the language choice persists in localStorage and survives a reload", () => {
  const storage = memoryStorage();
  assert.deepEqual(readStoredLanguages(storage), ["eng"]);
  const saved = writeStoredLanguages(storage, ["spa", "eng", "spa"]);
  assert.deepEqual(saved, ["eng", "spa"]);
  assert.equal(storage.getItem(LANGUAGE_STORAGE_KEY), '["eng","spa"]');
  assert.equal(LANGUAGE_STORAGE_KEY, "screenshot-search-ocr-languages");

  const reloaded = memoryStorage({ [LANGUAGE_STORAGE_KEY]: storage.getItem(LANGUAGE_STORAGE_KEY) });
  assert.deepEqual(readStoredLanguages(reloaded), ["eng", "spa"]);
  assert.equal(languageString(readStoredLanguages(reloaded)), "eng+spa");

  writeStoredLanguages(reloaded, ["deu"]);
  assert.deepEqual(readStoredLanguages(reloaded), ["deu"]);
  assert.equal(languageString(readStoredLanguages(reloaded)), "deu");
});

test("a blocked or corrupt store falls back to English", () => {
  const blocked = {
    getItem() {
      throw new Error("blocked");
    },
    setItem() {
      throw new Error("blocked");
    },
  };
  assert.deepEqual(readStoredLanguages(blocked), ["eng"]);
  assert.throws(() => writeStoredLanguages(blocked, ["spa"]));

  const storage = memoryStorage({ [LANGUAGE_STORAGE_KEY]: "{" });
  assert.deepEqual(readStoredLanguages(storage), ["eng"]);
  storage.setItem(LANGUAGE_STORAGE_KEY, "eng+fra");
  assert.deepEqual(readStoredLanguages(storage), ["eng", "fra"]);
  storage.setItem(LANGUAGE_STORAGE_KEY, "[]");
  assert.deepEqual(readStoredLanguages(storage), ["eng"]);
});

test("the hint names what is on and what stays unloaded", () => {
  const english = languageHint(["eng"]);
  assert.match(english, /^Reading English\./);
  assert.match(english, /Spanish, French, Portuguese, and German stay unloaded/);
  const both = languageHint(["spa", "eng"]);
  assert.match(both, /^Reading English and Spanish\./);
  assert.match(both, /French, Portuguese, and German stay unloaded/);
  assert.doesNotMatch(both, /Spanish stays unloaded|Spanish stay unloaded/);
  const all = languageHint(OCR_LANGUAGES.map((lang) => lang.code));
  assert.match(all, /Nothing is downloaded/);
  assert.match(english, /Nothing is downloaded/);
  assert.doesNotMatch(english, /download from this site|downloads from this site/);
});

test("the page offers the five languages and does not say English text only", () => {
  const html = read("index.html");
  const app = read("app.js");
  assert.doesNotMatch(html, /English text only/);
  assert.match(html, /id="lang-picker"/);
  assert.match(app, /readStoredLanguages/);
  assert.match(app, /writeStoredLanguages/);
  for (const lang of OCR_LANGUAGES) {
    assert.match(html, new RegExp(`value="${lang.code}"`));
    assert.match(html, new RegExp(lang.label));
  }
});

test("page code does not point OCR at a CDN", () => {
  for (const file of [
    "languages.js",
    "ocr.js",
    "app.js",
    "index.html",
    "background.js",
    "manifest.firefox.json",
    "manifest.edge.json",
  ]) {
    assert.doesNotMatch(
      read(file),
      /cdn\.jsdelivr|tessdata\.projectnaptha|unpkg\.com|cdnjs\.cloudflare|fonts\.googleapis/i,
      file,
    );
  }
  const ocr = read("ocr.js");
  assert.match(ocr, /tesseract-core-relaxedsimd-lstm\.wasm\.js/);
  assert.match(ocr, /workerBlobURL:\s*false/);
  assert.match(ocr, /vendor\/tessdata/);
  const worker = read("vendor/tesseract/worker.min.js");
  const library = read("vendor/tesseract/tesseract.esm.min.js");
  assert.doesNotMatch(worker, /cdn\.jsdelivr|https?:\/\//i);
  assert.doesNotMatch(library, /cdn\.jsdelivr|https?:\/\//i);
});

// Gzip bytes of the official tessdata_fast 4.0.0 models. The uncompressed
// bytes match https://github.com/tesseract-ocr/tessdata_fast/tree/4.0.0 .
const TRAINEDDATA = {
  eng: { gzip: 1984273, raw: 4113088, sha256: "18c1ac52b75e35d44735fb6c2a60acfaf23033524653200738e98f0243edb75b" },
  spa: { gzip: 1137561, raw: 2294433, sha256: "8db1167a8c9bb015ac8e97278384c3b07dfa9bc8271569beea071d9e296b4487" },
  fra: { gzip: 609363, raw: 1130365, sha256: "9800c70d1db21689e1ee91b5c81fe4c822120fa92cf5f0dab0d2b81b616fd468" },
  por: { gzip: 1009185, raw: 1982756, sha256: "7b0f1749aa255a593b14160c75f74690be740edcae94c5a45efc24ab50235f4d" },
  deu: { gzip: 854318, raw: 1525436, sha256: "acb48fa5d63b5088b6299bda4a700d86e97bb9421253be8fc4af8ea2d8247740" },
};

test("vendored language files are the fast models, gzip, with the documented sizes", () => {
  for (const [code, expected] of Object.entries(TRAINEDDATA)) {
    const path = new URL(`vendor/tessdata/${code}.traineddata.gz`, root);
    assert.equal(existsSync(path), true, code);
    const gzip = readFileSync(path);
    assert.equal(gzip.length, expected.gzip, code);
    assert.equal(gzip[0], 0x1f);
    assert.equal(gzip[1], 0x8b);
    assert.equal(createHash("sha256").update(gzip).digest("hex"), expected.sha256, code);
    assert.equal(gunzipSync(gzip).length, expected.raw, code);
  }
  const license = read("vendor/tessdata/LICENSE");
  assert.match(license, /Apache License/);
  assert.match(license, /Version 2\.0/);
});

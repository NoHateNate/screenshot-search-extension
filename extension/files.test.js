import assert from "node:assert/strict";
import test from "node:test";
import {
  MAX_IMAGES,
  OCR_VERSION,
  dedupeByPath,
  estimateRemainingMs,
  formatRemaining,
  isImageName,
  needsOcr,
  normalizePath,
  planUpdate,
  readerRefreshReason,
  savedLanguageString,
} from "./files.js";

test("image names are png, jpg, jpeg, and webp, and hidden files are skipped", () => {
  assert.equal(isImageName("shot.PNG"), true);
  assert.equal(isImageName("shot.jpeg"), true);
  assert.equal(isImageName("dir/shot.WEBP"), true);
  assert.equal(isImageName("my.backup.jpg"), true);
  assert.equal(isImageName("shot.gif"), false);
  assert.equal(isImageName("shot"), false);
  assert.equal(isImageName("notes.txt"), false);
  assert.equal(isImageName(".hidden.png"), false);
  assert.equal(isImageName("dir/.secret.webp"), false);
  assert.equal(isImageName(""), false);
  assert.equal(isImageName(null), false);
});

test("paths use forward slashes and drop a leading ./", () => {
  assert.equal(normalizePath("folder\\shot.png"), "folder/shot.png");
  assert.equal(normalizePath("./shot.png"), "shot.png");
  assert.equal(normalizePath("shot.png"), "shot.png");
});

test("the same name, size, and lastModified does not need OCR", () => {
  const file = { path: "notes/shot.png", size: 100, lastModified: 50 };
  const saved = { path: "notes/shot.png", size: 100, lastModified: 50, ocrVersion: OCR_VERSION };
  assert.equal(needsOcr(file, saved), false);
});

test("a row saved by an older reader is read again", () => {
  const file = { path: "shot.png", size: 100, lastModified: 50 };
  assert.equal(needsOcr(file, { size: 100, lastModified: 50 }), true);
  assert.equal(needsOcr(file, { size: 100, lastModified: 50, ocrVersion: 1 }), true);
  assert.equal(OCR_VERSION, 2);
});

test("a new file, a size change, a lastModified change, or a previous error needs OCR", () => {
  const file = { path: "shot.png", size: 100, lastModified: 50 };
  assert.equal(needsOcr(file, null), true);
  assert.equal(needsOcr(file, undefined), true);
  assert.equal(needsOcr(file, { size: 90, lastModified: 50 }), true);
  assert.equal(needsOcr(file, { size: 100, lastModified: 40 }), true);
  assert.equal(needsOcr(file, { size: 100, lastModified: 50, error: "unreadable" }), true);
});

test("duplicate paths keep the last size and lastModified", () => {
  const [only] = dedupeByPath([
    { path: "a\\b.png", size: 1, lastModified: 1 },
    { path: "a/b.png", size: 9, lastModified: 3 },
  ]);
  assert.equal(only.path, "a/b.png");
  assert.equal(only.size, 9);
  assert.equal(only.lastModified, 3);
});

test("an unchanged file is skipped and a changed file is read again", () => {
  const plan = planUpdate(
    [
      { path: "same.png", size: 10, lastModified: 1 },
      { path: "edited.png", size: 12, lastModified: 2 },
      { path: "fresh.png", size: 4, lastModified: 8 },
    ],
    [
      { path: "same.png", size: 10, lastModified: 1, ocrVersion: OCR_VERSION },
      { path: "edited.png", size: 11, lastModified: 2, ocrVersion: OCR_VERSION },
    ],
  );
  assert.deepEqual(plan.unchanged.map((file) => file.path), ["same.png"]);
  assert.deepEqual(plan.ocr.map((file) => file.path), ["edited.png", "fresh.png"]);
  assert.equal(plan.omitted, 0);
});

test("a failed file is read again even when the name, size, and lastModified match", () => {
  const plan = planUpdate(
    [{ path: "bad.png", size: 5, lastModified: 5 }],
    [{ path: "bad.png", size: 5, lastModified: 5, error: "This file isn't a readable image." }],
  );
  assert.deepEqual(plan.ocr.map((file) => file.path), ["bad.png"]);
  assert.deepEqual(plan.unchanged, []);
});

test("new files stop at the index cap and later paths are left out", () => {
  const plan = planUpdate(
    [
      { path: "c.png", size: 1, lastModified: 1 },
      { path: "a.png", size: 1, lastModified: 1 },
      { path: "b.png", size: 1, lastModified: 1 },
    ],
    [{ path: "kept.png", size: 2, lastModified: 2 }],
    2,
  );
  assert.deepEqual(plan.ocr.map((file) => file.path), ["a.png"]);
  assert.equal(plan.omitted, 2);
  assert.equal(MAX_IMAGES, 2000);
});

test("a full index still refreshes a file already in it", () => {
  const plan = planUpdate(
    [
      { path: "kept.png", size: 9, lastModified: 4 },
      { path: "new.png", size: 1, lastModified: 1 },
    ],
    [{ path: "kept.png", size: 2, lastModified: 2 }],
    1,
  );
  assert.deepEqual(plan.ocr.map((file) => file.path), ["kept.png"]);
  assert.equal(plan.omitted, 1);
});

test("an English index stays put until another language is selected", () => {
  const file = { path: "notes.png", size: 10, lastModified: 1 };
  const saved = { path: "notes.png", size: 10, lastModified: 1, ocrVersion: OCR_VERSION };
  assert.equal(savedLanguageString(saved), "eng");
  assert.equal(savedLanguageString({ ocrLangs: "eng+spa" }), "eng+spa");
  assert.equal(needsOcr(file, saved), false);
  assert.equal(needsOcr(file, saved, "eng"), false);
  assert.equal(needsOcr(file, { ...saved, ocrLangs: "eng" }, "eng"), false);
  assert.equal(needsOcr(file, saved, "eng+spa"), true);
  assert.equal(needsOcr(file, { ...saved, ocrLangs: "eng+spa" }, "eng+spa"), false);
  assert.equal(needsOcr(file, { ...saved, ocrLangs: "eng+spa" }, "eng"), true);

  const indexed = [
    saved,
    { path: "already.png", size: 8, lastModified: 2, ocrVersion: OCR_VERSION, ocrLangs: "eng+spa" },
  ];
  const files = indexed.map(({ path, size, lastModified }) => ({ path, size, lastModified }));
  const englishOnly = planUpdate([file], [saved]);
  assert.deepEqual(englishOnly.ocr, []);
  const backToEnglish = planUpdate(files, indexed);
  assert.deepEqual(backToEnglish.ocr.map((row) => row.path), ["already.png"]);
  assert.deepEqual(backToEnglish.unchanged.map((row) => row.path), ["notes.png"]);
  const spanish = planUpdate(files, indexed, MAX_IMAGES, "eng+spa");
  assert.deepEqual(spanish.ocr.map((row) => row.path), ["notes.png"]);
  assert.deepEqual(spanish.unchanged.map((row) => row.path), ["already.png"]);
  assert.deepEqual(readerRefreshReason(indexed, "eng"), { version: false, language: true });
  assert.deepEqual(readerRefreshReason([saved], "eng"), { version: false, language: false });
  assert.deepEqual(readerRefreshReason([{ ocrVersion: 1, ocrLangs: "eng" }], "eng+spa"), {
    version: true,
    language: true,
  });
});

test("re-picking a folder skips files with the same name, size, and lastModified", () => {
  const indexed = [
    {
      path: "Screenshots/invoice.png",
      size: 25360,
      lastModified: 1700000000000,
      ocrVersion: OCR_VERSION,
      ocrLangs: "eng",
    },
    {
      path: "Screenshots/notes/todo.jpg",
      size: 1000,
      lastModified: 1700000001000,
      ocrVersion: OCR_VERSION,
      ocrLangs: "eng",
    },
  ];
  const repick = [
    { path: "Screenshots/invoice.png", size: 25360, lastModified: 1700000000000 },
    { path: "Screenshots/notes/todo.jpg", size: 1000, lastModified: 1700000001000 },
    { path: "Screenshots/new.webp", size: 20, lastModified: 1700000002000 },
    { path: "Screenshots/invoice.png", size: 25360, lastModified: 1700000003000 },
  ];
  const plan = planUpdate(repick, indexed);
  assert.deepEqual(
    plan.unchanged.map((file) => file.path),
    ["Screenshots/notes/todo.jpg"],
  );
  assert.deepEqual(
    plan.ocr.map((file) => file.path),
    ["Screenshots/invoice.png", "Screenshots/new.webp"],
  );
  assert.equal(plan.omitted, 0);
});

test("rescan of an unchanged folder does no OCR", () => {
  const indexed = [
    { path: "trip/one.png", size: 20, lastModified: 100, ocrVersion: OCR_VERSION },
    { path: "trip/two.jpg", size: 30, lastModified: 200, ocrVersion: OCR_VERSION },
  ];
  const plan = planUpdate(indexed, indexed);
  assert.deepEqual(plan.ocr, []);
  assert.equal(plan.unchanged.length, 2);
  assert.equal(plan.omitted, 0);
});

test("remaining time is the average so far times the images left", () => {
  assert.equal(estimateRemainingMs(0, 10, 1000), 0);
  assert.equal(estimateRemainingMs(4, 10, 2000), 3000);
  assert.equal(estimateRemainingMs(10, 10, 2000), 0);
  assert.equal(estimateRemainingMs(2, 4, -5), 0);
  assert.equal(estimateRemainingMs(2, 4, Number.NaN), 0);
});

test("remaining time is phrased for seconds, minutes, and hours", () => {
  assert.equal(formatRemaining(0), "");
  assert.equal(formatRemaining(4_000), "a few seconds left");
  assert.equal(formatRemaining(12_000), "about 12 seconds left");
  assert.equal(formatRemaining(60_000), "about 1 minute left");
  assert.equal(formatRemaining(120_000), "about 2 minutes left");
  assert.equal(formatRemaining(60 * 60 * 1000), "about 1 hour left");
  assert.equal(formatRemaining(90 * 60 * 1000), "about 1 h 30 min left");
});

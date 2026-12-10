import assert from "node:assert/strict";
import test from "node:test";
import { editBudget, editDistanceAtMost, previewText, queryWords, searchScreenshots } from "./search.js";

function hit(text, query, name = "shot.png") {
  return searchScreenshots([{ name, text }], query)[0];
}

function marked(result) {
  return (result?.segments || [])
    .filter((segment) => segment.match)
    .map((segment) => segment.text)
    .join("");
}

test("an empty query returns every screenshot", () => {
  const results = searchScreenshots(
    [
      { name: "a.png", text: "Alpha" },
      { name: "b.png", text: "Beta", error: "unreadable" },
    ],
    "   ",
  );
  assert.equal(results.length, 2);
  assert.equal(results[0].matchedBy, "all");
  assert.equal(results[0].segments[0].text, "Alpha");
  assert.deepEqual(results[1].segments, []);
});

test("matching is case-insensitive and ignores punctuation and extra spaces", () => {
  const result = hit("Hello,   world!", "  HELLO   world ");
  assert.ok(result);
  assert.equal(result.matchedBy, "text");
  assert.equal(marked(result).toLowerCase(), "helloworld");
});

test("any query case matches any indexed case, including a close match", () => {
  const text = "The Band Used oy WAHL HOME P; LIMA AAA CORDLESS RO bla...";
  const unrelated = { name: "list.png", text: "a grocery list for bread" };
  for (const query of ["wahl", "Wahl", "WAHL"]) {
    const results = searchScreenshots(
      [unrelated, { name: "clipper.png", text }],
      query,
    );
    assert.equal(results.length, 1, query);
    assert.equal(results[0].item.name, "clipper.png");
    assert.equal(results[0].matchQuality, "exact");
    assert.equal(results[0].edits, 0);
    assert.equal(marked(results[0]), "WAHL");
    assert.deepEqual(queryWords(query), ["wahl"]);
  }

  const lower = hit("wahl", "WAHL");
  assert.equal(lower.matchQuality, "exact");
  assert.equal(marked(lower), "wahl");

  const fuzzy = hit(text, "wahk");
  assert.equal(fuzzy.matchQuality, "fuzzy");
  assert.equal(fuzzy.edits, 1);
  assert.equal(marked(fuzzy), "WAHL");

  const fuzzyCaps = hit("wahl home", "WAHK");
  assert.equal(fuzzyCaps.matchQuality, "fuzzy");
  assert.equal(marked(fuzzyCaps), "wahl");

  const named = hit("no words here", "INVOICE", "photos/Invoice.png");
  assert.equal(named.matchedBy, "name");
  assert.equal(marked(named), "Invoice");
});

test("case fold ignores the phone language and treats ß as ss", () => {
  assert.equal(marked(hit("INVOICE", "invoice")), "INVOICE");
  assert.equal(marked(hit("invoice", "İnvoice")), "invoice");
  assert.deepEqual(queryWords("ınvoice"), ["invoice"]);
  assert.equal(marked(hit("CAFÉ", "cafe")), "CAFÉ");
  assert.equal(marked(hit("cafe", "CAFÉ")), "cafe");

  const fromSharp = hit("Straße", "STRASSE");
  assert.equal(fromSharp.matchQuality, "exact");
  assert.equal(marked(fromSharp), "Straße");
  const fromAscii = hit("STRASSE", "straße");
  assert.equal(fromAscii.matchQuality, "exact");
  assert.equal(marked(fromAscii), "STRASSE");
  assert.equal(hit("strategy exercise", "straße"), undefined);
});

test("every word has to match, in any order", () => {
  assert.ok(hit("The world says hello", "hello world"));
  assert.equal(hit("hello there", "hello world"), undefined);
});

test("a word matches inside a longer word", () => {
  assert.ok(hit("category: photos", "cat"));
});

test("accents fold so cafe matches café", () => {
  const result = hit("Café menu", "cafe");
  assert.ok(result);
  assert.match(marked(result).toLowerCase(), /caf/);
});

test("é, ñ, ç, ü, ã, and ß fold, and a close match still works", () => {
  const cases = [
    ["café", "cafe", "café"],
    ["mañana", "manana", "mañana"],
    ["garçon", "garcon", "garçon"],
    ["über", "uber", "über"],
    ["ação", "acao", "ação"],
    ["straße", "strasse", "straße"],
    ["STRASSE", "straße", "STRASSE"],
  ];
  for (const [text, query, mark] of cases) {
    const result = hit(text, query);
    assert.equal(result.matchQuality, "exact", `${query} in ${text}`);
    assert.equal(result.edits, 0, text);
    assert.equal(marked(result), mark);
  }

  const closeCafe = hit("Café mañana", "cafa");
  assert.equal(closeCafe.matchQuality, "fuzzy");
  assert.equal(closeCafe.edits, 1);
  assert.match(marked(closeCafe), /Café/);

  const closeStreet = hit("die Straße", "strase");
  assert.equal(closeStreet.matchQuality, "fuzzy");
  assert.equal(closeStreet.edits, 1);
  assert.equal(marked(closeStreet), "Straße");

  const wahl = hit("the logo was read as WAAL", "wahl");
  assert.equal(wahl.matchQuality, "fuzzy");
  assert.equal(wahl.edits, 1);
});

test("0 and O are treated as the same character", () => {
  assert.ok(hit("NOTE O", "note 0"));
  assert.ok(hit("code 0", "code O"));
});

test("1, l, I, and a pipe are treated as the same character", () => {
  assert.ok(hit("bi11 due", "bill"));
  assert.ok(hit("hel|o there", "hello"));
  assert.ok(hit("Item 1", "item l"));
});

test("5 and S are treated as the same character", () => {
  assert.ok(hit("pa55word reset", "password"));
});

test("rn and m are interchangeable on longer words", () => {
  assert.ok(hit("The modem blinked", "modern"));
  assert.ok(hit("modern furniture", "modem"));
});

test("short queries do not use the rn/m swap", () => {
  assert.equal(hit("rnorn", "mom"), undefined);
  assert.equal(queryWords("mom").length, 1);
});

test("a query made only of punctuation matches everything", () => {
  const results = searchScreenshots([{ name: "a.png", text: "hello" }], "...");
  assert.equal(results.length, 1);
  assert.equal(results[0].matchedBy, "all");
});

test("punctuation is not compiled as a regular expression", () => {
  // [a-z]+ would match "hello" if the query were a regex. The brackets are ignored,
  // so this is a search for the words "a" and "z".
  assert.equal(hit("hello", "[a-z]+"), undefined);
  assert.ok(hit("zebra", "a z"));
});

test("the file name matches when the text does not", () => {
  const result = hit("no words here", "invoice", "photos/invoice.png");
  assert.equal(result.matchedBy, "name");
  assert.match(marked(result).toLowerCase(), /invoice/);
});

test("highlights keep the original characters and add a snippet window", () => {
  const text = `${"a".repeat(80)} Hello there ${"b".repeat(80)}`;
  const result = hit(text, "hello");
  assert.equal(marked(result), "Hello");
  const flat = result.segments.map((segment) => segment.text).join("");
  assert.ok(flat.startsWith("…"));
  assert.ok(flat.endsWith("…"));
  assert.match(flat, /Hello/);
});

test("nearby words are both highlighted", () => {
  const result = hit("alpha and beta", "beta alpha");
  const words = result.segments.filter((segment) => segment.match).map((segment) => segment.text);
  assert.deepEqual(words.sort(), ["alpha", "beta"]);
});

test("a screenshot with no text can still be found by name", () => {
  const result = hit("", "shot", "shot.png");
  assert.equal(result.matchedBy, "name");
});

function fullDistance(a, b) {
  const prev = new Array(b.length + 1);
  const curr = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j += 1) prev[j] = j;
  for (let i = 1; i <= a.length; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= b.length; j += 1) prev[j] = curr[j];
  }
  return prev[b.length];
}

test("edit distance matches a full Levenshtein check and respects the cap", () => {
  assert.equal(editDistanceAtMost("wahl", "waal", 1), 1);
  assert.equal(editDistanceAtMost("bluebird", "bluuebird", 2), 1);
  assert.equal(editDistanceAtMost("debounce", "debouce", 1), 1);
  assert.equal(editDistanceAtMost("kitten", "sitting", 2), 3);
  assert.equal(editDistanceAtMost("ab", "ba", 1), 2);
  assert.equal(editBudget("cat"), 0);
  assert.equal(editBudget("wahl"), 1);
  assert.equal(editBudget("debounce"), 2);
  const alphabet = "abcdefghij";
  let seed = 17;
  const next = () => {
    seed = (seed * 16807) % 2147483647;
    return seed;
  };
  for (let n = 0; n < 200; n += 1) {
    const left = Array.from({ length: next() % 9 }, () => alphabet[next() % alphabet.length]).join("");
    const right = Array.from({ length: next() % 9 }, () => alphabet[next() % alphabet.length]).join("");
    const max = next() % 3;
    const full = fullDistance(left, right);
    const capped = full <= max ? full : max + 1;
    assert.equal(editDistanceAtMost(left, right, max), capped, `${left} ${right} ${max}`);
  }
});

test("a 4-letter word forgives one edit, and an 8-letter word forgives two", () => {
  const waal = hit("the logo was read as WAAL", "wahl");
  assert.equal(waal.matchQuality, "fuzzy");
  assert.equal(waal.edits, 1);
  assert.equal(marked(waal), "WAAL");

  const blue = hit("a bluebird sat on the fence", "bluuebird");
  assert.equal(blue.matchQuality, "fuzzy");
  assert.equal(blue.edits, 1);
  assert.match(marked(blue), /bluebird/);

  const bounce = hit("use the debounce helper", "debouce");
  assert.equal(bounce.matchQuality, "fuzzy");
  assert.equal(bounce.edits, 1);
  assert.match(marked(bounce), /debounce/);

  const two = hit("a bluebird flew past", "blxxbird");
  assert.equal(two.edits, 2);
  assert.equal(hit("debounce helper", "debuce"), undefined);
  assert.equal(hit("the cat sat", "cot"), undefined);
});

test("an OCR confusion does not use up the one-edit budget", () => {
  const result = hit("brand waa1 on the box", "wahl");
  assert.equal(result.matchQuality, "fuzzy");
  assert.equal(result.edits, 1);
  assert.equal(hit("bi11 due", "bill").matchQuality, "exact");
  assert.equal(hit("bi11 due", "bill").edits, 0);
});

test("exact matches rank above close matches, and the original order holds inside a tier", () => {
  const results = searchScreenshots(
    [
      { name: "fuzzy-first.png", text: "see the waal logo" },
      { name: "exact-a.png", text: "wahl clipper on the shelf" },
      { name: "exact-b.png", text: "another wahl photo" },
      { name: "wahl-box.png", text: "no logo here" },
    ],
    "wahl",
  );
  assert.deepEqual(
    results.map((result) => result.item.text.slice(0, 12)),
    ["wahl clipper", "another wahl", "no logo here", "see the waal"],
  );
  assert.deepEqual(
    results.map((result) => result.matchQuality),
    ["exact", "exact", "exact", "fuzzy"],
  );
  assert.equal(results[2].matchedBy, "name");
  assert.equal(results[3].matchedBy, "text");
});

test("every query word must match, including a close one", () => {
  assert.ok(hit("bluebird song on the radio", "bluuebird song"));
  assert.equal(hit("bluebird on the radio", "bluuebird song"), undefined);
});

test("a close match can come from the file name", () => {
  const result = hit("no words here", "invoce", "scans/invoice.png");
  assert.equal(result.matchedBy, "name");
  assert.equal(result.matchQuality, "fuzzy");
  assert.match(marked(result), /invoice/);
});

test("fuzzy search stays quick across a couple thousand screenshots", () => {
  const items = [];
  for (let i = 0; i < 2000; i += 1) {
    items.push({
      name: `folder/shot-${i}.png`,
      text: `Notes about bluebird number ${i} and the debounce helper in the widget panel with a wahl logo nearby`,
    });
  }
  const warm = searchScreenshots(items, "bluebird");
  assert.equal(warm.length, 2000);
  assert.equal(warm[0].matchQuality, "exact");
  const start = performance.now();
  const typos = searchScreenshots(items, "bluuebird");
  const missing = searchScreenshots(items, "zzqqxxww");
  const elapsed = performance.now() - start;
  assert.equal(typos.length, 2000);
  assert.equal(typos[0].matchQuality, "fuzzy");
  assert.equal(missing.length, 0);
  assert.ok(elapsed < 500, `close-match search took ${elapsed.toFixed(0)} ms`);
});

test("preview text collapses whitespace and truncates", () => {
  assert.equal(previewText("  hello \n world  "), "hello world");
  const long = previewText("word ".repeat(40));
  assert.ok(long.endsWith("…"));
  assert.ok(long.length <= 90);
});

import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import test from "node:test";

const root = new URL("./", import.meta.url);

function read(name) {
  return readFileSync(new URL(name, root), "utf8");
}

function rules(css) {
  const clean = css.replace(/\/\*[\s\S]*?\*\//g, "");
  const found = [];
  const re = /([^{}]+)\{([^{}]+)\}/g;
  let match = re.exec(clean);
  while (match) {
    const props = {};
    for (const part of match[2].split(";")) {
      const splitAt = part.indexOf(":");
      if (splitAt === -1) continue;
      const name = part.slice(0, splitAt).trim();
      const value = part.slice(splitAt + 1).trim();
      if (name.startsWith("--")) props[name] = value;
    }
    found.push({ selector: match[1].trim(), props });
    match = re.exec(clean);
  }
  return found;
}

function lum(hex) {
  const value = hex.replace("#", "");
  const channels = [0, 2, 4].map((index) => {
    const channel = Number.parseInt(value.slice(index, index + 2), 16) / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
}

function contrast(a, b) {
  const lighter = Math.max(lum(a), lum(b));
  const darker = Math.min(lum(a), lum(b));
  return (lighter + 0.05) / (darker + 0.05);
}

const themeCss = read("theme.css");
const parsed = rules(themeCss);
const light = parsed.find((rule) => rule.selector === ":root");
const darkExplicit = parsed.find((rule) => rule.selector === ':root[data-theme="dark"]');
const darkSystem = parsed.find((rule) => rule.selector === ':root:not([data-theme="light"])');

const textPairs = [
  ["--color-ink", "--color-bg", 4.5],
  ["--color-ink", "--color-surface", 4.5],
  ["--color-muted", "--color-bg", 4.5],
  ["--color-muted", "--color-surface", 4.5],
  ["--color-on-accent", "--color-accent", 4.5],
  ["--color-on-accent", "--color-accent-hover", 4.5],
  ["--color-ink", "--color-accent-soft", 4.5],
  ["--color-badge-ink", "--color-badge-bg", 4.5],
  ["--color-accent", "--color-accent-soft", 4.5],
  ["--color-ink", "--color-badge-bg", 4.5],
  ["--color-danger", "--color-bg", 4.5],
  ["--color-danger", "--color-surface", 4.5],
  ["--color-accent", "--color-bg", 4.5],
  ["--color-accent", "--color-surface", 4.5],
  ["--color-focus", "--color-bg", 3],
  ["--color-focus", "--color-surface", 3],
];

function themeColors(base, override) {
  return { ...base.props, ...override.props };
}

test("light and dark text colors meet WCAG AA", () => {
  assert.ok(light);
  assert.ok(darkExplicit);
  assert.ok(darkSystem);
  for (const [name, theme] of [
    ["light", light.props],
    ["dark", themeColors(light, darkExplicit)],
    ["system dark", themeColors(light, darkSystem)],
  ]) {
    for (const [ink, surface, minimum] of textPairs) {
      const ratio = contrast(theme[ink], theme[surface]);
      assert.ok(
        ratio >= minimum,
        `${name} ${ink} on ${surface} is ${ratio.toFixed(2)}, below ${minimum}`,
      );
    }
  }
});

test("the two dark token blocks match", () => {
  assert.deepEqual(darkExplicit.props, darkSystem.props);
  for (const name of Object.keys(light.props)) {
    if (!name.startsWith("--color-") && !name.startsWith("--shadow-")) continue;
    assert.ok(darkExplicit.props[name], `dark theme is missing ${name}`);
  }
});

test("theme.css stays free of screenshot-search layout", () => {
  for (const selector of ["#query", ".hero", ".drop", ".grid", ".close-match", ".app-panel"]) {
    assert.equal(themeCss.includes(selector), false, selector);
  }
});

test("theme assets used by the extension are in the package", () => {
  for (const file of [
    "theme.css",
    "theme.js",
    "styles.css",
    "fonts/inter-latin.woff2",
    "fonts/OFL.txt",
    "logo.svg",
    "favicon.svg",
  ]) {
    assert.equal(existsSync(new URL(file, root)), true, file);
  }
});

test("pages do not request another origin for fonts or images", () => {
  const html = read("index.html");
  assert.match(html, /theme\.css/);
  assert.match(html, /theme\.js/);
  assert.match(html, /fonts\/inter-latin\.woff2/);
  const sources = ["index.html", "theme.css", "theme.js", "styles.css", "app.js", "ocr.js", "background.js"];
  for (const file of sources) {
    const text = read(file);
    assert.doesNotMatch(text, /fonts\.googleapis|fonts\.gstatic|cdn\.jsdelivr|unpkg\.com|cdnjs\.cloudflare/i, file);
  }
});

test("Inter is included under the SIL Open Font License", () => {
  const license = read("fonts/OFL.txt");
  assert.match(license, /SIL OPEN FONT LICENSE/);
  assert.match(license, /Inter Project Authors/);
  assert.match(themeCss, /font-display:\s*swap/);
  assert.match(themeCss, /font-family:\s*"Inter"/);
});

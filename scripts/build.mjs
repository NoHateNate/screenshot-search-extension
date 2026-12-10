// Build store-ready Firefox and Edge zips. No network, no extra packages.
// Output goes to dist/, which is gitignored.

import { execFile } from "node:child_process";
import { cp, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const source = path.join(root, "extension");
const dist = path.join(root, "dist");

const targets = [
  { id: "firefox", manifest: "manifest.firefox.json", zip: "screenshot-search-firefox.zip" },
  { id: "edge", manifest: "manifest.edge.json", zip: "screenshot-search-edge.zip" },
];

const banned = /cdn\.jsdelivr|unpkg\.com|cdnjs\.cloudflare|fonts\.googleapis|fonts\.gstatic|tessdata\.projectnaptha|google-analytics|googletagmanager/i;

function shouldCopy(src) {
  const base = path.basename(src);
  if (base.endsWith(".test.js")) return false;
  if (base === "manifest.firefox.json" || base === "manifest.edge.json") return false;
  return true;
}

async function walk(dir, files = []) {
  const entries = await readdir(dir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) await walk(full, files);
    else files.push(full);
  }
  return files;
}

async function assertOffline(dir) {
  const files = await walk(dir);
  const textExt = new Set([".js", ".html", ".css", ".json", ".svg"]);
  for (const file of files) {
    if (!textExt.has(path.extname(file))) continue;
    const text = await readFile(file, "utf8");
    if (banned.test(text)) {
      throw new Error(`Remote address found in ${path.relative(dir, file)}`);
    }
  }
}

async function buildOne(pkg, target) {
  const dest = path.join(dist, target.id);
  await rm(dest, { recursive: true, force: true });
  await mkdir(dest, { recursive: true });
  await cp(source, dest, { recursive: true, filter: shouldCopy });
  const manifest = JSON.parse(await readFile(path.join(source, target.manifest), "utf8"));
  manifest.version = pkg.version;
  await writeFile(path.join(dest, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
  await assertOffline(dest);
  const zipPath = path.join(dist, target.zip);
  await rm(zipPath, { force: true });
  await execFileAsync("zip", ["-r", "-X", "-q", zipPath, "."], { cwd: dest });
  const info = await stat(zipPath);
  return { zipPath, bytes: info.size };
}

const pkg = JSON.parse(await readFile(path.join(root, "package.json"), "utf8"));
await mkdir(dist, { recursive: true });

const built = [];
for (const target of targets) {
  const result = await buildOne(pkg, target);
  built.push({ ...target, ...result });
}

for (const item of built) {
  const mebibytes = (item.bytes / (1024 * 1024)).toFixed(2);
  console.log(`${item.zip}  ${item.bytes} bytes  (${mebibytes} MiB)`);
}

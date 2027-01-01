// Load the unpacked Edge build in Chrome, index a sample image, and search.
// Google Chrome ignores --load-extension, so the extension is loaded with
// the DevTools Extensions.loadUnpacked command. Every network request is
// recorded, and a remote fetch fails the run.

import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const extensionDir = path.join(root, "dist", "edge");
const sample = path.join(root, "samples", "invoice.png");
const storeDir = path.join(root, "docs", "store");
const artifactDir = "/opt/cursor/artifacts";
const port = 9222;

const allowed = (url) =>
  url.startsWith("chrome-extension://") ||
  url.startsWith("blob:") ||
  url.startsWith("data:") ||
  url.startsWith("chrome://") ||
  url.startsWith("devtools://");

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(url) {
  const deadline = Date.now() + 20000;
  let last = "";
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return response;
      last = `status ${response.status}`;
    } catch (error) {
      last = error.message;
    }
    await sleep(200);
  }
  throw new Error(`Chrome debugging port did not open (${last})`);
}

class Cdp {
  constructor(wsUrl) {
    this.ws = new WebSocket(wsUrl);
    this.next = 1;
    this.pending = new Map();
    this.listeners = [];
    this.opened = new Promise((resolve, reject) => {
      this.ws.addEventListener("open", resolve);
      this.ws.addEventListener("error", () => reject(new Error("DevTools socket failed")));
    });
    this.ws.addEventListener("message", (event) => {
      const message = JSON.parse(event.data);
      if (message.id && this.pending.has(message.id)) {
        const { resolve, reject } = this.pending.get(message.id);
        this.pending.delete(message.id);
        if (message.error) reject(new Error(`${message.error.message || "cdp error"}`));
        else resolve(message.result);
        return;
      }
      for (const listener of this.listeners) listener(message);
    });
  }

  async send(method, params = {}) {
    await this.opened;
    const id = this.next;
    this.next += 1;
    const result = new Promise((resolve, reject) => {
      this.pending.set(id, { resolve, reject });
    });
    this.ws.send(JSON.stringify({ id, method, params }));
    return result;
  }

  on(listener) {
    this.listeners.push(listener);
  }

  close() {
    this.ws.close();
  }
}

async function evaluate(cdp, expression) {
  const result = await cdp.send("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
  });
  if (result.exceptionDetails) {
    const details = result.exceptionDetails.exception?.description || result.exceptionDetails.text;
    throw new Error(details || "Page evaluation failed");
  }
  return result.result.value;
}

async function shot(cdp, name) {
  const { data } = await cdp.send("Page.captureScreenshot", { format: "png" });
  const bytes = Buffer.from(data, "base64");
  await writeFile(path.join(storeDir, name), bytes);
  try {
    await writeFile(path.join(artifactDir, name), bytes);
  } catch {
    // The artifact directory is optional outside this environment.
  }
}

const chrome = spawn(
  "/usr/bin/google-chrome-stable",
  [
    `--user-data-dir=/tmp/screenshot-search-chrome-${Date.now()}`,
    "--no-first-run",
    "--no-default-browser-check",
    "--disable-sync",
    "--disable-background-networking",
    "--disable-component-update",
    "--disable-default-apps",
    "--no-sandbox",
    "--disable-dev-shm-usage",
    "--use-gl=angle",
    "--use-angle=swiftshader-webgl",
    "--force-device-scale-factor=1",
    "--window-size=1280,1100",
    `--remote-debugging-port=${port}`,
    "about:blank",
  ],
  { stdio: "ignore" },
);

const requests = [];
const logs = [];

try {
  await mkdir(storeDir, { recursive: true });
  const version = await (await waitFor(`http://127.0.0.1:${port}/json/version`)).json();
  const browser = new Cdp(version.webSocketDebuggerUrl);
  const loaded = await browser.send("Extensions.loadUnpacked", { path: extensionDir });
  const extensionId = loaded.id;
  if (!extensionId) throw new Error(`Extension did not load: ${JSON.stringify(loaded)}`);
  browser.close();

  let targets = [];
  let worker = null;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    targets = await (await waitFor(`http://127.0.0.1:${port}/json/list`)).json();
    worker = targets.find((target) => String(target.url || "").includes(`chrome-extension://${extensionId}/`));
    if (worker) break;
    await sleep(200);
  }
  if (!worker) {
    const urls = targets.map((target) => `${target.type} ${target.url}`).join("\n");
    throw new Error(`Extension background did not start for ${extensionId}\n${urls}`);
  }
  const pageTarget = targets.find((target) => target.type === "page");
  if (!pageTarget) throw new Error("No browser page to drive");

  const cdp = new Cdp(pageTarget.webSocketDebuggerUrl);
  cdp.on((message) => {
    if (message.method === "Network.requestWillBeSent") requests.push(message.params.request.url);
    if (message.method === "Runtime.consoleAPICalled") {
      logs.push(
        (message.params.args || []).map((arg) => arg.value || arg.description || "").join(" "),
      );
    }
    if (message.method === "Runtime.exceptionThrown") {
      logs.push(message.params.exceptionDetails?.exception?.description || "exception");
    }
  });
  await cdp.send("Network.enable");
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");

  const loadedPage = new Promise((resolve) => {
    const timer = setTimeout(resolve, 8000);
    cdp.on((message) => {
      if (message.method === "Page.loadEventFired") {
        clearTimeout(timer);
        resolve();
      }
    });
  });
  await cdp.send("Page.navigate", { url: `chrome-extension://${extensionId}/index.html` });
  await loadedPage;
  await sleep(400);

  const title = await evaluate(cdp, "document.title");
  if (!String(title).includes("Screenshot Search")) {
    const body = await evaluate(cdp, "document.body ? document.body.innerText.slice(0, 600) : ''");
    throw new Error(`Unexpected title: ${title}\n${body}\nlogs: ${logs.join("\n")}`);
  }
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: 1280,
    height: 1100,
    deviceScaleFactor: 1,
    mobile: false,
  });
  await cdp.send("Emulation.setEmulatedMedia", {
    features: [{ name: "prefers-color-scheme", value: "dark" }],
  });
  await sleep(200);
  await shot(cdp, "01-empty.png");

  const doc = await cdp.send("DOM.getDocument", { depth: -1, pierce: true });
  const found = await cdp.send("DOM.querySelector", {
    nodeId: doc.root.nodeId,
    selector: "#file-input",
  });
  if (!found.nodeId) throw new Error("File input was not found");
  await cdp.send("DOM.setFileInputFiles", { nodeId: found.nodeId, files: [sample] });

  const deadline = Date.now() + 90000;
  let status = {};
  while (Date.now() < deadline) {
    status = await evaluate(
      cdp,
      `({
        count: document.querySelector("#index-count")?.textContent || "",
        notice: document.querySelector("#notice")?.textContent || "",
        progress: document.querySelector("#progress-section")?.hidden === false,
        label: document.querySelector("#progress-label")?.textContent || ""
      })`,
    );
    if (/1 screenshot indexed/i.test(status.count) && !status.progress) break;
    if (status.notice && !status.progress && !/indexed/i.test(status.count)) break;
    await sleep(500);
  }
  if (!/1 screenshot indexed/i.test(status.count)) {
    throw new Error(`OCR did not finish: ${JSON.stringify(status)}\nlogs: ${logs.join("\n")}`);
  }

  const snippet = await evaluate(cdp, `document.querySelector(".snippet")?.textContent || ""`);
  const word = (snippet.match(/[A-Za-z]{4,}/) || [])[0];
  if (!word) throw new Error(`No searchable word in OCR text: ${JSON.stringify(snippet)}`);
  await evaluate(cdp, `document.querySelector("#query").value = ${JSON.stringify(word.toLowerCase())}`);
  await evaluate(
    cdp,
    `document.querySelector("#query").dispatchEvent(new Event("input", { bubbles: true }))`,
  );
  await sleep(250);
  const resultCount = await evaluate(cdp, `document.querySelector("#result-count")?.textContent || ""`);
  if (!/1 match/i.test(resultCount)) {
    throw new Error(`Search for ${word} failed: ${resultCount}. Snippet: ${snippet}`);
  }
  await evaluate(cdp, `document.querySelector("#results").scrollIntoView({ block: "center" })`);
  await sleep(250);
  await shot(cdp, "02-search.png");
  await evaluate(cdp, `document.querySelector("button.card")?.click()`);
  await sleep(400);
  const viewerOpen = await evaluate(cdp, `document.querySelector("#viewer")?.open === true`);
  const viewerSrc = await evaluate(cdp, `Boolean(document.querySelector("#viewer-img")?.getAttribute("src"))`);
  if (!viewerOpen || !viewerSrc) throw new Error("Viewer did not show the image");
  await shot(cdp, "03-viewer.png");

  const remote = requests.filter((url) => !allowed(url));
  if (remote.length) throw new Error(`Remote requests:\n${remote.join("\n")}`);
  cdp.close();
  console.log(JSON.stringify({ extensionId, word, snippet, resultCount, requests: requests.length }, null, 2));
} finally {
  chrome.kill("SIGTERM");
}

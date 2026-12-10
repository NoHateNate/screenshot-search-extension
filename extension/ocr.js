// OCR through tesseract.js. Recognition runs in that library's Web Worker.
// langs is a code or a "+"-joined list, for example "eng" or "eng+spa".
// The worker loads only those language files, from vendor/tessdata/.
// A second worker is used on machines with at least four cores so a long index
// does not sit on a single core. Image bytes are scaled down before recognition.
// Extra passes run only when the first read is thin or the picture has light
// text on a saturated region. A normal screenshot stays on the single pass.

import Tesseract from "./vendor/tesseract/tesseract.esm.min.js";
import { languageString } from "./languages.js";
import {
  LARGE_OCR_EDGE,
  extraReadIsUseful,
  mergeReads,
  needsLargerPass,
  needsRotationPass,
  preferRead,
  preferUpscale,
  prepareLightInk,
  readQuality,
  rotateQuarter,
} from "./preprocess.js";

export const OCR_MAX_EDGE = 1280;
export const OCR_LARGE_EDGE = LARGE_OCR_EDGE;

// corePath ends in .js, so tesseract.js loads this file directly instead of
// choosing among several builds (and instead of its CDN default). Firefox and
// Edge both run the relaxed-SIMD LSTM core. Language files stay in this package.
const WORKER_OPTIONS = {
  workerPath: new URL("./vendor/tesseract/worker.min.js", import.meta.url).href,
  corePath: new URL(
    "./vendor/tesseract/core/tesseract-core-relaxedsimd-lstm.wasm.js",
    import.meta.url,
  ).href,
  langPath: new URL("./vendor/tessdata/", import.meta.url).href,
  workerBlobURL: false,
  gzip: true,
};

export function defaultPoolSize() {
  const cores = typeof navigator === "undefined" ? 1 : navigator.hardwareConcurrency || 1;
  return cores >= 4 ? 2 : 1;
}

function makeCanvas(width, height) {
  if (typeof OffscreenCanvas === "function") return new OffscreenCanvas(width, height);
  return Object.assign(document.createElement("canvas"), { width, height });
}

export function drawScaled(bitmap, maxEdge) {
  const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height, 1));
  const width = Math.max(1, Math.round(bitmap.width * scale));
  const height = Math.max(1, Math.round(bitmap.height * scale));
  const canvas = makeCanvas(width, height);
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  ctx.fillStyle = "#ffffff";
  ctx.fillRect(0, 0, width, height);
  ctx.drawImage(bitmap, 0, 0, width, height);
  return canvas;
}

export async function imageForOcr(source, maxEdge = OCR_MAX_EDGE) {
  const bitmap = await createImageBitmap(source);
  try {
    return drawScaled(bitmap, maxEdge);
  } finally {
    if (typeof bitmap.close === "function") bitmap.close();
  }
}

function readPixels(canvas) {
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  return ctx.getImageData(0, 0, canvas.width, canvas.height);
}

function canvasFromPixels(image) {
  const canvas = makeCanvas(image.width, image.height);
  canvas.getContext("2d").putImageData(new ImageData(image.data, image.width, image.height), 0, 0);
  return canvas;
}

async function readCanvas(worker, canvas, psm) {
  const options = psm ? { tessedit_pageseg_mode: String(psm) } : {};
  const result = await worker.recognize(canvas, options, { text: true });
  const text = String(result?.data?.text || "").trim();
  const confidence = Number(result?.data?.confidence);
  const safeConfidence = Number.isFinite(confidence) ? confidence : 0;
  return { text, confidence: safeConfidence, quality: readQuality(text, safeConfidence) };
}

export function createOcrEngine(langs = "eng") {
  const language = languageString(langs);
  let worker = null;
  let generation = 0;

  async function engine() {
    if (worker) return worker;
    const token = generation;
    const created = await Tesseract.createWorker(language, 1, WORKER_OPTIONS);
    if (token !== generation) {
      await created.terminate().catch(() => {});
      throw new Error("cancelled");
    }
    await created.setParameters({
      tessedit_pageseg_mode: Tesseract.PSM.SPARSE_TEXT,
      user_defined_dpi: "300",
    });
    if (token !== generation) {
      await created.terminate().catch(() => {});
      throw new Error("cancelled");
    }
    worker = created;
    return created;
  }

  return {
    ready() {
      return engine().then(() => {});
    },
    async recognizeDetailed(source) {
      const token = generation;
      const bitmap = await createImageBitmap(source);
      const detail = { passes: 0, rotated: false, color: false, enlarged: false };
      try {
        if (token !== generation) throw new Error("cancelled");
        const longEdge = Math.max(bitmap.width, bitmap.height);
        const canvas = drawScaled(bitmap, OCR_MAX_EDGE);
        const current = await engine();
        if (token !== generation) throw new Error("cancelled");
        let read = await readCanvas(current, canvas);
        detail.passes += 1;
        const basePixels = readPixels(canvas);
        let pixels = basePixels;
        let turns = 0;

        if (needsRotationPass(read.quality)) {
          for (const quarter of [3, 1]) {
            if (token !== generation) throw new Error("cancelled");
            const turned = rotateQuarter(basePixels.data, basePixels.width, basePixels.height, quarter);
            const alt = await readCanvas(current, canvasFromPixels(turned));
            detail.passes += 1;
            if (preferRead(alt.quality, read.quality)) {
              read = alt;
              turns = quarter;
              pixels = turned;
              detail.rotated = true;
            }
            if (read.quality.words >= 6 && read.quality.confidence >= 75) break;
          }
        }

        if (token !== generation) throw new Error("cancelled");
        const light = prepareLightInk(pixels.data, pixels.width, pixels.height);
        if (light.triggered && light.crop) {
          const crop = canvasFromPixels(light.crop);
          let extra = await readCanvas(current, crop, Tesseract.PSM.SPARSE_TEXT);
          detail.passes += 1;
          detail.color = true;
          if (!extraReadIsUseful(extra.text, extra.confidence) && extra.confidence < 70) {
            if (token !== generation) throw new Error("cancelled");
            const block = await readCanvas(current, crop, Tesseract.PSM.SINGLE_BLOCK);
            detail.passes += 1;
            if (block.confidence > extra.confidence) extra = block;
          }
          if (extraReadIsUseful(extra.text, extra.confidence)) {
            const text = mergeReads(read.text, extra.text);
            const confidence = Math.max(read.confidence, extra.confidence);
            read = { text, confidence, quality: readQuality(text, confidence) };
          }
        }

        if (needsLargerPass(read.quality, longEdge)) {
          if (token !== generation) throw new Error("cancelled");
          let bigger = drawScaled(bitmap, OCR_LARGE_EDGE);
          if (turns) {
            const bigPixels = readPixels(bigger);
            const turned = rotateQuarter(bigPixels.data, bigPixels.width, bigPixels.height, turns);
            bigger = canvasFromPixels(turned);
          }
          const alt = await readCanvas(current, bigger);
          detail.passes += 1;
          detail.enlarged = true;
          if (preferUpscale(alt.quality, read.quality)) read = alt;
        }

        return { text: read.text.trim(), ...detail };
      } finally {
        if (typeof bitmap.close === "function") bitmap.close();
      }
    },
    async recognize(source) {
      const detailed = await this.recognizeDetailed(source);
      return detailed.text;
    },
    async terminate() {
      generation += 1;
      const current = worker;
      worker = null;
      if (!current) return;
      try {
        await current.terminate();
      } catch {
        // The worker is already gone.
      }
    },
  };
}

export function createOcrPool(size = defaultPoolSize(), langs = "eng") {
  const language = languageString(langs);
  const engines = Array.from({ length: Math.max(1, size) }, () => createOcrEngine(language));
  const tails = engines.map(() => Promise.resolve());
  let next = 0;

  return {
    size: engines.length,
    ready() {
      return Promise.all(engines.map((engine) => engine.ready()));
    },
    recognize(source) {
      const index = next;
      next = (next + 1) % engines.length;
      const run = tails[index].then(() => engines[index].recognize(source));
      tails[index] = run.then(
        () => {},
        () => {},
      );
      return run;
    },
    terminate() {
      return Promise.all(engines.map((engine) => engine.terminate()));
    },
  };
}

export async function makeThumbnail(source, maxEdge = 360) {
  const bitmap = await createImageBitmap(source);
  try {
    const scale = Math.min(1, maxEdge / Math.max(bitmap.width, bitmap.height, 1));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(bitmap.width * scale));
    canvas.height = Math.max(1, Math.round(bitmap.height * scale));
    canvas.getContext("2d").drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    const blob = await new Promise((resolve, reject) => {
      canvas.toBlob((result) => {
        if (result) resolve(result);
        else reject(new Error("Could not make a thumbnail."));
      }, "image/jpeg", 0.72);
    });
    return { blob, width: bitmap.width, height: bitmap.height };
  } finally {
    if (typeof bitmap.close === "function") bitmap.close();
  }
}

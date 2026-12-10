// Pixel helpers for a second OCR pass. They run on the already-scaled image.
// Light text on a saturated button or chat bubble is turned into black ink on
// white, and only when that kind of region is actually present. Rotation is a
// plain pixel rotate so it can be checked without a browser.

export const LIGHT_INK_THRESHOLD = 160;
export const COLOR_CHROMA_MIN = 36;
export const COLOR_WINDOW = 4;
export const COLOR_FRACTION = 0.5;
export const INK_GROW = 5;
export const MIN_INK_PIXELS = 48;
// Specks and the holes inside a blue link are smaller than this.
export const MIN_COMPONENT_PIXELS = 24;
// A real button or bubble letter is larger. One of those has to be present
// before the extra OCR pass runs, so a blue link does not pay for a second read.
export const MIN_TRIGGER_COMPONENT = 100;
export const MIN_COLOR_PIXELS = 120;
export const MAX_INK_RATIO = 0.2;
export const CROP_PAD = 16;

export const LARGE_SOURCE_EDGE = 2000;
export const LARGE_OCR_EDGE = 1600;

const LIGHT_INK_DEFAULTS = {
  threshold: LIGHT_INK_THRESHOLD,
  chromaMin: COLOR_CHROMA_MIN,
  window: COLOR_WINDOW,
  fraction: COLOR_FRACTION,
  grow: INK_GROW,
  minInkPixels: MIN_INK_PIXELS,
  minComponent: MIN_COMPONENT_PIXELS,
  minTrigger: MIN_TRIGGER_COMPONENT,
  minColorPixels: MIN_COLOR_PIXELS,
  maxInkRatio: MAX_INK_RATIO,
  pad: CROP_PAD,
};

function lumaOf(r, g, b) {
  return (77 * r + 150 * g + 29 * b) >> 8;
}

function dilateBinary(src, width, height, radius) {
  if (radius <= 0) return src;
  const mid = new Uint8Array(width * height);
  const rowPrefix = new Uint32Array(width + 1);
  for (let y = 0; y < height; y += 1) {
    const row = y * width;
    rowPrefix[0] = 0;
    for (let x = 0; x < width; x += 1) rowPrefix[x + 1] = rowPrefix[x] + src[row + x];
    for (let x = 0; x < width; x += 1) {
      const lo = x - radius > 0 ? x - radius : 0;
      const hi = x + radius + 1 < width ? x + radius + 1 : width;
      mid[row + x] = rowPrefix[hi] - rowPrefix[lo] > 0 ? 1 : 0;
    }
  }
  const out = new Uint8Array(width * height);
  const colPrefix = new Uint32Array(height + 1);
  const stride = width;
  for (let x = 0; x < width; x += 1) {
    colPrefix[0] = 0;
    for (let y = 0; y < height; y += 1) colPrefix[y + 1] = colPrefix[y] + mid[y * stride + x];
    for (let y = 0; y < height; y += 1) {
      const lo = y - radius > 0 ? y - radius : 0;
      const hi = y + radius + 1 < height ? y + radius + 1 : height;
      out[y * stride + x] = colPrefix[hi] - colPrefix[lo] > 0 ? 1 : 0;
    }
  }
  return out;
}

function integralImage(mask, width, height) {
  const stride = width + 1;
  const table = new Uint32Array(stride * (height + 1));
  for (let y = 0; y < height; y += 1) {
    let rowSum = 0;
    const src = y * width;
    const below = y * stride;
    const dest = (y + 1) * stride;
    for (let x = 0; x < width; x += 1) {
      rowSum += mask[src + x];
      table[dest + x + 1] = table[below + x + 1] + rowSum;
    }
  }
  return table;
}

function areaSum(table, width, x0, y0, x1, y1) {
  const stride = width + 1;
  return (
    table[y1 * stride + x1]
    - table[y0 * stride + x1]
    - table[y1 * stride + x0]
    + table[y0 * stride + x0]
  );
}

function emptyLightInk(width, height, colorPixels, extra = {}) {
  return {
    triggered: false,
    inkPixels: 0,
    colorPixels,
    largestComponent: 0,
    width,
    height,
    image: null,
    crop: null,
    ...extra,
  };
}

// Blue-link counters are tiny holes. Button and bubble letters are much bigger.
// Dropping the small blobs keeps a blue link from asking for a second pass.
function keepLargeComponents(ink, width, height, minComponent) {
  const seen = new Uint8Array(ink.length);
  const stack = [];
  let kept = 0;
  let largest = 0;
  for (let i = 0; i < ink.length; i += 1) {
    if (!ink[i] || seen[i]) continue;
    const component = [];
    stack.push(i);
    seen[i] = 1;
    while (stack.length > 0) {
      const cur = stack.pop();
      component.push(cur);
      const x = cur % width;
      const y = (cur / width) | 0;
      if (x > 0 && ink[cur - 1] && !seen[cur - 1]) {
        seen[cur - 1] = 1;
        stack.push(cur - 1);
      }
      if (x + 1 < width && ink[cur + 1] && !seen[cur + 1]) {
        seen[cur + 1] = 1;
        stack.push(cur + 1);
      }
      if (y > 0 && ink[cur - width] && !seen[cur - width]) {
        seen[cur - width] = 1;
        stack.push(cur - width);
      }
      if (y + 1 < height && ink[cur + width] && !seen[cur + width]) {
        seen[cur + width] = 1;
        stack.push(cur + width);
      }
    }
    if (component.length > largest) largest = component.length;
    if (component.length < minComponent) {
      for (const index of component) ink[index] = 0;
    } else {
      kept += component.length;
    }
  }
  return { kept, largest };
}

// Build a black-on-white copy of light glyphs that sit inside a saturated
// region (white label on a blue button, white text in a blue bubble).
// A page that is only black text on white, or a blue link on white, does not
// trigger, so the caller can skip the extra OCR pass.
export function prepareLightInk(rgba, width, height, options = {}) {
  const settings = { ...LIGHT_INK_DEFAULTS, ...options };
  if (!rgba || width < 1 || height < 1 || rgba.length < width * height * 4) {
    return emptyLightInk(width || 0, height || 0, 0);
  }

  const count = width * height;
  const luma = new Uint8Array(count);
  const color = new Uint8Array(count);
  let colorPixels = 0;
  const chromaMin = settings.chromaMin;
  for (let i = 0, p = 0; i < count; i += 1, p += 4) {
    let r = rgba[p];
    let g = rgba[p + 1];
    let b = rgba[p + 2];
    const a = rgba[p + 3];
    if (a < 255) {
      const t = a / 255;
      const keep = 1 - t;
      r = r * t + 255 * keep;
      g = g * t + 255 * keep;
      b = b * t + 255 * keep;
    }
    const y = lumaOf(r, g, b);
    luma[i] = y;
    const max = r > g ? (r > b ? r : b) : g > b ? g : b;
    const min = r < g ? (r < b ? r : b) : g < b ? g : b;
    if (max - min >= chromaMin && y > 30 && y < 235) {
      color[i] = 1;
      colorPixels += 1;
    }
  }
  if (colorPixels < settings.minColorPixels) return emptyLightInk(width, height, colorPixels);

  const windowRadius = settings.window;
  const near = dilateBinary(color, width, height, windowRadius);
  const seeds = new Uint8Array(count);
  const table = integralImage(color, width, height);
  const fraction = settings.fraction;
  const threshold = settings.threshold;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      if (!near[i] || luma[i] < threshold) continue;
      const x0 = x - windowRadius > 0 ? x - windowRadius : 0;
      const y0 = y - windowRadius > 0 ? y - windowRadius : 0;
      const x1 = x + windowRadius + 1 < width ? x + windowRadius + 1 : width;
      const y1 = y + windowRadius + 1 < height ? y + windowRadius + 1 : height;
      const area = (x1 - x0) * (y1 - y0);
      if (area > 0 && areaSum(table, width, x0, y0, x1, y1) / area >= fraction) seeds[i] = 1;
    }
  }

  // Grow only through light pixels, so a seed inside a letter cannot jump the
  // colored padding and paint the white page around a blue link.
  const ink = new Uint8Array(count);
  const distance = new Int16Array(count);
  distance.fill(-1);
  const queue = [];
  for (let i = 0; i < count; i += 1) {
    if (!seeds[i]) continue;
    ink[i] = 1;
    distance[i] = 0;
    queue.push(i);
  }
  const grow = settings.grow;
  let head = 0;
  while (head < queue.length) {
    const cur = queue[head];
    head += 1;
    const soFar = distance[cur];
    if (soFar >= grow) continue;
    const x = cur % width;
    const y = (cur / width) | 0;
    const next = soFar + 1;
    const step = (nx, ny) => {
      if (nx < 0 || ny < 0 || nx >= width || ny >= height) return;
      const index = ny * width + nx;
      if (distance[index] !== -1 || luma[index] < threshold) return;
      distance[index] = next;
      ink[index] = 1;
      queue.push(index);
    };
    step(x - 1, y);
    step(x + 1, y);
    step(x, y - 1);
    step(x, y + 1);
  }
  const components = keepLargeComponents(ink, width, height, settings.minComponent);
  const inkPixels = components.kept;
  const ratio = inkPixels / count;
  if (
    inkPixels < settings.minInkPixels
    || ratio > settings.maxInkRatio
    || components.largest < settings.minTrigger
  ) {
    return emptyLightInk(width, height, colorPixels, {
      inkPixels,
      largestComponent: components.largest,
    });
  }

  const image = new Uint8ClampedArray(rgba.length);
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const i = y * width + x;
      const p = i * 4;
      const on = ink[i] === 1;
      const v = on ? 0 : 255;
      image[p] = v;
      image[p + 1] = v;
      image[p + 2] = v;
      image[p + 3] = 255;
      if (!on) continue;
      if (x < minX) minX = x;
      if (y < minY) minY = y;
      if (x > maxX) maxX = x;
      if (y > maxY) maxY = y;
    }
  }

  const pad = settings.pad;
  const x0 = Math.max(0, minX - pad);
  const y0 = Math.max(0, minY - pad);
  const x1 = Math.min(width, maxX + 1 + pad);
  const y1 = Math.min(height, maxY + 1 + pad);
  const cropWidth = Math.max(1, x1 - x0);
  const cropHeight = Math.max(1, y1 - y0);
  const cropData = new Uint8ClampedArray(cropWidth * cropHeight * 4);
  for (let y = 0; y < cropHeight; y += 1) {
    const src = ((y0 + y) * width + x0) * 4;
    cropData.set(image.subarray(src, src + cropWidth * 4), y * cropWidth * 4);
  }

  return {
    triggered: true,
    inkPixels,
    colorPixels,
    largestComponent: components.largest,
    width,
    height,
    image,
    crop: { data: cropData, width: cropWidth, height: cropHeight, x: x0, y: y0 },
  };
}

// Quarter turns clockwise. 1 is 90 degrees, 3 is 270, negative values wrap.
export function rotateQuarter(rgba, width, height, quarterTurns) {
  const turns = ((quarterTurns % 4) + 4) % 4;
  if (!rgba || width < 1 || height < 1 || rgba.length < width * height * 4) {
    return { data: rgba, width: width || 0, height: height || 0 };
  }
  if (turns === 0) return { data: rgba, width, height };
  const outWidth = turns === 2 ? width : height;
  const outHeight = turns === 2 ? height : width;
  const out = new Uint8ClampedArray(outWidth * outHeight * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let nx = x;
      let ny = y;
      if (turns === 1) {
        nx = height - 1 - y;
        ny = x;
      } else if (turns === 2) {
        nx = width - 1 - x;
        ny = height - 1 - y;
      } else {
        nx = y;
        ny = width - 1 - x;
      }
      const src = (y * width + x) * 4;
      const dest = (ny * outWidth + nx) * 4;
      out[dest] = rgba[src];
      out[dest + 1] = rgba[src + 1];
      out[dest + 2] = rgba[src + 2];
      out[dest + 3] = rgba[src + 3];
    }
  }
  return { data: out, width: outWidth, height: outHeight };
}

export function alphaWords(text) {
  const source = typeof text === "string" ? text : "";
  const matches = source.toLowerCase().match(/[a-z0-9]+/g);
  if (!matches) return [];
  return matches.filter((word) => word.length >= 2 && /[a-z]/.test(word));
}

// Append lines from a later OCR pass when they add words the first pass missed.
export function mergeReads(base, extra) {
  const primary = typeof base === "string" ? base.trim() : "";
  const added = typeof extra === "string" ? extra : "";
  const have = new Set(alphaWords(primary));
  const lines = [];
  for (const line of added.split(/\n+/)) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const words = alphaWords(trimmed);
    const fresh = words.filter((word) => !have.has(word));
    if (fresh.length === 0) continue;
    lines.push(trimmed);
    for (const word of words) have.add(word);
  }
  if (lines.length === 0) return primary;
  if (!primary) return lines.join("\n");
  return `${primary}\n${lines.join("\n")}`;
}

export function newWordCount(base, extra) {
  const have = new Set(alphaWords(base));
  let count = 0;
  for (const word of alphaWords(extra)) {
    if (!have.has(word)) count += 1;
  }
  return count;
}

export function readQuality(text, confidence) {
  const source = typeof text === "string" ? text : "";
  const words = source.match(/[A-Za-z]{3,}/g);
  const letters = source.match(/[A-Za-z]/g);
  const wordCount = words ? words.length : 0;
  const letterCount = letters ? letters.length : 0;
  const conf = Number.isFinite(confidence) ? confidence : 0;
  return {
    words: wordCount,
    letters: letterCount,
    confidence: conf,
    score: wordCount * 1000 + letterCount * 10 + conf,
  };
}

// A sideways photo with no EXIF tag comes back sparse or unsure. A normal
// screenshot with a full sentence does not, so it skips the rotation passes.
export function needsRotationPass(quality) {
  if (!quality) return false;
  // A short logo that was read confidently is not a sideways photo.
  if (quality.confidence >= 75 && quality.words >= 2) return false;
  if (quality.words >= 8 && quality.confidence >= 55) return false;
  if (quality.words < 4) return true;
  if (quality.confidence < 40) return true;
  return false;
}

// Big camera photos are scaled to 1280 first. One larger pass runs only when
// that read is still thin and the source actually has the extra pixels.
export function needsLargerPass(quality, longEdge) {
  if (!quality || !Number.isFinite(longEdge) || longEdge < LARGE_SOURCE_EDGE) return false;
  if (quality.confidence >= 80 && quality.words >= 2) return false;
  if (quality.words >= 8 && quality.confidence >= 60) return false;
  return quality.words < 6 || quality.confidence < 70;
}

// A crop from the color pass is worth merging when it looks like real words.
// Scraps from a blue link, or a broken second copy of text the first pass
// already read, stay out of the index.
export function extraReadIsUseful(text, confidence) {
  if (!Number.isFinite(confidence) || confidence < 70) return false;
  const words = alphaWords(text);
  if (words.length === 0 || words.length > 30) return false;
  const long = words.filter((word) => word.length >= 4).length;
  if (long === 0) return confidence >= 90 && words.length <= 3;
  return long * 2 >= words.length;
}

export function preferRead(next, current) {
  if (!next || next.words < 2) return false;
  if (!current) return true;
  if (next.words >= current.words + 2 && next.score > current.score) return true;
  if (current.words < 3 && next.words >= 4 && next.confidence >= 30 && next.score > current.score) {
    return true;
  }
  return false;
}

// The 1600px pass replaces a thin 1280px read of a large photo. It can win by
// a single extra real word when the confidence also goes up, which the
// rotation check (preferRead) deliberately does not.
export function preferUpscale(next, current) {
  if (!next || next.words < 2) return false;
  if (!current) return true;
  if (
    next.score > current.score
    && next.confidence >= current.confidence
    && next.words >= current.words
  ) {
    return true;
  }
  return preferRead(next, current);
}

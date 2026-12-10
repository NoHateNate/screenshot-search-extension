import assert from "node:assert/strict";
import test from "node:test";
import {
  extraReadIsUseful,
  mergeReads,
  needsLargerPass,
  needsRotationPass,
  newWordCount,
  preferRead,
  preferUpscale,
  prepareLightInk,
  readQuality,
  rotateQuarter,
} from "./preprocess.js";

function paint(width, height, pixel) {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const [r, g, b, a] = pixel(x, y);
      const i = (y * width + x) * 4;
      data[i] = r;
      data[i + 1] = g;
      data[i + 2] = b;
      data[i + 3] = a ?? 255;
    }
  }
  return data;
}

function rgbAt(data, width, x, y) {
  const i = (y * width + x) * 4;
  return [data[i], data[i + 1], data[i + 2]];
}

test("light text inside a saturated button becomes black ink and the page stays white", () => {
  const width = 48;
  const height = 36;
  const data = paint(width, height, (x, y) => {
    const inButton = x >= 8 && x <= 36 && y >= 8 && y <= 26;
    const inGlyph = x >= 16 && x <= 30 && y >= 15 && y <= 18;
    if (inGlyph) return [255, 255, 255];
    if (inButton) return [10, 132, 255];
    return [250, 250, 250];
  });
  const result = prepareLightInk(data, width, height, {
    minInkPixels: 8,
    minColorPixels: 20,
    minComponent: 20,
    minTrigger: 20,
  });
  assert.equal(result.triggered, true);
  assert.deepEqual(rgbAt(result.image, width, 22, 16), [0, 0, 0]);
  assert.deepEqual(rgbAt(result.image, width, 12, 12), [255, 255, 255]);
  assert.deepEqual(rgbAt(result.image, width, 1, 1), [255, 255, 255]);
  assert.ok(result.crop.width < width);
  assert.ok(result.crop.height < height);
});

test("tiny light holes in a colored shape do not trigger, a large glyph does", () => {
  const width = 80;
  const height = 40;
  const data = paint(width, height, (x, y) => {
    const panel = x >= 4 && x <= 74 && y >= 4 && y <= 34;
    const hole = x >= 8 && x <= 10 && y >= 8 && y <= 10;
    const glyph = x >= 36 && x <= 39 && y >= 6 && y <= 33;
    if (hole || glyph) return [255, 255, 255];
    if (panel) return [10, 132, 255];
    return [255, 255, 255];
  });
  const result = prepareLightInk(data, width, height, { minInkPixels: 20, minColorPixels: 20 });
  assert.equal(result.triggered, true);
  assert.ok(result.largestComponent >= 100);
  assert.deepEqual(rgbAt(result.image, width, 9, 9), [255, 255, 255]);
  assert.deepEqual(rgbAt(result.image, width, 37, 18), [0, 0, 0]);
});

test("one modest light blob is below the size that starts a second pass", () => {
  const width = 40;
  const height = 40;
  const data = paint(width, height, (x, y) => {
    const blob = x >= 16 && x <= 23 && y >= 16 && y <= 23;
    if (blob) return [255, 255, 255];
    return [10, 132, 255];
  });
  const result = prepareLightInk(data, width, height, { minInkPixels: 20, minColorPixels: 20 });
  assert.equal(result.triggered, false);
  assert.ok(result.largestComponent < 100);
});

test("a blue link on a white page does not ask for a second pass", () => {
  const width = 48;
  const height = 32;
  const data = paint(width, height, (x, y) => {
    const link = y >= 14 && y <= 18 && x >= 8 && x <= 40;
    if (link) return [10, 110, 230];
    return [255, 255, 255];
  });
  const result = prepareLightInk(data, width, height, { minInkPixels: 8, minColorPixels: 10 });
  assert.equal(result.triggered, false);
  assert.equal(result.image, null);
});

test("black text on white has no saturated region and does not trigger", () => {
  const data = paint(24, 16, (x, y) => (x > 4 && x < 8 && y > 4 && y < 12 ? [20, 20, 20] : [255, 255, 255]));
  const result = prepareLightInk(data, 24, 16);
  assert.equal(result.triggered, false);
  assert.equal(result.colorPixels, 0);
});

test("a transparent pixel is composited on white before the color test", () => {
  const data = paint(8, 8, () => [0, 0, 255, 0]);
  const result = prepareLightInk(data, 8, 8);
  assert.equal(result.colorPixels, 0);
  assert.equal(result.triggered, false);
});

test("rotateQuarter turns pixels 90 degrees clockwise and swaps the sides", () => {
  const data = paint(2, 2, (x, y) => {
    if (x === 0 && y === 0) return [255, 0, 0];
    if (x === 1 && y === 0) return [0, 255, 0];
    if (x === 0 && y === 1) return [0, 0, 255];
    return [255, 255, 255];
  });
  const turned = rotateQuarter(data, 2, 2, 1);
  assert.deepEqual([turned.width, turned.height], [2, 2]);
  assert.deepEqual(rgbAt(turned.data, 2, 1, 0), [255, 0, 0]);
  assert.deepEqual(rgbAt(turned.data, 2, 1, 1), [0, 255, 0]);
  assert.deepEqual(rgbAt(turned.data, 2, 0, 0), [0, 0, 255]);
  assert.deepEqual(rgbAt(turned.data, 2, 0, 1), [255, 255, 255]);
  const back = rotateQuarter(turned.data, turned.width, turned.height, 3);
  assert.deepEqual(rgbAt(back.data, 2, 0, 0), [255, 0, 0]);
  assert.deepEqual(rgbAt(back.data, 2, 1, 1), [255, 255, 255]);
});

test("rotateQuarter treats a full turn as a copy and wraps negative quarters", () => {
  const data = paint(3, 1, (x) => [x * 40, 0, 0]);
  const same = rotateQuarter(data, 3, 1, 4);
  assert.equal(same.data, data);
  const ccw = rotateQuarter(data, 3, 1, -1);
  assert.deepEqual([ccw.width, ccw.height], [1, 3]);
  assert.deepEqual(rgbAt(ccw.data, 1, 0, 2), [0, 0, 0]);
});

test("mergeReads keeps new lines and drops lines already read", () => {
  const merged = mergeReads("Ship the export button", "Ship the export button\nRetry\nOK");
  assert.match(merged, /Ship the export button/);
  assert.match(merged, /Retry/);
  assert.match(merged, /OK/);
  assert.equal(merged.indexOf("Ship the export button"), merged.lastIndexOf("Ship the export button"));
  assert.equal(mergeReads("notes OK", "ok"), "notes OK");
  assert.equal(mergeReads("", "Commit changes"), "Commit changes");
  assert.equal(newWordCount("notes", "Retry the notes"), 2);
});

test("a sparse or low-confidence read asks for a rotation, a solid read does not", () => {
  assert.equal(needsRotationPass(readQuality("no", 10)), true);
  assert.equal(needsRotationPass(readQuality("one two three four five six seven eight", 80)), false);
  assert.equal(needsRotationPass(readQuality("only three words here", 20)), true);
  assert.equal(needsRotationPass(readQuality("WAHL PROFESSIONAL", 96)), false);
  const thin = readQuality("WAAL", 30);
  assert.equal(needsLargerPass(thin, 1280), false);
  assert.equal(needsLargerPass(thin, 3000), true);
  assert.equal(needsLargerPass(readQuality("WAHL PROFESSIONAL", 96), 4000), false);
  assert.equal(needsLargerPass(readQuality("one two three four five six seven eight nine", 80), 4000), false);
});

test("a later read replaces the current one only when it is clearly fuller", () => {
  const thin = readQuality("ab", 20);
  const full = readQuality("Organic rolled oats net weight", 70);
  assert.equal(preferRead(full, thin), true);
  assert.equal(preferRead(thin, full), false);
  assert.equal(preferRead(readQuality("one two", 90), readQuality("one two three", 40)), false);
});

test("a color-pass read is kept only when it looks like words", () => {
  assert.equal(extraReadIsUseful("OK Commit changes", 95), true);
  assert.equal(extraReadIsUseful("OK", 95), true);
  assert.equal(extraReadIsUseful("Retry", 90), true);
  assert.equal(extraReadIsUseful("ie 1 q", 24), false);
  assert.equal(extraReadIsUseful("Yes w ng hebueb ry he up oad", 92), false);
});

test("a slightly clearer large-photo read can replace a thin one", () => {
  const thin = readQuality("Set umber atch ode Dune", 56);
  const clearer = readQuality("Serial number XK19 Batch code June", 79);
  assert.equal(needsRotationPass(thin), false);
  assert.equal(needsLargerPass(thin, 3000), true);
  assert.equal(preferUpscale(clearer, thin), true);
  assert.equal(preferUpscale(thin, clearer), false);
});

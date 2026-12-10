# Vendored OCR files

The extension loads these files from this folder. It does not fetch them from a CDN.

| Piece | Version | License |
| --- | --- | --- |
| tesseract.js (`tesseract.esm.min.js`, `worker.min.js`) | 7.0.0 | Apache-2.0 |
| tesseract.js-core, relaxed-SIMD LSTM build only | 7.0.0 | Apache-2.0 |
| English, Spanish, French, Portuguese, and German traineddata, Tesseract `tessdata_fast` | 4.0.0 fast | Apache-2.0 |

Firefox and Chromium-based browsers (including Edge) run WebAssembly relaxed SIMD, so the package ships one core file:

- `core/tesseract-core-relaxedsimd-lstm.wasm.js`

`ocr.js` points `corePath` at that file. A `corePath` ending in `.js` is loaded as-is, so the worker does not look for the other builds and does not use a CDN address.

The language files are the official Tesseract `tessdata_fast` models from the 4.0.0 tag. They are LSTM integer models and work with the bundled tesseract.js 7.0.0 core (`oem` 1). The gzip bytes decompress to those exact files. `tessdata/LICENSE` is the Apache-2.0 text that covers them.

English is the default. Spanish, French, Portuguese, and German are already in the package and are read only after they are turned on. Nothing is downloaded.

| File | Gzip bytes | Uncompressed bytes |
| --- | ---: | ---: |
| `eng.traineddata.gz` | 1,984,273 | 4,113,088 |
| `spa.traineddata.gz` | 1,137,561 | 2,294,433 |
| `fra.traineddata.gz` | 609,363 | 1,130,365 |
| `por.traineddata.gz` | 1,009,185 | 1,982,756 |
| `deu.traineddata.gz` | 854,318 | 1,525,436 |

## Local patch

Two small edits to the upstream tesseract.js 7.0.0 browser build, noted here because the Apache-2.0 license asks for changes to be recorded:

- The default CDN addresses, used only when `workerPath`, `corePath`, or `langPath` is omitted, were replaced with relative paths (`./tesseract.js@v`, `./tesseract-core@v`, `./tessdata/`). The extension always passes the local paths.
- Two `Function(...)` fallbacks that run only when `globalThis` is missing were replaced with direct `globalThis` assignments. Browsers have `globalThis`, and Manifest V3 does not allow `unsafe-eval`.

Behavior in Firefox and Edge is otherwise unchanged. The Apache-2.0 notices shipped with the files still apply.

## Code bundled inside the tesseract.js 7.0.0 browser build

These are not installed separately. They are already inside the two tesseract.js files.

| Package | Version | License |
| --- | --- | --- |
| bmp-js | 0.1.0 | MIT |
| idb-keyval | 6.3.0 | Apache-2.0 |
| is-url | 1.2.4 | MIT |
| regenerator-runtime | 0.13.11 | MIT |
| wasm-feature-detect | 1.10.1 | Apache-2.0 |
| zlib.js (`zlibjs`) | 0.3.1 | MIT |
| buffer (browser polyfill) | as shipped in the build | MIT |
| ieee754 | as shipped in the build | BSD-3-Clause |

`node-fetch` and `opencollective-postinstall` are dependencies of the npm package and are not part of this browser build.

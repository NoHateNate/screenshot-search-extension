# Screenshot Search

Search the text inside your screenshots and photos from the browser toolbar. The extension reads text on your device, keeps a small thumbnail and the extracted words in the browser, and finds them as you type. It works offline. Nothing is uploaded.

It is a Manifest V3 extension for Firefox and Microsoft Edge, built from the [Screenshot Search](https://github.com/NoHateNate/screenshot-search) web app. Chrome can load the Edge package too. This project is not published to the Chrome Web Store.

## Privacy

- Text recognition, search, and storage all happen inside the extension.
- The only permission is `unlimitedStorage`, so the saved thumbnails and text are not kept under the small default quota. There are no host permissions, no content scripts, and no analytics.
- A strict content security policy allows scripts, workers, and WebAssembly only from the extension itself (`connect-src 'self'`).
- English, Spanish, French, Portuguese, and German recognition files are bundled. Other languages stay unloaded until you turn them on. Nothing is downloaded.
- The index stores a thumbnail, the extracted text, and the file's name, size, and last modified time. The original picture is not uploaded and is not kept in the index. Opening a result shows the original when the file is still available from this visit or from a remembered folder, and the thumbnail otherwise.
- Clearing the index or deleting one result removes only that saved data. Files on disk are left alone.

## Install

Store listings are not published yet.

- **Firefox Add-ons:** coming soon. For now, use the zip from the [releases page](https://github.com/NoHateNate/screenshot-search-extension/releases). <!-- TODO: after Mozilla approves the add-on, swap this for https://addons.mozilla.org/en-US/firefox/addon/screenshot-search/ -->
- **Edge Add-ons:** coming soon.
- **Computer or Android, no extension:** the [web app](https://nohatenate.github.io/screenshot-search/) installs as a desktop app and has an Android APK. See its Download section.

### From a GitHub Release

A push of a version tag (`v1.0.0`) builds two zips and attaches them to the Release. Download the zip for your browser and unzip it. The folder must contain `manifest.json` at the top.

**Edge (and other Chromium browsers): load unpacked**

1. Unzip `screenshot-search-edge.zip`.
2. Open `edge://extensions`.
3. Turn on Developer mode.
4. Choose **Load unpacked** and select the unzipped folder.
5. Click the toolbar icon. The app opens in its own tab.

**Firefox: temporary add-on**

1. Unzip `screenshot-search-firefox.zip`.
2. Open `about:debugging#/runtime/this-firefox`.
3. Choose **Load Temporary Add-on** and select the unzipped `manifest.json`.
4. Click the toolbar icon. The app opens in its own tab.

A temporary add-on is removed when Firefox closes. A permanent install needs a signed build. Signing is done by Mozilla when the add-on is published (coming soon). This repository does not create a signed `.xpi`.

The Firefox add-on id is `screenshot-search@nohatenate`. It is an id, not an email address.

## Use the app

Click the toolbar icon. There is no toolbar popup.

- Drop a few pictures on the page, or use **Add files** for several at once. PNG, JPG, and WebP are read.
- **Choose folder** includes subfolders. Edge uses the directory picker and can remember the folder. Firefox asks for the folder through the standard folder input.
- **Rescan** reads that folder again and adds only pictures that are new or changed. Edge reuses the saved folder. Firefox asks you to pick the folder again and skips files already indexed with the same name, size, and last modified time. The name is the path inside the folder, so `notes/todo.png` and `shots/todo.png` stay separate.
- Search is case-insensitive and accent-insensitive (`cafe` finds `café`). A word of four letters or more can be off by one character.
- Open a result to view it, delete one result, or clear the whole index.

The index holds about 2,000 images. Files over 40 MB are skipped.

## Build

Node.js 22 is enough. No packages are installed for the build. `zip` is the only extra tool.

```sh
npm test
npm run build
```

`npm run build` writes gitignored output:

- `dist/firefox/` and `dist/screenshot-search-firefox.zip`
- `dist/edge/` and `dist/screenshot-search-edge.zip`

Both zips are about 6.9 MiB. English is included, and so are Spanish, French, Portuguese, and German. The OCR engine is the single relaxed-SIMD LSTM build of tesseract.js 7, which current Firefox and Edge use. Firefox 115 or newer and Edge/Chromium 114 or newer are required.

Check the Firefox package with [web-ext](https://github.com/mozilla/web-ext):

```sh
npx web-ext lint --source-dir dist/firefox
```

After a build, `node scripts/verify-browser.mjs` loads `dist/edge` in Chrome, reads `samples/invoice.png` with the bundled OCR engine, searches the result, and writes screenshots to `docs/store/`. It refuses the run if the page requests anything outside the extension.

## What's inside

The search, folder-planning, language, preprocessing, and theme code is the same logic as the web app, with extension packaging around it. Tests cover accent-insensitive search and rescan dedup (`npm test`).

Third-party OCR and font licenses are in `extension/vendor/` and `extension/fonts/OFL.txt`.

## License

MIT. See [LICENSE](LICENSE).

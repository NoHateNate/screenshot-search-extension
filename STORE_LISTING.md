# Store listing

Copy for the Firefox Add-ons and Edge Add-ons listings. Firefox Add-ons is live: [Install Screenshot Search](https://addons.mozilla.org/addon/screenshot-search/). Edge Add-ons is **coming soon**. The Firefox add-on id is `screenshot-search@nohatenate`.

Suggested category: Productivity.

## Name

Screenshot Search

## Short description

132 characters, for the shorter of the two store fields:

Search the text in your screenshots and photos. OCR and search stay on your device. Nothing is uploaded.

## Summary

250 characters:

Search the text inside your screenshots and photos without uploading them. Text is read in the extension, a small thumbnail and the words are saved in the browser, and search ignores case and accents.

## Long description

Screenshot Search finds a picture by the words in it.

Drop in screenshots or photos, pick several files, or choose a whole folder, including subfolders. The extension reads the text on your device and saves a small thumbnail plus those words in the browser. Search as you type. Matches ignore case and accents, so cafe finds café, and a close spelling is labeled.

Rescan a folder to add only new pictures. In Edge the folder can be remembered. In Firefox, choosing the same folder again skips files that are already indexed with the same name, size, and last modified time.

Open a result to view it, delete one, or clear the index. Files on disk are not deleted.

Privacy:

- Recognition, search, and storage stay in the extension.
- Nothing is uploaded. There is no account, no analytics, and no tracking.
- The extension does not ask for access to websites.
- English is built in. Spanish, French, Portuguese, and German are included and load only when you turn them on. No language file is downloaded.

The only permission is unlimited storage, so a large index of thumbnails and text is not trimmed to the small default quota.

Click the toolbar icon to open the app in its own tab.

## Permission justification

| Permission | Why |
| --- | --- |
| `unlimitedStorage` | The index keeps a JPEG thumbnail and the extracted text for each picture, up to about 2,000 pictures. That can grow past the browser's small default storage quota. The extension does not use this permission to sync or upload anything. |

No host permissions. No tabs permission. No content scripts. `data_collection_permissions` for Firefox is `none`.

## Screenshots

Taken from the extension running offline. Files are in `docs/store/`.

1. `docs/store/01-empty.png` — The app opens in a tab. Add images by dropping them, picking files, or choosing a folder. Nothing leaves the device.
2. `docs/store/02-search.png` — After a picture is read, search highlights the matching words.
3. `docs/store/03-viewer.png` — Open a result to see the picture, the extracted text, and delete it from the index.

Suggested alt text:

1. Screenshot Search open in a browser tab, with a search box and buttons to choose a folder, rescan, add files, or clear the index.
2. A search for invoice with the matching words highlighted on the saved thumbnail.
3. The original screenshot open in a dialog, with the text read from it and a delete button.

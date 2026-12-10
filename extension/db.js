// Saved index: text, a small thumbnail, and file identity. Not the original image.

const DB_NAME = "screenshot-search";
const DB_VERSION = 1;
const STORE = "images";
const META = "meta";

export const FOLDER_META_KEY = "folder";

let opening = null;

export function openDatabase() {
  if (opening) return opening;
  opening = new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) {
        db.createObjectStore(STORE, { keyPath: "path" });
      }
      if (!db.objectStoreNames.contains(META)) {
        db.createObjectStore(META, { keyPath: "key" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      opening = null;
      reject(request.error);
    };
  });
  return opening;
}

function requestResult(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function transactionDone(tx) {
  return new Promise((resolve, reject) => {
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error("The database transaction was aborted."));
  });
}

export async function readAll() {
  const db = await openDatabase();
  const tx = db.transaction(STORE, "readonly");
  return requestResult(tx.objectStore(STORE).getAll());
}

export async function writeRecord(record) {
  const db = await openDatabase();
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).put(record);
  await transactionDone(tx);
}

export async function deleteRecord(path) {
  const db = await openDatabase();
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).delete(path);
  await transactionDone(tx);
}

export async function deleteAll() {
  const db = await openDatabase();
  const tx = db.transaction(STORE, "readwrite");
  tx.objectStore(STORE).clear();
  await transactionDone(tx);
}

export async function readMeta(key) {
  const db = await openDatabase();
  const tx = db.transaction(META, "readonly");
  return requestResult(tx.objectStore(META).get(key));
}

export async function writeMeta(record) {
  const db = await openDatabase();
  const tx = db.transaction(META, "readwrite");
  tx.objectStore(META).put(record);
  await transactionDone(tx);
}

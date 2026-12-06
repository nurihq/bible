// Client-side IndexedDB store for Verse Overlay Images ($0 cost, zero server uploads)

const DB_NAME = 'bible_app_images_db';
const DB_VERSION = 1;
const STORE_NAME = 'images';

function openImagesDb() {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      return reject(new Error('IndexedDB is not available in this browser'));
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        const store = db.createObjectStore(STORE_NAME, { keyPath: 'id' });
        store.createIndex('updatedAt', 'updatedAt', { unique: false });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open images database'));
  });
}

function notifyImagesChanged() {
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('bible:images-changed'));
  }
}

export async function getAllVerseImages() {
  try {
    const db = await openImagesDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.getAll();
      req.onsuccess = () => {
        const items = Array.isArray(req.result) ? req.result : [];
        items.sort((a, b) => (b.updatedAt || b.createdAt || '').localeCompare(a.updatedAt || a.createdAt || ''));
        resolve(items);
      };
      req.onerror = () => reject(req.error);
    });
  } catch (e) {
    return [];
  }
}

export async function getVerseImageById(id) {
  if (!id) return null;
  try {
    const db = await openImagesDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).get(id);
      req.onsuccess = () => resolve(req.result || null);
      req.onerror = () => reject(req.error);
    });
  } catch (e) {
    return null;
  }
}

export async function getVerseImagesCount() {
  try {
    const db = await openImagesDb();
    return await new Promise((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const req = tx.objectStore(STORE_NAME).count();
      req.onsuccess = () => resolve(Number(req.result) || 0);
      req.onerror = () => reject(req.error);
    });
  } catch (e) {
    return 0;
  }
}

export async function saveVerseImage(record) {
  const db = await openImagesDb();
  const now = new Date().toISOString();
  const item = {
    ...record,
    id: record.id || `img_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
    createdAt: record.createdAt || now,
    updatedAt: now
  };
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).put(item);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to save image'));
  });
  notifyImagesChanged();
  return item;
}

export async function deleteVerseImage(id) {
  if (!id) return;
  const db = await openImagesDb();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(STORE_NAME, 'readwrite');
    tx.objectStore(STORE_NAME).delete(id);
    tx.oncomplete = () => resolve();
    tx.onerror = () => reject(tx.error || new Error('Failed to delete image'));
  });
  notifyImagesChanged();
}

/**
 * Downscale large phone photos to <= 1600px on longest edge (JPEG 0.88)
 * so IndexedDB stays fast and lightweight while keeping crisp share quality.
 */
export async function compressImageFileToBlob(file, maxEdge = 1600, quality = 0.88) {
  if (!file) throw new Error('No file selected');
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise((resolve, reject) => {
      const el = new Image();
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Could not decode image file'));
      el.src = url;
    });
    const w = img.naturalWidth || img.width || 1200;
    const h = img.naturalHeight || img.height || 1200;
    const scale = Math.min(1, maxEdge / Math.max(w, h));
    const targetW = Math.max(1, Math.round(w * scale));
    const targetH = Math.max(1, Math.round(h * scale));

    const canvas = document.createElement('canvas');
    canvas.width = targetW;
    canvas.height = targetH;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0, targetW, targetH);

    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    return blob || file;
  } finally {
    URL.revokeObjectURL(url);
  }
}

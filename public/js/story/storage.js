// localStorage 저장.
import { loadMeta } from './progress.js';

const KEY = 'psst_save';

export function loadLocal() {
  try {
    return loadMeta(JSON.parse(localStorage.getItem(KEY)));
  } catch {
    return loadMeta(null);
  }
}

export function saveLocal(meta, { touch = true } = {}) {
  if (touch) meta.updatedAt = Date.now();
  localStorage.setItem(KEY, JSON.stringify(meta));
}

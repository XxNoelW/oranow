import { STORAGE_KEY, createDefault, touch, validateImport } from './model.js';

let env = null;

export function load() {
  if (env) return env;
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = validateImport(JSON.parse(raw));
      if (parsed.ok) {
        env = parsed.doc;
        return env;
      }
    }
  } catch (e) { /* keep the in-memory default */ }
  env = createDefault();
  return env;
}

export function current() {
  return load();
}

export function save() {
  touch(env || load());
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(env)); } catch (e) { /* private mode */ }
  return env;
}

export function replace(next) {
  env = next;
  try {
    const prev = localStorage.getItem(STORAGE_KEY);
    if (prev) localStorage.setItem(STORAGE_KEY + '.bak', prev);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(env));
  } catch (e) { /* private mode */ }
  return env;
}

export function exportName() {
  return 'oranow.json';
}

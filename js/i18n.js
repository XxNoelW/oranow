const STRINGS = () => window.ORANOW_STRINGS || { en: {}, hu: {} };
let lang = 'en';

export function getLang() {
  return lang;
}

export function setLang(next) {
  lang = next === 'hu' ? 'hu' : 'en';
  document.documentElement.lang = lang;
  document.querySelectorAll('[data-lang-set]').forEach((button) => {
    button.setAttribute('aria-pressed', button.getAttribute('data-lang-set') === lang ? 'true' : 'false');
  });
}

export function t(key, ...args) {
  const pack = STRINGS();
  const table = pack[lang] || pack.en || {};
  let value = table[key];
  if (value == null && pack.en) value = pack.en[key];
  if (value == null) return key;
  args.forEach((arg, index) => {
    value = value.split('{' + index + '}').join(arg == null ? '' : String(arg));
  });
  return value;
}

export function applyStatic(root) {
  const scope = root || document;
  const pack = STRINGS();
  const table = pack[lang] || pack.en || {};
  scope.querySelectorAll('[data-i18n]').forEach((el) => {
    let value = table[el.getAttribute('data-i18n')];
    if (value == null) return;
    const args = el.getAttribute('data-i18n-a');
    if (args) args.split('|').forEach((arg, index) => { value = value.split('{' + index + '}').join(arg); });
    if (value.includes('<') && !value.toLowerCase().includes('<script')) el.innerHTML = value;
    else el.textContent = value;
  });
  scope.querySelectorAll('[data-i18n-aria]').forEach((el) => {
    const value = table[el.getAttribute('data-i18n-aria')];
    if (value != null) el.setAttribute('aria-label', value);
  });
  scope.querySelectorAll('[data-i18n-ph]').forEach((el) => {
    const value = table[el.getAttribute('data-i18n-ph')];
    if (value != null) el.placeholder = value;
  });
}

import { applyStatic, setLang } from './i18n.js';
import { applyTheme, isDark, watchSystem } from './theme.js';
import { current, save } from './store.js';

const env = current();
const params = new URLSearchParams(location.search);
if (params.get('lang') === 'en' || params.get('lang') === 'hu') { env.settings.lang = params.get('lang'); env.settings.langPicked = true; }
if (params.get('theme') === 'dark' || params.get('theme') === 'light' || params.get('theme') === 'auto') env.settings.theme = params.get('theme');
setLang(env.settings.lang || 'en');
applyTheme(env.settings.theme || 'auto');
applyStatic(document);
if (params.get('lang') || params.get('theme')) save();

document.addEventListener('click', (event) => {
  const lang = event.target.closest('[data-lang-set]');
  const theme = event.target.closest('[data-theme-toggle]');
  if (lang) {
    env.settings.lang = lang.getAttribute('data-lang-set');
    env.settings.langPicked = true;
    setLang(env.settings.lang);
    save();
    applyStatic(document);
    return;
  }
  if (theme) {
    env.settings.theme = isDark(env.settings.theme) ? 'light' : 'dark';
    save();
    applyTheme(env.settings.theme);
  }
});
watchSystem(() => env.settings.theme, () => applyTheme(env.settings.theme));
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});

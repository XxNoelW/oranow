const media = window.matchMedia('(prefers-color-scheme: dark)');

export function isDark(mode) {
  if (mode === 'dark') return true;
  if (mode === 'light') return false;
  return media.matches;
}

export function applyTheme(mode) {
  const root = document.documentElement;
  if (mode === 'dark' || mode === 'light') root.setAttribute('data-theme', mode);
  else root.removeAttribute('data-theme');
  const dark = isDark(mode || 'auto');
  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute('content', dark ? '#12141b' : '#f6f2e8');
  document.querySelectorAll('[data-theme-toggle] use').forEach((use) => {
    use.setAttribute('href', dark ? 'icons.svg#i-sun' : 'icons.svg#i-moon');
  });
  document.querySelectorAll('[data-theme-set]').forEach((button) => {
    button.setAttribute('aria-pressed', button.getAttribute('data-theme-set') === (mode || 'auto') ? 'true' : 'false');
  });
}

export function watchSystem(getMode, onChange) {
  const listener = () => { if ((getMode() || 'auto') === 'auto') onChange(); };
  if (media.addEventListener) media.addEventListener('change', listener);
}

// Appearance: colour theme and accent colour, stored per device.
// index.html applies the saved values before first paint to avoid a flash.

export const THEMES = { system: 'System', dark: 'Dark', black: 'Black', light: 'Light' };

export const ACCENTS = [
  { name: 'Green', value: '#00c46a' },
  { name: 'Blue', value: '#3b9eff' },
  { name: 'Violet', value: '#9b7bff' },
  { name: 'Pink', value: '#ff5c9a' },
  { name: 'Red', value: '#ff5a5f' },
  { name: 'Orange', value: '#ff8a3d' },
  { name: 'Gold', value: '#f5c518' },
  { name: 'Teal', value: '#1ec8b0' },
];

const BAR_COLORS = { dark: '#0e1116', black: '#000000', light: '#f3f4f7' };
const lightQuery = matchMedia('(prefers-color-scheme: light)');

const read = (key, fallback) => {
  try { return localStorage.getItem(key) || fallback; } catch { return fallback; }
};

export const getTheme = () => read('theme', 'dark');
export const getAccent = () => read('accent', ACCENTS[0].value);

function resolved(theme) {
  return theme === 'system' ? (lightQuery.matches ? 'light' : 'dark') : theme;
}

export function applyTheme() {
  const theme = resolved(getTheme());
  const root = document.documentElement;
  root.dataset.theme = theme;
  root.style.setProperty('--accent', getAccent());
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', BAR_COLORS[theme] || BAR_COLORS.dark);
}

export function setTheme(theme) {
  try { localStorage.setItem('theme', theme); } catch { /* ignore */ }
  applyTheme();
}

export function setAccent(value) {
  try { localStorage.setItem('accent', value); } catch { /* ignore */ }
  applyTheme();
}

lightQuery.addEventListener?.('change', () => { if (getTheme() === 'system') applyTheme(); });

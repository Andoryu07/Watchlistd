// Appearance: colour theme and accent colour, stored per device.
// index.html applies the saved values before first paint to avoid a flash.

export const THEMES = { system: 'System', dark: 'Dark', black: 'Black', light: 'Light' };

export const ACCENTS = [
  { name: 'Green', value: '#00d45a' },
  { name: 'Blue', value: '#2f6bff' },
  { name: 'Violet', value: '#8b3dff' },
  { name: 'Pink', value: '#ff2e88' },
  { name: 'Red', value: '#ff2d2d' },
  { name: 'Orange', value: '#ff7a00' },
  { name: 'Yellow', value: '#ffd400' },
  { name: 'Cyan', value: '#00c8e0' },
];

// Accents from the earlier, softer palette → their saturated versions.
const OLD_ACCENTS = {
  '#00c46a': '#00d45a', '#3b9eff': '#2f6bff', '#9b7bff': '#8b3dff', '#ff5c9a': '#ff2e88',
  '#ff5a5f': '#ff2d2d', '#ff8a3d': '#ff7a00', '#f5c518': '#ffd400', '#1ec8b0': '#00c8e0',
};

const BAR_COLORS = { dark: '#0b0b0d', black: '#000000', light: '#f1eee7' };
const lightQuery = matchMedia('(prefers-color-scheme: light)');

const read = (key, fallback) => {
  try { return localStorage.getItem(key) || fallback; } catch { return fallback; }
};

export const getTheme = () => read('theme', 'dark');
export const getAccent = () => {
  const a = read('accent', ACCENTS[0].value);
  return OLD_ACCENTS[a.toLowerCase()] || a;
};

function resolved(theme) {
  return theme === 'system' ? (lightQuery.matches ? 'light' : 'dark') : theme;
}

export function applyTheme() {
  const theme = resolved(getTheme());
  const root = document.documentElement;
  root.dataset.theme = theme;
  const accent = getAccent();
  root.style.setProperty('--accent', accent);
  // Black or white text on accent-coloured surfaces, whichever reads better.
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(accent.slice(i, i + 2), 16) / 255)
    .map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
  const lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  root.style.setProperty('--accent-contrast', lum > 0.2 ? '#050505' : '#ffffff');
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

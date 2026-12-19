// Appearance: colour theme and accent colour, stored per device.
// index.html applies the saved values before first paint to avoid a flash.
import { syncSystemBars } from './native.js';

export const THEMES = { system: 'System', dark: 'Dark', black: 'Black', light: 'Light' };

export const ACCENTS = [
  { name: 'Lime', value: '#c6f432' },
  { name: 'Coral', value: '#ff6a45' },
  { name: 'Periwinkle', value: '#7b8cff' },
  { name: 'Sunflower', value: '#ffcb2e' },
  { name: 'Bubblegum', value: '#ff8ad8' },
  { name: 'Mint', value: '#45e0b0' },
  { name: 'Lavender', value: '#b18cff' },
  { name: 'Sky', value: '#6fd0ff' },
];

// Accents from earlier palettes → their closest HQ colour.
const OLD_ACCENTS = { '#00c46a': '#c6f432', '#00d45a': '#c6f432', '#3b9eff': '#7b8cff', '#2f6bff': '#7b8cff', '#9b7bff': '#b18cff', '#8b3dff': '#b18cff', '#ff5c9a': '#ff8ad8', '#ff2e88': '#ff8ad8', '#ff5a5f': '#ff6a45', '#ff2d2d': '#ff6a45', '#ff8a3d': '#ff6a45', '#ff7a00': '#ff6a45', '#f5c518': '#ffcb2e', '#ffd400': '#ffcb2e', '#1ec8b0': '#45e0b0', '#00c8e0': '#6fd0ff' };

const BAR_COLORS = { dark: '#13120f', black: '#000000', light: '#f3eee3' };
const lightQuery = matchMedia('(prefers-color-scheme: light)');

const read = (key, fallback) => {
  try { return localStorage.getItem(key) || fallback; } catch { return fallback; }
};

export const getTheme = () => read('theme', 'system');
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
  syncSystemBars(theme !== 'light');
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

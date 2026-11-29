// Badge artwork: a hexagon in the tier's colours with the category glyph,
// tier pips underneath, and a padlock when locked. Pure SVG, scales freely.

const GLYPHS = {
  film: '<rect x="3" y="4" width="18" height="16" rx="2"/><path d="M7 4v16M17 4v16M3 9h4M3 15h4M17 9h4M17 15h4"/>',
  tv: '<rect x="2.5" y="7" width="19" height="13" rx="2"/><path d="M16.5 3l-4.5 4-4.5-4"/>',
  clock: '<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  checkCircle: '<circle cx="12" cy="12" r="8.5"/><path d="M8 12.5l2.7 2.7L16.5 9"/>',
  bolt: '<path d="M13 2.5L5 13.5h6l-1 8 8-11h-6z"/>',
  star: '<path d="M12 3l2.7 5.6 6.1.9-4.4 4.3 1 6.1L12 17l-5.4 2.9 1-6.1-4.4-4.3 6.1-.9z"/>',
  pen: '<path d="M4 20l1-4.5L16 4.5a2.1 2.1 0 0 1 3 3L8 18.5z"/><path d="M14 6.5l3 3"/>',
  ten: '<path d="M6 8l2-1.5V17"/><rect x="11.5" y="6.5" width="7" height="10.5" rx="3.5"/>',
  scale: '<path d="M12 4v16M7 20h10M5 7h14"/><path d="M5 7l-2.5 6a2.5 2.5 0 0 0 5 0zM19 7l-2.5 6a2.5 2.5 0 0 0 5 0z"/>',
  calendar: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  flame: '<path d="M12 21c-3.9 0-6.5-2.6-6.5-6 0-3.6 3-5.6 3.6-9 2.4 1.5 3.4 3.6 3.4 5.6 1-.6 1.7-1.8 1.8-3.1 2 1.7 4.2 4 4.2 6.8 0 3.2-2.6 5.7-6.5 5.7z"/>',
  repeat: '<path d="M17 2.5l3.5 3.5-3.5 3.5"/><path d="M3.5 11V9.5a3.5 3.5 0 0 1 3.5-3.5h13.5M7 21.5L3.5 18 7 14.5"/><path d="M20.5 13v1.5a3.5 3.5 0 0 1-3.5 3.5H3.5"/>',
  moon: '<path d="M20 14.5A8 8 0 1 1 9.5 4a6.5 6.5 0 0 0 10.5 10.5z"/>',
  compass: '<circle cx="12" cy="12" r="8.5"/><path d="M15.5 8.5l-2 5-5 2 2-5z"/>',
  hourglass: '<path d="M6.5 3h11M6.5 21h11M7.5 3c0 5 4.5 6 4.5 9s-4.5 4-4.5 9M16.5 3c0 5-4.5 6-4.5 9s4.5 4 4.5 9"/>',
  person: '<circle cx="12" cy="8" r="4"/><path d="M4.5 20.5a7.5 7.5 0 0 1 15 0"/>',
  heart: '<path d="M20.4 5.1a5 5 0 0 0-7.1 0L12 6.4l-1.3-1.3a5 5 0 0 0-7.1 7.1L12 20.6l8.4-8.4a5 5 0 0 0 0-7.1z"/>',
  sparkle: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M18.5 15.5l.8 2.2 2.2.8-2.2.8-.8 2.2-.8-2.2-2.2-.8 2.2-.8z"/>',
  import: '<path d="M12 3v12M7.5 10.5L12 15l4.5-4.5"/><path d="M4 15.5v3A2.5 2.5 0 0 0 6.5 21h11a2.5 2.5 0 0 0 2.5-2.5v-3"/>',
  shield: '<path d="M12 21.5s7.5-3.5 7.5-9.5V5.5L12 2.5l-7.5 3V12c0 6 7.5 9.5 7.5 9.5z"/><path d="M8.8 12l2.2 2.2 4.2-4.2"/>',
  trophy: '<path d="M8 3.5h8v5a4 4 0 0 1-8 0zM8 5.5H4.5a3.5 3.5 0 0 0 3.7 4.2M16 5.5h3.5a3.5 3.5 0 0 1-3.7 4.2M12 12.5v4M8.5 20.5h7M9.5 16.5h5v4h-5z"/>',
};

let uid = 0;

/**
 * Badge SVG. opts: { tier: {color, deep}, index (0-4), locked, size, pips }
 */
export function badgeSVG(icon, { tier = null, index = 0, locked = false, size = 56, pips = true, special = false } = {}) {
  const id = `bg${uid++}`;
  const c1 = locked ? 'var(--badge-locked)' : special ? '#ff8fb1' : tier.color;
  const c2 = locked ? 'var(--badge-locked-deep)' : special ? '#c2185b' : tier.deep;
  const light = !locked && !special && ['silver', 'gold', 'platinum'].includes(tier?.key);
  const ink = locked ? 'var(--text-faint)' : light ? '#1b1f24' : '#ffffff';
  const hex = 'M32 3.5 56.5 17.5v29L32 60.5 7.5 46.5v-29z';
  const pipRow = pips && !special && index !== null
    ? `<g fill="${locked ? 'var(--text-faint)' : c2}" opacity="${locked ? 0.5 : 1}">${Array.from({ length: index + 1 }, (_, i) => `<circle cx="${32 - index * 3 + i * 6}" cy="66" r="2"/>`).join('')}</g>`
    : '';
  return `<svg class="badge-svg ${locked ? 'locked' : ''}" width="${size}" height="${size * 70 / 64}" viewBox="0 0 64 70" aria-hidden="true">
    <defs>
      <linearGradient id="${id}" x1="0.2" y1="0" x2="0.8" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>
    </defs>
    <path d="${hex}" fill="url(#${id})"/>
    <path d="M32 9.5 51.5 21v22L32 54.5 12.5 43V21z" fill="none" stroke="${locked ? 'rgba(255,255,255,0.05)' : 'rgba(255,255,255,0.28)'}" stroke-width="1.5"/>
    <g transform="translate(18 18) scale(1.17)" fill="none" stroke="${ink}" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">${GLYPHS[icon] || GLYPHS.star}</g>
    ${locked ? `<g transform="translate(43 42)"><circle cx="7" cy="7" r="8" fill="var(--bg-elev)"/><rect x="3" y="6.5" width="8" height="6" rx="1.3" fill="var(--text-faint)"/><path d="M4.8 6.5V5a2.2 2.2 0 0 1 4.4 0v1.5" fill="none" stroke="var(--text-faint)" stroke-width="1.5"/></g>` : ''}
    ${pipRow}
  </svg>`;
}

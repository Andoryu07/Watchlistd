// Automatic backups.
//
// Two layers, both running at most once every 24 hours:
//  1. Snapshots: a full copy of the library kept inside the app (last 14 days).
//     Protects against accidental deletes, a bad import or a broken update.
//  2. Backup file: a JSON file saved outside the browser (Downloads / Files /
//     iCloud Drive...). Protects against the browser's data being wiped.
//     Browsers only allow saving files silently on some platforms, so the
//     user picks between downloading automatically or a one-tap reminder.

import { isNative, shareFile, saveToDocuments } from './native.js';
import * as db from './db.js';
import { todayISO } from './utils.js';

const DAY = 24 * 60 * 60 * 1000;
const KEEP_SNAPSHOTS = 14;
const LAST_FILE = 'lastBackup';
const MODE_KEY = 'fileBackupMode';
const SNOOZE_KEY = 'backupSnoozedUntil';

export const FILE_MODES = {
  remind: 'Remind me daily (one tap to save)',
  download: isNative ? 'Save to Documents/Movies & TV every day' : 'Download automatically every day',
  off: 'Off',
};

export function getFileMode() {
  try { return localStorage.getItem(MODE_KEY) || 'remind'; } catch { return 'remind'; }
}
export function setFileMode(mode) {
  try { localStorage.setItem(MODE_KEY, mode); } catch { /* ignore */ }
}
export function lastFileBackup() {
  try { return localStorage.getItem(LAST_FILE); } catch { return null; }
}

const isEmpty = (data) => !data.movies.length && !data.shows.length && !data.diary.length;

/** Cheap fingerprint of the library so unchanged days don't add duplicates. */
function fingerprint(data) {
  const str = JSON.stringify([data.movies, data.shows, data.diary]);
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return (h >>> 0).toString(36) + str.length.toString(36);
}

const counts = (data) => ({ movies: data.movies.length, shows: data.shows.length, diary: data.diary.length });

// ---------- Snapshots ----------

export async function listSnapshots() {
  const all = await db.getAll('backups');
  return all.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

/**
 * Save a snapshot. `reason` is 'auto', 'manual' or a short label such as
 * 'before-import'. Returns the snapshot, or null if the library is empty.
 */
export async function createSnapshot(reason = 'manual') {
  const data = await db.exportAll();
  if (isEmpty(data)) return null;
  const snap = {
    id: `${Date.now()}`,
    createdAt: new Date().toISOString(),
    reason,
    hash: fingerprint(data),
    counts: counts(data),
    data,
  };
  await db.putRaw('backups', snap);
  await prune();
  return snap;
}

async function prune() {
  const list = await listSnapshots();
  // Always keep the newest KEEP_SNAPSHOTS automatic ones plus the latest 5 others.
  const auto = list.filter((s) => s.reason === 'auto');
  const other = list.filter((s) => s.reason !== 'auto');
  const drop = [...auto.slice(KEEP_SNAPSHOTS), ...other.slice(5)];
  for (const s of drop) await db.del('backups', s.id);
}

export async function restoreSnapshot(id) {
  const snap = await db.get('backups', id);
  if (!snap) throw new Error('Snapshot not found');
  await createSnapshot('before-restore');
  return db.importAll(snap.data, { replace: true });
}

export const deleteSnapshot = (id) => db.del('backups', id);

// ---------- Files ----------

export function backupFileName(date = todayISO()) {
  return `movies-tv-backup-${date}.json`;
}

/**
 * Save data as a JSON file. On phones the share sheet is used when possible
 * (→ "Save to Files", Google Drive, ...); elsewhere it's a normal download.
 * `interactive` must be true only when called from a tap.
 */
export async function saveFile(data, name = backupFileName(), { interactive = true } = {}) {
  const json = JSON.stringify(data, null, 1);
  if (isNative) {
    // Android app: share sheet when tapped, Documents/Movies & TV for the silent daily file.
    if (interactive) await shareFile(name, json, 'Movies & TV backup');
    else await saveToDocuments(name, json);
    return;
  }
  const file = new File([json], name, { type: 'application/json' });
  const touch = matchMedia('(pointer: coarse)').matches;
  if (interactive && touch && navigator.canShare && navigator.canShare({ files: [file] })) {
    await navigator.share({ files: [file], title: name });
  } else {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 10000);
  }
}

/** Export the current library to a file and remember when it happened. */
export async function exportToFile({ interactive = true } = {}) {
  const data = await db.exportAll();
  await saveFile(data, backupFileName(), { interactive });
  try { localStorage.setItem(LAST_FILE, new Date().toISOString()); } catch { /* ignore */ }
  try { localStorage.removeItem(SNOOZE_KEY); } catch { /* ignore */ }
  window.dispatchEvent(new Event('achievements-check'));
}

export function snoozeReminder(hours = 12) {
  try { localStorage.setItem(SNOOZE_KEY, String(Date.now() + hours * 3600 * 1000)); } catch { /* ignore */ }
}

function fileBackupDue() {
  const last = lastFileBackup();
  if (last && Date.now() - new Date(last).getTime() < DAY) return false;
  const snoozed = Number(localStorage.getItem(SNOOZE_KEY) || 0);
  return Date.now() >= snoozed;
}

// ---------- Daily routine ----------

let running = false;

/**
 * Run the daily backup routine. Safe to call often (on launch, when the app
 * comes back to the foreground, hourly while open). Calls `onReminder()` when
 * the user should be asked to save a backup file.
 */
export async function runDailyBackup({ onReminder = () => {} } = {}) {
  if (running) return;
  running = true;
  try {
    const data = await db.exportAll();
    if (isEmpty(data)) return;

    // 1. Snapshot inside the app
    const [latest] = (await listSnapshots()).filter((s) => s.reason === 'auto');
    if (!latest || Date.now() - new Date(latest.createdAt).getTime() >= DAY) {
      const hash = fingerprint(data);
      if (latest && latest.hash === hash) {
        // Nothing changed: refresh the timestamp instead of storing a duplicate.
        latest.createdAt = new Date().toISOString();
        await db.putRaw('backups', latest);
      } else {
        await db.putRaw('backups', {
          id: `${Date.now()}`, createdAt: new Date().toISOString(), reason: 'auto', hash, counts: counts(data), data,
        });
        await prune();
      }
    }

    // 2. File outside the browser
    const mode = getFileMode();
    if (mode === 'off' || !fileBackupDue()) return;
    if (mode === 'download') {
      try {
        await exportToFile({ interactive: false });
        return;
      } catch {
        // Fall back to asking.
      }
    }
    onReminder();
  } catch (err) {
    console.warn('Automatic backup failed', err);
  } finally {
    running = false;
  }
}

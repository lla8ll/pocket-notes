import { decodeNotes, encodeNotes, purgeExpired, STORAGE_KEY } from './notes.ts';
import type { Note } from './notes.ts';

export type NoteStorage = Pick<Storage, 'getItem' | 'setItem'>;
export interface NotebookSnapshot {
  notes: Note[];
  raw: string | null;
  needsWrite: boolean;
}

export function readNotebook(storage: NoteStorage, now = Date.now()): NotebookSnapshot {
  const raw = storage.getItem(STORAGE_KEY);
  const notes = purgeExpired(decodeNotes(raw), now);
  return { notes, raw, needsWrite: raw !== null && raw !== encodeNotes(notes) };
}

export function writeNotebook(storage: NoteStorage, notes: Note[], expectedRaw: string | null): string {
  // Never replace another tab's newer data with this tab's stale snapshot.
  if (storage.getItem(STORAGE_KEY) !== expectedRaw) throw new Error('storage-conflict');
  const raw = encodeNotes(notes);
  storage.setItem(STORAGE_KEY, raw); // One atomic replacement; no clearing or duplicate backup notes.
  return raw;
}

// Resolve a cross-tab conflict without losing text: the stored notebook wins,
// notes only present here are kept, and a differing unsaved edit is preserved
// as a separate copy instead of overwriting the other tab's version.
export function resolveConflict(current: Note[], stored: Note[], now = Date.now()): Note[] {
  const storedById = new Map(stored.map((note) => [note.id, note]));
  const result = [...stored];
  let copies = 0;
  for (const note of purgeExpired(current, now)) {
    const other = storedById.get(note.id);
    if (!other) { result.push(note); continue; }
    if (note.deletedAt === null && note.content.trim() && note.content !== other.content) {
      copies += 1;
      result.push({ ...note, id: note.id + '-copy-' + now.toString(36) + '-' + copies,
        deletedAt: null, isPinned: false, updatedAt: new Date(now).toISOString() });
    }
  }
  return result;
}

// The device wins every ID conflict, including a local deletion.
export function mergeNotebook(current: Note[], incoming: Note[], now = Date.now()): Note[] {
  const ids = new Set(current.map((note) => note.id));
  return [...current, ...purgeExpired(incoming, now).filter((note) => !ids.has(note.id))];
}

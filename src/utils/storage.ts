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

// The last successfully read/saved raw notebook is the common baseline.
// Unchanged stale notes are not local edits: preserve remote edits and
// deletions, apply independent local changes, and retain genuinely differing
// unsaved text as a new copy only when both tabs changed the same note.
export function resolveConflict(current: Note[], stored: Note[], now: number, baseRaw: string | null): Note[] {
  const baseById = new Map(decodeNotes(baseRaw).map(note => [note.id, note]));
  const localById = new Map(purgeExpired(current, now).map(note => [note.id, note]));
  const result = new Map(purgeExpired(stored, now).map(note => [note.id, note]));
  const reserved = new Set([...baseById.keys(), ...localById.keys(), ...result.keys()]);
  const unchanged = (a: Note | undefined, b: Note | undefined) => JSON.stringify(a) === JSON.stringify(b);

  for (const id of new Set([...baseById.keys(), ...localById.keys()])) {
    const base = baseById.get(id);
    const local = localById.get(id);
    const remote = result.get(id);
    if (unchanged(local, base)) continue; // Remote changes, including removal, win.
    if (unchanged(remote, base)) {
      if (local) result.set(id, local);
      else result.delete(id);
      continue;
    }
    // Both tabs changed this ID. Keep the stored version (or its removal);
    // only distinct local text edits need a conflict copy. Don't revive a
    // note solely because of a pin, recovery, or other metadata change.
    if (!local || !local.content.trim() || local.content === base?.content || local.content === remote?.content) continue;
    const prefix = id + '-copy-' + Date.parse(local.updatedAt).toString(36) + '-';
    // A successful merge replay must not create a second copy of the same text.
    if ([...result.values()].some(note => note.id.startsWith(prefix) &&
        note.content === local.content && note.createdAt === local.createdAt && note.deletedAt === local.deletedAt)) continue;
    let suffix = 1;
    while (reserved.has(prefix + suffix)) suffix += 1;
    const copyId = prefix + suffix;
    reserved.add(copyId);
    result.set(copyId, { ...local, id: copyId, isPinned: false, updatedAt: new Date(now).toISOString() });
  }
  return [...result.values()];
}

export function mergeConflict(storage: NoteStorage, current: Note[], baseRaw: string | null, now = Date.now()): NotebookSnapshot {
  const loaded = readNotebook(storage, now);
  const notes = resolveConflict(current, loaded.notes, now, baseRaw);
  // The baseline and in-memory notes advance only after the complete write
  // succeeds. writeNotebook also guards against another intervening write.
  const raw = writeNotebook(storage, notes, loaded.raw);
  return { notes, raw, needsWrite: false };
}

// The device wins every ID conflict, including a local deletion.
export function mergeNotebook(current: Note[], incoming: Note[], now = Date.now()): Note[] {
  const ids = new Set(current.map((note) => note.id));
  return [...current, ...purgeExpired(incoming, now).filter((note) => !ids.has(note.id))];
}

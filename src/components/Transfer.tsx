import { useRef, useState } from 'react';
import { decodeNotes, encodeNotes, purgeExpired } from '../utils/notes';
import type { Note } from '../utils/notes';
import { mergeNotebook } from '../utils/storage';

export function Transfer({ notes, onImport, blocked }: {
  notes: Note[]; onImport: (incoming: Note[]) => boolean; blocked: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const input = useRef<HTMLInputElement>(null);
  const [incoming, setIncoming] = useState<Note[] | null>(null);
  const [message, setMessage] = useState('');
  const added = incoming ? mergeNotebook(notes, incoming).length - notes.length : 0;

  function download() {
    const file = new Blob([encodeNotes(purgeExpired(notes))], { type: 'application/json' });
    const link = document.createElement('a');
    link.href = URL.createObjectURL(file);
    link.download = 'pocket-notes.json';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  }

  async function read(file: File) {
    try {
      if (file.size > 16 * 1024 * 1024) throw new Error();
      const decoded = decodeNotes(await file.text());
      if (!dialog.current?.open || input.current?.files?.[0] !== file) return;
      setIncoming(decoded);
      setMessage('');
    } catch {
      setMessage('Choose a valid Pocket Notes JSON file up to 16 MB.');
    }
  }

  return <>
    <button className="transfer-button" aria-label="Export or import notes" title="Export or import notes" disabled={blocked}
      onClick={() => { setIncoming(null); setMessage(''); dialog.current?.showModal(); }}>
      <img className="app-brand-icon" src={import.meta.env.BASE_URL + 'icons/v2/icon-192.png'} alt="" width="40" height="40" />
    </button>
    <dialog ref={dialog} className="classic-alert" aria-labelledby="transfer-title" onKeyDown={(event) => event.stopPropagation()}
      onClose={() => { if (input.current) input.current.value = ''; setIncoming(null); }}>
      <h2 id="transfer-title">Move notes</h2>
      <p>Exports include Recently Deleted. Keep the unencrypted file private.</p>
      <input ref={input} type="file" hidden accept=".json,application/json" onChange={(event) => {
        const file = event.target.files?.[0];
        if (file) void read(file);
      }} />
      <p role="status">{incoming ? 'Add ' + added + ' notes. Skip ' + (incoming.length - added) +
        ' expired or matching IDs. Existing notes stay unchanged.' : message}</p>
      <div className="classic-alert__actions">
        {incoming ? <button disabled={!added || blocked} onClick={() => {
          setMessage(onImport(incoming) ? 'Import complete.' : 'Import failed. Check storage and other tabs. No notes replaced.');
          setIncoming(null);
        }}>Add</button> : <>
          <button onClick={download} disabled={blocked}>Export</button>
          <button onClick={() => { if (input.current) { input.current.value = ''; input.current.click(); } }}>Import</button>
        </>}
        <button onClick={() => dialog.current?.close()}>Close</button>
      </div>
    </dialog>
  </>;
}

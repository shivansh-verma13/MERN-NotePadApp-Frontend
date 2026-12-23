import { useRef, useState } from "react";
import { LoadingIndicator } from "./NotesLoading";
import { MAX_NOTE_LENGTH } from "../helpers/pdf-note.js";

/** The words to check before they become a note. Nothing is saved until Save note. */
export default function CaptureSave({ draft, setDraft, busy, onSave, onDiscard, body, children }) {
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  // Kept across retries so a lost reply cannot create the note twice.
  const attempt = useRef(null);

  async function save(event) {
    event.preventDefault();
    if (saving || busy) return;
    if (!draft.title.trim() || !draft.content.trim()) {
      setError(!draft.title.trim() ? "Add a title before saving." : "Write something before saving.");
      return;
    }
    setError("");
    setSaving(true);
    const same = attempt.current?.title === draft.title && attempt.current.content === draft.content;
    if (!same) attempt.current = { title: draft.title, content: draft.content, key: Date.now() + "." + crypto.randomUUID() };
    const problem = await onSave(attempt.current);
    if (problem) {
      setError(problem);
      setSaving(false);
    }
  }

  return <form className="margin-paper" aria-label="Check and save" onSubmit={save}>
    <label className="bright-visually-hidden" htmlFor="margin-title">Title</label>
    <input id="margin-title" className="bright-title" maxLength={120} placeholder="Note title" value={draft.title}
      readOnly={saving} onChange={event => setDraft({ ...draft, title: event.target.value })} />
    {body ?? <>
      <label className="bright-visually-hidden" htmlFor="margin-content">Content</label>
      <textarea id="margin-content" className="margin-content" rows={10} maxLength={MAX_NOTE_LENGTH} value={draft.content}
        readOnly={saving} onChange={event => setDraft({ ...draft, content: event.target.value })} />
    </>}
    {error && <p className="bright-error" role="alert">{error}</p>}
    <div className="margin-row">
      <button type="submit" className="bright-primary" disabled={saving || busy}>{saving ? <><LoadingIndicator />Saving…</> : "Save note"}</button>
      {children}
      <button type="button" className="bright-secondary" disabled={saving} onClick={onDiscard}>Discard</button>
    </div>
  </form>;
}

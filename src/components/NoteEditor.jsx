import { useEffect, useRef } from "react";
import ArrowBackIcon from "@mui/icons-material/ArrowBack";
import DeleteOutlineIcon from "@mui/icons-material/DeleteOutline";
import MoreHorizIcon from "@mui/icons-material/MoreHoriz";
import SearchIcon from "@mui/icons-material/Search";
import PdfSources from "./PdfSources";
import { LoadingIndicator } from "./NotesLoading";
import FormattedNoteBody from "./FormattedNoteBody";
import RemindsMe from "./RemindsMe";
import { appendNoteText } from "../helpers/pdf-note.js";

export default function NoteEditor({
  draft, setDraft, dirty, saved, busy, mutation, error, deleteError,
  createUncertain, conflict, comparison, onCompare, onContinue,
  titleRef, bodyRef, onBack, onSave, onDelete, onTrace, active, recheckSession, notes = [], onOpenNote, remind = true,
}) {
  const isNew = !draft.noteId;
  const menu = useRef(null);
  useEffect(() => {
    const closeOutside = event => {
      if (menu.current && !menu.current.contains(event.target)) menu.current.open = false;
    };
    const closeOnEscape = event => {
      if (event.key !== "Escape" || !menu.current?.open) return;
      menu.current.open = false;
      menu.current.querySelector("summary").focus();
    };
    document.addEventListener("pointerdown", closeOutside);
    document.addEventListener("keydown", closeOnEscape);
    return () => {
      document.removeEventListener("pointerdown", closeOutside);
      document.removeEventListener("keydown", closeOnEscape);
    };
  }, []);
  const closeMenu = () => {
    menu.current.open = false;
    menu.current.querySelector("summary").focus();
  };
  const change = event => {
    const { name, value } = event.target;
    setDraft(previous => ({ ...previous, [name]: value }));
  };

  return <form className="bright-editor" aria-label={isNew ? "Create note" : "Edit note"} aria-busy={busy} onSubmit={onSave}>
    <div className="bright-editor-tools">
      <button type="button" className="bright-back bright-secondary" aria-label="Back to all notes" onClick={onBack} disabled={busy}>
        <ArrowBackIcon aria-hidden="true" />All notes
      </button>
      <div className="bright-save-tools">
        <span className={mutation === "Saving note" ? "bright-save-status notes-save-in-progress" : "bright-save-status"} role="status" aria-label="Save status">
          {mutation ? <><LoadingIndicator />{mutation}…</> : dirty ? "Unsaved changes" : saved ? "Saved" : ""}
        </span>
        <button type="submit" className="bright-primary" disabled={busy || conflict || !dirty}>
          {mutation === "Saving note" ? "Saving…" : "Save note"}
        </button>
      </div>
    </div>
    <div className="bright-sheet">
    <div className="bright-title-row">
      {isNew ? <>
        <label className="bright-visually-hidden" htmlFor="bright-note-title">Title</label>
        <input className="bright-title" id="bright-note-title" name="title" ref={titleRef} maxLength={120}
          value={draft.title} onChange={change} placeholder="Note title" readOnly={busy || createUncertain} />
      </> : <h2 className="bright-title" ref={titleRef} tabIndex={-1}>{draft.title}</h2>}
      {!isNew && <div className="bright-note-actions">
        {onTrace && <button type="button" className="bright-icon" disabled={busy}
          aria-label={"Find similar notes to " + draft.title} title="Find similar notes" onClick={onTrace}>
          <SearchIcon aria-hidden="true" />
        </button>}
        <details className="bright-note-menu" key={draft.noteId} ref={menu}>
          <summary aria-label="More note actions" title="More note actions"><MoreHorizIcon aria-hidden="true" /></summary>
          <div>
            <button className="bright-secondary bright-delete" type="button" disabled={busy} onClick={() => {
              closeMenu();
              onDelete();
            }}>
              <DeleteOutlineIcon aria-hidden="true" /><span>Delete note</span>
            </button>
          </div>
        </details>
      </div>}
    </div>
    {error && <p className="bright-editor-feedback bright-error" role="alert">{error}</p>}
    {deleteError && <p className="bright-editor-feedback bright-error" role="alert">{deleteError}</p>}
    {createUncertain && <p className="bright-editor-feedback" id="bright-retry-help">
      Try saving the same draft. It won’t make a second copy.
    </p>}
    {conflict && <div className="bright-editor-feedback">
      <button className="bright-secondary" type="button" onClick={onCompare} disabled={busy || comparison?.status === "loading"}>
        {comparison?.status === "loading" ? <><LoadingIndicator />Loading latest note…</> : "See the newer version"}
      </button>
      {comparison?.status === "error" && <p role="alert">The latest note could not be loaded. {comparison.message || "Try again."}</p>}
      {comparison?.status === "missing" && <p role="alert">This note is no longer available. Copy your draft before leaving.</p>}
    </div>}
    {comparison?.status === "ready" && <section className="bright-comparison" aria-label="Latest saved note">
      <h3>Latest saved note</h3>
      <p>{comparison.note.title}</p>
      <label className="bright-visually-hidden" htmlFor="bright-latest-content">Latest saved content</label>
      <textarea id="bright-latest-content" readOnly rows={4} value={comparison.note.content} />
      {conflict ? <>
        <p>Compare both versions. You can keep editing your draft and save when you’re ready.</p>
        <button type="button" className="bright-secondary" onClick={onContinue} disabled={busy}>Continue editing my draft</button>
      </> : <p role="status">Review both versions before saving.</p>}
    </section>}
    <PdfSources key={draft.noteId ?? "new"} draft={draft} active={active}
      locked={busy || conflict || createUncertain} bodyRef={bodyRef} recheckSession={recheckSession}
      onInsert={(text, title) => setDraft(previous => ({
        ...previous,
        title: !previous.noteId && !previous.title.trim() && title ? title : previous.title,
        content: appendNoteText(previous.content, text),
      }))} />
    <FormattedNoteBody key={"body-" + (draft.noteId ?? "new")} bodyRef={bodyRef} content={draft.content} formatting={draft.formatting}
      locked={Boolean(busy || conflict || createUncertain)} describedBy={createUncertain ? "bright-retry-help" : undefined}
      onChange={body => setDraft(previous => ({ ...previous, ...body }))} />
    </div>
    {remind && <RemindsMe key={draft.key} content={draft.content} notes={notes} noteId={draft.noteId} busy={busy} onOpen={onOpenNote} />}
  </form>;
}

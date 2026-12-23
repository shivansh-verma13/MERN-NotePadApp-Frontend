import { useEffect, useRef, useState } from "react";
import { editedParagraph, relatedNote, wordStem } from "../helpers/related-notes";

export default function RemindsMe({ content, notes, noteId, busy, onOpen }) {
  const [match, setMatch] = useState(null);
  const [hidden, setHidden] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const previous = useRef(content);
  const library = useRef({ notes, noteId });

  useEffect(() => {
    library.current = { notes, noteId };
  }, [notes, noteId]);

  // Only typing starts a search; opening or saving a note does not.
  useEffect(() => {
    if (previous.current === content) return;
    const paragraph = editedParagraph(previous.current, content);
    previous.current = content;
    const timer = setTimeout(() => {
      if (paragraph.trim().length < 40) return;
      setMatch(relatedNote(paragraph, library.current.notes, library.current.noteId));
    }, 1500);
    return () => clearTimeout(timer);
  }, [content]);

  const note = match && notes.find(item => item._id === match.id);
  if (hidden || !note) return null;

  return <aside className={"bright-reminds" + (expanded ? " bright-reminds--open" : "")} aria-label="This reminds me">
    <div className="bright-reminds-card">
      <h2>This reminds me<span className="bright-reminds-inline">: {note.title}</span></h2>
      <button type="button" className="bright-secondary bright-reminds-toggle" aria-expanded={expanded}
        onClick={() => setExpanded(value => !value)}>{expanded ? "Less" : "Show"}</button>
      <div className="bright-reminds-more">
        <p><strong>{note.title}</strong></p>
        <p>{match.line.split(/([\p{L}\p{M}\p{N}]+)/u).map((part, index) =>
          index % 2 && match.shared.has(wordStem(part)) ? <mark key={index}>{part}</mark> : part)}</p>
        <div>
          <button type="button" className="bright-secondary" disabled={busy} onClick={() => onOpen(note)}>Open</button>
          <button type="button" className="bright-secondary" onClick={() => setHidden(true)}>Hide</button>
        </div>
      </div>
    </div>
  </aside>;
}

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getAllUserNotes } from "../helpers/api-communicators";
import { anchorKey, findEvidence, paragraphs, sourceStatus } from "../helpers/evidence";
import ResearchConsent from "./ResearchConsent";
import "./ResearchFolio.css";

const unavailableMessages = {
  unavailable: "This source is no longer available.",
  changed: "This source changed. Refresh research sources and search again.",
  failed: "We couldn’t check this source. Try opening it again.",
};

function HighlightedQuote({ quote, highlights }) {
  let cursor = 0;
  return <>{highlights.map(({ start, end }) => {
    const before = quote.slice(cursor, start);
    cursor = end;
    return <span key={start}>{before}<mark>{quote.slice(start, end)}</mark></span>;
  })}{quote.slice(cursor)}</>;
}

export default function ResearchFolio({ notes, traceNote, active, recheckSession, pauseResearch }) {
  const [sourceId, setSourceId] = useState(traceNote?.id ?? "");
  const [paragraphIndex, setParagraphIndex] = useState("0");
  const [selectedText, setSelectedText] = useState("");
  const [selection, setSelection] = useState([]);
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState(null);
  const [pins, setPins] = useState([]);
  const [conclusion, setConclusion] = useState("");
  const [sourceView, setSourceView] = useState(null);
  const [refreshed, setRefreshed] = useState(null);
  const [refreshError, setRefreshError] = useState("");
  const [checkedSources, setCheckedSources] = useState(new Map());
  const [pending, setPending] = useState("");
  const request = useRef(null);
  const folioHeading = useRef(null);
  const resultsHeading = useRef(null);
  const sourceHeading = useRef(null);
  const library = refreshed?.base === notes ? refreshed.notes : notes;
  const noteMap = useMemo(() => new Map(library.map(note => [note._id, note])), [library]);
  const startingNote = noteMap.get(sourceId);
  const passages = useMemo(() => paragraphs(startingNote?.content ?? ""), [startingNote]);
  const comparedNotes = library.filter(note => note._id !== startingNote?._id);
  const selectedIds = selection.filter(id => noteMap.has(id) && id !== startingNote?._id);

  const cancelRead = useCallback(() => {
    request.current?.abort();
    request.current = null;
    setPending("");
  }, []);

  useEffect(() => () => request.current?.abort(), []);
  useEffect(() => {
    if (active) folioHeading.current?.focus();
  }, [active]);
  useEffect(() => {
    if (traceNote) {
      cancelRead();
      setSourceId(traceNote.id);
      setQuery("");
      setSourceView(null);
      setParagraphIndex("0");
      setSelectedText("");
      setSearch(null);
    }
  }, [cancelRead, traceNote]);
  useEffect(() => {
    if (active && sourceView) sourceHeading.current?.focus();
  }, [active, sourceView]);

  function chooseSource(id) {
    cancelRead();
    setSourceId(id);
    setSelection(ids => ids.filter(selected => selected !== id));
    setParagraphIndex("0");
    setSelectedText("");
    setSearch(null);
    setSourceView(null);
  }

  function submit(event) {
    event.preventDefault();
    const words = query.trim() || selectedText || passages[Number(paragraphIndex)]?.quote;
    if (!words?.trim() || !selectedIds.length) return;
    cancelRead();
    setSearch({
      question: query.trim(),
      startingPassage: startingNote ? {
        note: startingNote,
        quote: selectedText || passages[Number(paragraphIndex)]?.quote,
      } : null,
      matches: findEvidence(library, { sourceId: startingNote?._id, selectedIds, query: words }),
    });
    setSourceView(null);
  }

  function statusFor(anchor) {
    const status = sourceStatus(anchor, noteMap.get(anchor.noteId));
    if (status !== "current") return status;
    const previous = checkedSources.get(anchorKey(anchor));
    return previous === "changed" || previous === "unavailable" ? previous : status;
  }

  function togglePin(anchor) {
    const key = anchorKey(anchor);
    setPins(items => items.some(item => anchorKey(item) === key)
      ? items.filter(item => anchorKey(item) !== key)
      : items.length < 12 ? [...items, anchor] : items);
  }

  async function readSources(anchor) {
    if (request.current) return;
    const controller = new AbortController();
    const key = anchor ? anchorKey(anchor) : "refresh";
    request.current = controller;
    setPending(key);
    setSourceView(null);
    setRefreshError("");
    try {
      const { userNotes } = await getAllUserNotes(controller.signal);
      if (controller.signal.aborted) return;
      if (!Array.isArray(userNotes) || userNotes.some(note =>
        typeof note?._id !== "string" || typeof note.title !== "string" || typeof note.content !== "string"
      )) throw new Error("Invalid notes response.");
      // Keep live updates to the known owner snapshot. Newly created notes from other tabs
      // enter the workspace only after a fresh session and library load.
      const knownIds = new Set(notes.map(note => note._id));
      const knownNotes = userNotes.filter(note => knownIds.has(note._id));
      if (notes.length && userNotes.length && !knownNotes.length) {
        pauseResearch();
        return;
      }
      setRefreshed({ base: notes, notes: knownNotes });
      if (!anchor) {
        setSearch(null);
        setCheckedSources(new Map());
        setSelectedText("");
        setParagraphIndex("0");
        return;
      }
      const note = knownNotes.find(item => item._id === anchor.noteId);
      const status = sourceStatus(anchor, note);
      if (status === "current") setSourceView({ anchor, note });
      setCheckedSources(previous => new Map(previous).set(key, status));
    } catch (error) {
      if (controller.signal.aborted) return;
      if (error?.response?.status === 401) {
        setRefreshed({ base: notes, notes: [] });
        recheckSession();
        return;
      }
      if (anchor) setCheckedSources(previous => new Map(previous).set(key, "failed"));
      else setRefreshError("Research sources couldn’t be refreshed. Try again.");
    } finally {
      if (request.current === controller) {
        request.current = null;
        if (!controller.signal.aborted) setPending("");
      }
    }
  }

  function sourceAction(anchor, status) {
    const key = anchorKey(anchor);
    const checked = checkedSources.get(key);
    return <>
      {status === "current" && <button className="folio-link" type="button" disabled={Boolean(pending)}
        onClick={() => readSources(anchor)}>{pending === key ? "Checking source…" : checked === "failed" ? "Retry opening source" : "Open original"}</button>}
      {status !== "current" && <p className="folio-status" role="status">{unavailableMessages[status]}</p>}
      {checked === "failed" && status === "current" && <p role="alert">{unavailableMessages.failed}</p>}
    </>;
  }

  const startingSnapshot = search?.startingPassage;
  const currentStartingNote = startingSnapshot ? noteMap.get(startingSnapshot.note._id) : null;
  const startingQuote = currentStartingNote && currentStartingNote.content === startingSnapshot.note.content &&
    currentStartingNote.revision === startingSnapshot.note.revision ? startingSnapshot.quote : "";
  const verified = sourceView && statusFor(sourceView.anchor) === "current" ? sourceView : null;
  const visiblePinKeys = new Set(pins.map(anchorKey));
  const researchPins = pins.filter(pin => selectedIds.includes(pin.noteId) && statusFor(pin) === "current");

  return (
    <main className="research-folio" aria-labelledby="folio-heading">
      <div className="folio-title">
        <h1 id="folio-heading" tabIndex={-1} ref={folioHeading}>Research Folio</h1>
        <p>Find evidence in your saved notes and write your own conclusion.</p>
      </div>
      <div className="folio-tools">
        <details>
          <summary>{selectedIds.length} selected {selectedIds.length === 1 ? "note" : "notes"}</summary>
          <fieldset>
            <legend>Notes to search</legend>
            {comparedNotes.length === 0 && <p>Save a note in Notes to add it as a source.</p>}
            {comparedNotes.map(note => <label key={note._id}>
              <input type="checkbox" checked={selectedIds.includes(note._id)} onChange={event => {
                const checked = event.target.checked;
                cancelRead();
                setSelection(ids => checked ? [...ids, note._id] : ids.filter(id => id !== note._id));
                setSearch(null);
                setSourceView(null);
              }} />
              {note.title}
            </label>)}
          </fieldset>
        </details>
        <button type="button" className="folio-link" disabled={Boolean(pending)} onClick={() => readSources()}>
          {pending === "refresh" ? "Refreshing sources…" : "Refresh research sources"}
        </button>

      </div>
      {refreshError && <p role="alert">{refreshError}</p>}
      <div className="folio-grid">
        <form className="folio-query" aria-label="Find evidence" onSubmit={submit}>
          <label htmlFor="folio-starting-note">Starting note (optional)</label>
          <select id="folio-starting-note" value={startingNote?._id ?? ""} onChange={event => chooseSource(event.target.value)}>
            <option value="">No starting note</option>
            {library.map(note => <option value={note._id} key={note._id}>{note.title}</option>)}
          </select>
          {passages.length > 0 && <>
            <label htmlFor="folio-paragraph">Starting passage</label>
            <select id="folio-paragraph" value={paragraphIndex} onChange={event => {
              cancelRead();
              setParagraphIndex(event.target.value);
              setSelectedText("");
              setSearch(null);
              setSourceView(null);
            }}>
              {passages.map(({ start, quote }, index) => <option key={start} value={index}>
                {quote.trim().slice(0, 100)}{quote.trim().length > 100 ? "…" : ""}
              </option>)}
            </select>
            <label htmlFor="folio-passage-text">Saved passage (select text to narrow the search)</label>
            <textarea key={startingNote._id + ":" + paragraphIndex} id="folio-passage-text" readOnly rows={3}
              value={passages[Number(paragraphIndex)]?.quote ?? ""}
              onSelect={event => {
                const field = event.currentTarget;
                setSelectedText(field.value.slice(field.selectionStart, field.selectionEnd).trim());
              }} />
          </>}
          <label htmlFor="folio-question">Question or keywords</label>
          <input id="folio-question" value={query} maxLength={400} onChange={event => setQuery(event.target.value)}
            placeholder="What did we decide about the pilot?" />
          <button type="submit" className="folio-primary"
            disabled={!selectedIds.length || !(query.trim() || passages.length)}>Find passages</button>
          {!selectedIds.length && <p>Select at least one note to search.</p>}
        </form>
        <section className="folio-sources" aria-labelledby="folio-sources-heading">
          <h2 id="folio-sources-heading" tabIndex={-1} ref={resultsHeading}>Sources</h2>
          <div role="status" aria-live="polite">
            {!search ? "Matched passages will appear here." : search.matches.length ? (
              <p>{search.matches.length} {search.matches.length === 1 ? "passage" : "passages"} found by keyword</p>
            ) : "No passages shared those keywords. Try another term or change the selected notes."}
          </div>
          {search?.question && <p className="folio-search-question">{search.question}</p>}
          {startingQuote &&
            <p className="folio-starting-quote"><strong>Starting passage:</strong> {startingQuote.slice(0, 360)}</p>}
          {!!search?.matches.length && <ol className="folio-results">
            {search.matches.map(anchor => {
              const key = anchorKey(anchor);
              const status = statusFor(anchor);
              const pinned = visiblePinKeys.has(key);
              return <li key={key}>
                <h3>{status === "unavailable" ? "Unavailable source" : anchor.title}</h3>
                {status === "current" && <>
                  <blockquote><HighlightedQuote {...anchor} /></blockquote>
                  <p className="folio-status">Matched words: {anchor.terms.join(", ")}</p>
                  <button type="button" className="folio-link" onClick={() => togglePin(anchor)}
                    disabled={!pinned && pins.length >= 12}>{pinned ? "Unpin quote" : "Pin quote"}</button>
                </>}
                {sourceAction(anchor, status)}
              </li>;
            })}
          </ol>}
        </section>
        {verified && <section className="folio-original" aria-labelledby="folio-original-heading">
          <h2 tabIndex={-1} ref={sourceHeading} id="folio-original-heading">{verified.note.title}</h2>
          <p className="folio-status">Original saved note</p>
          <div className="folio-original-text">{verified.note.content.slice(0, verified.anchor.start)}
            <mark>{verified.anchor.quote}</mark>{verified.note.content.slice(verified.anchor.end)}</div>
          <button className="folio-link" type="button" onClick={() => {
            setSourceView(null);
            resultsHeading.current?.focus();
          }}>Close original</button>
        </section>}
        <section className="folio-brief" aria-labelledby="folio-brief-heading">
          <h2 id="folio-brief-heading">Your conclusion</h2>
          <label htmlFor="folio-conclusion">Private draft · this session only</label>
          <textarea id="folio-conclusion" rows={4} maxLength={20000} value={conclusion}
            onChange={event => setConclusion(event.target.value)} placeholder="Write what the evidence supports and what remains open." />
          <h3>Pinned quotes <span className="folio-status">(session only)</span></h3>
          {!pins.length && <p>Pin passages you want to compare.</p>}
          {pins.length === 12 && <p>Unpin a quote before adding another.</p>}
          <ul className="folio-pins">{pins.map(anchor => {
            const status = statusFor(anchor);
            return <li key={anchorKey(anchor)}>
              <strong>{status === "unavailable" ? "Unavailable source" : anchor.title}</strong>
              {status === "current" && <blockquote>{anchor.quote}</blockquote>}
              {sourceAction(anchor, status)}
              <button className="folio-link" type="button" onClick={() => togglePin(anchor)}>Remove pin</button>
            </li>;
          })}</ul>
          {active && <ResearchConsent question={query.trim()} pins={researchPins} recheckSession={recheckSession}
            contextKey={JSON.stringify([query, sourceId, selectedIds, researchPins.map(anchorKey)])}
            sourceAction={anchor => sourceAction(anchor, statusFor(anchor))} />}
        </section>
      </div>
    </main>
  );
}

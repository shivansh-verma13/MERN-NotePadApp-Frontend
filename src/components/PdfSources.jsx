import { useEffect, useId, useRef, useState } from "react";
import ResearchConsent, { useResearchMode } from "./ResearchConsent";
import { anchorKey } from "../helpers/evidence.js";
import { importPdf } from "../helpers/pdf-import.js";
import { appendNoteText, MAX_NOTE_LENGTH, pdfPagesForNote, savedPdfContext, savedPdfPassages, SUMMARY_QUESTION } from "../helpers/pdf-note.js";
import "./PdfSources.css";

function SummaryDraft({ result, sourceFor, onInsert }) {
  const lines = result.items.flatMap(item => item.accounts.flatMap(account => account.citations.map(citation => {
    const source = sourceFor(citation);
    return source ? `• ${citation.quote} [${source.title}]` : "";
  }))).filter(Boolean);
  const [summary, setSummary] = useState(() => [...new Set(lines)].join("\n"));
  return <div className="pdf-summary-draft">
    <label htmlFor="pdf-summary">Edit the suggested summary</label>
    <textarea id="pdf-summary" value={summary} rows={5} maxLength={5000}
      onChange={event => setSummary(event.target.value)} />
    <button className="folio-primary" type="button" disabled={!summary.trim()}
      onClick={() => onInsert("Summary\n" + summary.trim())}>Add summary to note</button>
  </div>;
}

export default function PdfSources({ draft, active, locked, onInsert, bodyRef, recheckSession }) {
  const [document, setDocument] = useState(null);
  const [selection, setSelection] = useState([]);
  const [progress, setProgress] = useState(null);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [dragging, setDragging] = useState(false);
  const [expandedOverride, setExpandedOverride] = useState(null);
  const triggerRef = useRef(null);
  const triggerId = useId();
  const panelId = useId();
  const pending = useRef(null);
  const saved = savedPdfPassages(draft);
  const expanded = expandedOverride ?? (saved.length > 0);
  const mode = useResearchMode(active && saved.length > 0, recheckSession, "summary");

  function cancelImport() {
    pending.current?.abort();
    pending.current = null;
    setProgress(null);
  }

  useEffect(() => {
    if (!active) pending.current?.abort();
    return () => { pending.current?.abort(); };
  }, [active]);

  async function choose(file) {
    if (!file || locked) return;
    cancelImport();
    setDocument(null);
    setError("");
    setMessage("");
    setSelection([]);
    const controller = new AbortController();
    pending.current = controller;
    setProgress("Opening PDF…");
    try {
      const source = await importPdf(file, {
        signal: controller.signal,
        onProgress({ pageNumber, pageCount }) {
          if (!controller.signal.aborted) setProgress(`Reading page ${pageNumber} of ${pageCount}…`);
        },
      });
      if (!controller.signal.aborted) {
        setDocument(source);
        const first = source.pages.find(page => page.text.trim());
        setSelection(first ? [first.number] : []);
      }
    } catch (failure) {
      if (!controller.signal.aborted) setError(failure?.message || "Couldn’t read this PDF. Try another file.");
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setProgress(null);
      }
    }
  }

  function insert(text, status, title) {
    if (locked) return false;
    if (appendNoteText(draft.content, text).length > MAX_NOTE_LENGTH) {
      setError("This would make the note too long. Choose fewer pages or start a new note.");
      return false;
    }
    onInsert(text, title);
    setError("");
    setMessage(status);
    return true;
  }

  function addPages() {
    const pages = document?.pages.filter(page => selection.includes(page.number)) ?? [];
    if (pages.length && insert(pdfPagesForNote(document.name, pages),
      "Text added to your draft. Save the note to summarize it.", document.name.replace(/\.pdf$/i, "").trim().slice(0, 120))) {
      setSelection([]);
    }
  }

  function goToSource(citation) {
    const field = bodyRef.current;
    if (!field || field.value.slice(citation.start, citation.end) !== citation.quote) return;
    field.focus();
    field.setSelectionRange(citation.start, citation.end);
  }

  function closePanel() {
    setExpandedOverride(false);
    triggerRef.current?.focus();
  }

  return <div className="pdf-sources" data-expanded={expanded}>
    <button type="button" className="pdf-sources-trigger" id={triggerId} ref={triggerRef}
      aria-expanded={expanded} aria-controls={panelId} onClick={() => setExpandedOverride(!expanded)}>
      <span className="pdf-sources-caret" aria-hidden="true" />Add from a PDF
    </button>
    <section className="pdf-sources-body" id={panelId} aria-labelledby={triggerId} hidden={!expanded}>
      <div className="pdf-sources-panel-header">
        <button type="button" className="bright-secondary" onClick={closePanel}>Close PDF panel</button>
      </div>
      <div className={dragging ? "pdf-drop pdf-drop--over" : "pdf-drop"}
        onDragOver={event => { event.preventDefault(); if (!locked) setDragging(true); }}
        onDragLeave={() => setDragging(false)}
        onDrop={event => {
          event.preventDefault();
          setDragging(false);
          void choose(event.dataTransfer.files[0]);
        }}>
        <span>Drop a PDF here</span>
        <label className="bright-secondary pdf-picker">
          Choose PDF
          <input type="file" className="bright-visually-hidden" accept=".pdf,application/pdf"
            disabled={locked} onChange={event => {
              const file = event.target.files[0];
              event.target.value = "";
              void choose(file);
            }} />
        </label>
      </div>
      <p className="pdf-help">The file stays on this device. Notes saves only the text you add.</p>
      {progress && <div className="pdf-progress">
        <p role="status">{progress}</p>
        <button type="button" className="bright-secondary" onClick={cancelImport}>Cancel import</button>
      </div>}
      {error && <p role="alert" className="bright-error">{error}</p>}
      {message && <p role="status">{message}</p>}
      {document && <fieldset>
        <legend>{document.name}</legend>
        <div className="pdf-page-choices">
          {document.pages.map(page => <div className="pdf-page" key={page.number}>
            <label>
              <input type="checkbox" disabled={locked} checked={selection.includes(page.number)}
                onChange={event => {
                  const { checked } = event.target;
                  setSelection(previous => checked ? [...previous, page.number] : previous.filter(number => number !== page.number));
                }} />
              Add page {page.number}
            </label>
            <details>
              <summary>Read page {page.number}</summary>
              <p className="pdf-page-text">{page.text}</p>
            </details>
          </div>)}
        </div>
        <button type="button" className="bright-primary" disabled={locked || !selection.length} onClick={addPages}>Add selected text</button>
      </fieldset>}
      {mode === false && active && !locked && saved.length > 0 && <ResearchConsent
        mode={mode} intent="summary" question={SUMMARY_QUESTION} pins={saved}
        contextKey={savedPdfContext(saved)} initialKeys={saved.slice(0, 4).map(anchorKey)} recheckSession={recheckSession}
        sourceAction={citation => <button type="button" className="folio-link" onClick={() => goToSource(citation)}>Go to source line</button>}
        renderSummary={(result, sourceFor) => <SummaryDraft result={result} sourceFor={sourceFor}
          onInsert={text => insert(text, "Summary added to your draft. Save the note to keep it.")} />} />}
    </section>
  </div>;
}

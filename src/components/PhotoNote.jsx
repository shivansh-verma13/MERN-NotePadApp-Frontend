import { useEffect, useRef, useState } from "react";
import { ConsentCard, Working } from "./MarginParts";
import CaptureSave from "./CaptureSave";
import { readNotePhoto } from "../helpers/api-communicators";
import { resetTime } from "../helpers/margin";
import { shrinkPhoto } from "../helpers/photo";
import { useMarginRequest } from "../helpers/use-margin";

function readUnsure(text, unsure) {
  let at = 0;
  return (Array.isArray(unsure) ? unsure : []).filter(range => {
    const fine = Number.isInteger(range?.start) && Number.isInteger(range.end) && range.start >= at && range.end > range.start && range.end <= text.length;
    if (fine) at = range.end;
    return fine;
  });
}

/** The read text with doubtful words underlined; pressing one selects it for fixing. */
function ReadText({ text, unsure, onFix }) {
  const parts = [];
  let at = 0;
  for (const range of unsure) {
    parts.push(text.slice(at, range.start));
    const word = text.slice(range.start, range.end);
    parts.push(<button key={range.start} type="button" className="margin-unsure" aria-label={"Check the word " + word}
      onClick={() => onFix(range)}>{word}</button>);
    at = range.end;
  }
  parts.push(text.slice(at));
  return <div className="margin-read">{parts}</div>;
}

export default function PhotoNote({ margin, active, busy, onSave, onClose, onDirtyChange }) {
  const heading = useRef(null);
  const request = useMarginRequest();
  const [photo, setPhoto] = useState("");
  const [draft, setDraft] = useState(null);
  const [unsure, setUnsure] = useState([]);
  const [editing, setEditing] = useState(null);
  const [problem, setProblem] = useState("");
  const [preparing, setPreparing] = useState(false);
  const textarea = useRef(null);
  const turn = useRef(0);
  const feature = margin.features.photo;
  const dirty = Boolean(draft || preparing || request.pending);
  const usedUp = feature.used >= feature.limit;

  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);
  useEffect(() => { if (active) heading.current?.focus(); }, [active]);
  useEffect(() => () => { if (photo) URL.revokeObjectURL(photo); }, [photo]);
  useEffect(() => {
    if (!editing) return;
    textarea.current?.focus();
    textarea.current?.setSelectionRange(editing.start, editing.end);
  }, [editing]);

  function reset() {
    turn.current += 1;
    request.cancel();
    setPreparing(false);
    setPhoto("");
    setDraft(null);
    setEditing(null);
    setProblem("");
  }

  async function choose(event) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    reset();
    const mine = turn.current;
    setPreparing(true);
    let small;
    try {
      small = await shrinkPhoto(file);
    } catch {
      if (turn.current !== mine) return;
      setPreparing(false);
      return setProblem("That picture couldn’t be opened. Try a JPEG or PNG photo.");
    }
    if (turn.current !== mine) return;
    setPreparing(false);
    setPhoto(URL.createObjectURL(small));
    const result = await request.run(signal => readNotePhoto(small, signal));
    if (!result) return;
    const { data, failure } = result;
    if (failure) {
      margin.fail(failure);
      if (failure.kind === "used-up") margin.patch("photo", { used: feature.limit });
      return setProblem(failure.message);
    }
    if (data?.status !== "read" || typeof data.title !== "string" || typeof data.text !== "string") {
      return setProblem("I couldn’t make out any writing. Try a sharper, well lit photo.");
    }
    margin.patch("photo", { used: feature.used + 1 });
    setUnsure(readUnsure(data.text, data.unsure));
    setDraft({ title: data.title, content: data.text });
  }

  function discard() {
    reset();
    onClose();
  }

  const picker = label => <label className="bright-secondary margin-outline margin-file">
    {label}
    <input type="file" accept="image/*" className="bright-visually-hidden" onChange={choose} />
  </label>;

  return <div className="margin-page" hidden={!active}>
    <header><h1 tabIndex={-1} ref={heading}>Add from a photo</h1><p className="margin-muted">Check the words before saving</p></header>
    {!feature.on ? <ConsentCard feature="photo" margin={margin} title="Before your first photo" turnOn="Turn on photo reading" decline="Not now" onDecline={onClose} />
      : <div className={photo ? "margin-split" : "margin-single"}>
        <section className="margin-photo" aria-label="Your photo">
          {photo && <img src={photo} alt="The page you chose" />}
          {usedUp && !draft ? <p>Today’s free photos are used up. They come back {resetTime(margin.resetsAt)}.</p>
            : !preparing && !request.pending && <div className="margin-row">{picker(photo ? "Choose another" : "Choose a photo")}</div>}
          {(preparing || request.pending) && <Working waking={request.waking}>Reading your photo…</Working>}
          {problem && <p className="bright-error" role="alert">{problem}</p>}
          {!draft && <button type="button" className="bright-secondary" onClick={discard}>Cancel</button>}
        </section>
        {draft && <CaptureSave draft={draft} setDraft={setDraft} busy={busy} onSave={onSave} onDiscard={discard}
          body={<>
            <p className="margin-muted" role="status">Check every word against your photo.{unsure.length > 0 && !editing && " Underlined words are ones to look at twice; tap to fix."}</p>
            {editing || !unsure.length ? <>
              <label className="bright-visually-hidden" htmlFor="margin-content">Content</label>
              <textarea id="margin-content" className="margin-content" ref={textarea} rows={12} maxLength={20000} value={draft.content}
                onChange={event => setDraft({ ...draft, content: event.target.value })} />
            </> : <>
              <ReadText text={draft.content} unsure={unsure} onFix={setEditing} />
              <button type="button" className="margin-link" onClick={() => setEditing({ start: 0, end: 0 })}>Edit the text</button>
            </>}
          </>} />}
      </div>}
    <p className="margin-foot">Margin reads the photo. Notes doesn’t keep it afterwards.</p>
  </div>;
}

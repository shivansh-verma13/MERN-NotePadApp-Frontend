import { useEffect, useRef, useState } from "react";
import { clock, ConsentCard, Orb, Working } from "./MarginParts";
import CaptureSave from "./CaptureSave";
import { tidyWords } from "../helpers/api-communicators";
import { titleFromWords } from "../helpers/margin";
import { useDictation, useMarginRequest } from "../helpers/use-margin";

const MAX_TIDY = 6000;

export default function SpeakNote({ margin, active, busy, onSave, onClose, onDirtyChange }) {
  const orb = useRef(null);
  const heading = useRef(null);
  const dictation = useDictation(orb);
  const request = useMarginRequest();
  const [words, setWords] = useState("");
  const [tidy, setTidy] = useState(null);
  const [draft, setDraft] = useState(null);
  const [exact, setExact] = useState(true);
  const [note, setNote] = useState("");
  const [asking, setAsking] = useState(false);
  const { stop, listening, ended, text } = dictation;
  const dirty = Boolean(draft || words || text || request.pending);
  const wordsDraft = value => ({ title: titleFromWords(value), content: value });

  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);
  useEffect(() => { if (active) heading.current?.focus(); }, [active]);

  // Leaving the screen stops the microphone but keeps what was heard.
  useEffect(() => {
    if (!active && listening) stop().then(heard => {
      if (!heard) return;
      setWords(heard);
      setDraft(wordsDraft(heard));
    });
  }, [active, listening, stop]);

  // The browser can also end listening by itself, for example after a long silence.
  useEffect(() => {
    if (ended && text && !words) {
      setWords(text);
      setDraft(wordsDraft(text));
    }
  }, [ended, text, words]);

  function keepExact(message = "") {
    request.cancel();
    setAsking(false);
    setExact(true);
    setNote(message);
    setDraft(wordsDraft(words));
  }

  async function tidyUp(heard) {
    setAsking(false);
    setNote("");
    if (heard.length > MAX_TIDY) {
      setNote("That was too long to tidy, so here are your exact words.");
      return setDraft(wordsDraft(heard));
    }
    const result = await request.run(signal => tidyWords(heard, signal));
    if (!result) return;
    const { data, failure } = result;
    if (data?.status === "tidied" && typeof data.title === "string" && typeof data.body === "string") {
      const tidied = { title: data.title, content: data.body };
      setTidy(tidied);
      setExact(false);
      return setDraft(tidied);
    }
    if (failure) margin.fail(failure);
    setExact(true);
    setNote(failure ? failure.message + " Here are your exact words." : "Margin left your words as they were.");
    setDraft(wordsDraft(heard));
  }

  async function finish() {
    const heard = await stop();
    if (!heard) return;
    setWords(heard);
    if (margin.features.tidy.on) tidyUp(heard);
    else setAsking(true);
  }

  function discard() {
    dictation.cancel();
    request.cancel();
    onClose();
  }

  const idle = !listening && !words && !draft;
  return <div className={"margin-page margin-voice-page" + (draft ? " margin-voice-page--review" : "")} hidden={!active}>
    <header><h1 tabIndex={-1} ref={heading}>Speak a note</h1></header>
    <div className={draft ? "margin-split" : "margin-single"}>
      <div className="margin-voice">
        <div className="margin-voice-orb">
          <Orb ref={orb} mode={listening ? "listening" : request.pending ? "think" : "idle"}
            label="Start speaking" onClick={idle ? dictation.start : undefined} />
        </div>
        <div className="margin-voice-words">
          <p className="margin-state" role="status">{listening ? <>Listening<span aria-hidden="true"> · {clock(dictation.seconds)}</span></>
            : idle ? "Tap the microphone and start talking" : request.pending ? "" : "Stopped listening"}</p>
          {request.pending && <Working waking={request.waking}>Tidying your words…</Working>}
          <p className="margin-said">{listening ? text : words}</p>
          {dictation.error && !listening && <p className="bright-error" role="alert">{dictation.error}</p>}
        </div>
        {!draft && <div className="margin-voice-actions">
          {listening && <button type="button" className="bright-primary" onClick={finish}>Stop and tidy</button>}
          {request.pending && <button type="button" className="bright-secondary margin-outline" onClick={() => keepExact()}>Keep my exact words</button>}
          <button type="button" className="bright-secondary margin-outline" onClick={discard}>Cancel</button>
        </div>}
      </div>
      {draft && <CaptureSave draft={draft} setDraft={setDraft} busy={busy} onSave={onSave} onDiscard={discard}>
        {note && <p className="margin-muted" role="status">{note}</p>}
        {tidy && <button type="button" className="bright-secondary margin-outline" onClick={() => {
          if (exact) {
            setExact(false);
            setDraft(tidy);
          } else keepExact();
        }}>{exact ? "Use the tidy version" : "Keep my exact words"}</button>}
      </CaptureSave>}
    </div>
    {asking && !draft && <ConsentCard feature="tidy" margin={margin} title="Tidy what you say" turnOn="Turn on tidying"
      decline="Keep my exact words" onDecline={() => keepExact()} onAccept={() => tidyUp(words)} />}
    <p className="margin-foot">Your browser turns speech into text, and may use an online service to do it. If you choose to, Margin then tidies the words.</p>
  </div>;
}

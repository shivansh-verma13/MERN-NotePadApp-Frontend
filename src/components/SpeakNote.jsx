import { useEffect, useRef, useState } from "react";
import { clock, ConsentCard, Orb, Working } from "./MarginParts";
import CaptureSave from "./CaptureSave";
import { tidyWords, transcribeAudio } from "../helpers/api-communicators";
import { titleFromWords } from "../helpers/margin";
import { canRecord, MAX_NOTE_SECONDS, sharesMicrophone, startRecording, toPieces } from "../helpers/recorder";
import { useDictation, useMarginRequest, usePreference } from "../helpers/use-margin";

const MAX_TIDY = 6000;
const BROWSER_WORDS = "Margin couldn’t write that out, so these are your browser’s words.";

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
  // idle (also browser-only listening), recording, writing or failed.
  const [phase, setPhase] = useState("idle");
  const stage = useRef("idle");
  const [seconds, setSeconds] = useState(0);
  const [problem, setProblem] = useState("");
  const take = useRef(null);
  // The recording being written out, kept so that nothing is lost if that fails.
  const job = useRef(null);
  // False once this screen is gone, for example after logging out: nothing may be sent then.
  const alive = useRef(false);
  const [offer, setOffer] = usePreference("notes.dictate-offer");
  const { stop, listening, ended, text } = dictation;
  const recording = phase === "recording";
  const dirty = Boolean(draft || words || text || request.pending || phase !== "idle");
  const wordsDraft = value => ({ title: titleFromWords(value), content: value });

  // A server without better dictation says nothing about it.
  const dictate = margin.features.dictate;
  const offered = Boolean(dictate) && canRecord();
  const better = offered && dictate.on && dictate.used < dictate.limit;

  function move(next) {
    stage.current = next;
    setPhase(next);
  }

  useEffect(() => { onDirtyChange(dirty); }, [dirty, onDirtyChange]);
  useEffect(() => () => onDirtyChange(false), [onDirtyChange]);
  useEffect(() => { if (active) heading.current?.focus(); }, [active]);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      job.current = null;
      take.current?.cancel();
    };
  }, []);

  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => setSeconds(value => value + 1), 1000);
    return () => clearInterval(timer);
  }, [recording]);

  useEffect(() => { if (recording && seconds >= MAX_NOTE_SECONDS) finish(); });

  // Leaving the screen stops the microphone but keeps what was heard.
  useEffect(() => {
    if (!active && stage.current === "recording") finish({ tidyAfter: false });
    else if (!active && listening && stage.current === "idle") stop().then(heard => {
      if (!heard) return;
      setWords(heard);
      setDraft(wordsDraft(heard));
    });
  }, [active, listening, stop]); // eslint-disable-line react-hooks/exhaustive-deps

  // The browser can also end listening by itself, for example after a long silence.
  useEffect(() => {
    if (ended && text && !words && stage.current === "idle") {
      setWords(text);
      setDraft(wordsDraft(text));
    }
  }, [ended, text, words, phase]);

  function keepExact(message = "") {
    request.cancel();
    setAsking(false);
    setExact(true);
    setNote(message);
    setDraft(wordsDraft(words));
  }

  async function tidyUp(heard, before = "") {
    setAsking(false);
    setNote(before);
    const add = message => [before, message].filter(Boolean).join(" ");
    if (heard.length > MAX_TIDY) {
      setNote(add("That was too long to tidy, so here are your exact words."));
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
    setNote(add(failure ? failure.message + " Here are your exact words." : "Margin left your words as they were."));
    setDraft(wordsDraft(heard));
  }

  function accept(heard, { message = "", tidyAfter = true } = {}) {
    job.current = null;
    move("idle");
    setWords(heard);
    setNote(message);
    if (!tidyAfter) return setDraft(wordsDraft(heard));
    if (margin.features.tidy.on) tidyUp(heard, message);
    else setAsking(true);
  }

  async function writeOut() {
    const current = job.current;
    const { heard, tidyAfter } = current;
    move("writing");
    setProblem("");
    let used = dictate.used;
    const result = current.recording ? await request.run(async signal => {
      current.pieces ??= await toPieces(current.recording);
      // Pieces already written out are not sent again.
      while (current.parts.length < current.pieces.length) {
        const data = await transcribeAudio(current.pieces[current.parts.length], signal);
        if (data?.status !== "heard" || typeof data.text !== "string") throw new Error("Unexpected reply");
        current.parts.push(data.text);
        if (Number.isInteger(data.used)) used = data.used;
      }
      return current.parts.join(" ").replace(/\s+/g, " ").trim();
    }) : { data: "" };
    // Cancelled, or the person chose the browser's words.
    if (!result || job.current !== current) return;
    const { data, failure } = result;
    margin.patch("dictate", { used: failure?.kind === "used-up" ? dictate.limit : used });
    if (failure) margin.fail(failure);
    if (data) return accept(data, { tidyAfter });
    if (heard) return accept(heard, { message: BROWSER_WORDS, tidyAfter });
    setProblem(failure ? "Margin couldn’t write that out. " + failure.message : "I didn’t hear anything. Try again, a little closer to the microphone.");
    if (failure) return move("failed");
    job.current = null;
    move("idle");
  }

  function start() {
    setProblem("");
    setNote("");
    if (!better) return dictation.start();
    const preview = sharesMicrophone();
    const mine = startRecording();
    mine.preview = preview;
    take.current = mine;
    setSeconds(0);
    move("recording");
    if (preview) dictation.start();
    mine.started.catch(() => {
      if (take.current !== mine) return;
      take.current = null;
      move("idle");
      setNote("Margin couldn’t record, so your browser is writing this down.");
      if (!preview) dictation.start();
    });
  }

  async function finish({ tidyAfter = true } = {}) {
    if (stage.current === "idle") {
      const heard = await stop();
      if (!heard || !alive.current) return;
      return accept(heard, { tidyAfter });
    }
    const mine = take.current;
    if (!mine) return;
    take.current = null;
    move("writing");
    const current = { parts: [], heard: "", tidyAfter };
    job.current = current;
    const [heard, sound] = await Promise.all([mine.preview ? stop() : "", mine.stop()]);
    if (job.current !== current) return;
    Object.assign(current, { heard, recording: sound });
    writeOut();
  }

  function keepBrowserWords() {
    request.cancel();
    accept(job.current.heard);
  }

  // The first parts of a long recording are worth keeping when the rest cannot be written.
  function keepWritten() {
    accept(job.current.parts.join(" ").replace(/\s+/g, " ").trim(),
      { message: "Only the first part of your recording could be written out." });
  }

  function discard() {
    dictation.cancel();
    take.current?.cancel();
    take.current = null;
    job.current = null;
    request.cancel();
    onClose();
  }

  const recorded = phase !== "idle";
  const hearing = recording || (listening && !recorded);
  const idle = !listening && !words && !draft && !recorded;
  const state = recording ? <>Listening<span aria-hidden="true"> · {clock(seconds)} of {clock(MAX_NOTE_SECONDS)}</span></>
    : hearing ? <>Listening<span aria-hidden="true"> · {clock(dictation.seconds)}</span></>
      : idle ? "Tap the microphone and start talking" : request.pending || recorded ? "" : "Stopped listening";

  return <div className={"margin-page margin-voice-page" + (draft ? " margin-voice-page--review" : "")} hidden={!active}>
    <header><h1 tabIndex={-1} ref={heading}>Speak a note</h1></header>
    <div className={draft ? "margin-split" : "margin-single"}>
      <div className="margin-voice">
        <div className="margin-voice-orb">
          <Orb ref={orb} mode={hearing ? "listening" : request.pending || phase === "writing" ? "think" : "idle"}
            label="Start speaking" onClick={idle ? start : undefined} />
        </div>
        <div className="margin-voice-words">
          <p className="margin-state" role="status">{state}</p>
          {recording && !sharesMicrophone() && <p className="margin-muted">Your words appear when you stop.</p>}
          {phase === "writing" && <Working waking={request.waking}>Writing out your words…</Working>}
          {request.pending && phase !== "writing" && <Working waking={request.waking}>Tidying your words…</Working>}
          <p className="margin-said">{hearing || recorded ? text : words}</p>
          {note && !draft && <p className="margin-muted" role="status">{note}</p>}
          {idle && offered && dictate.on && !better && <p className="margin-muted">Today’s better dictation is used up, so your browser writes it down.</p>}
          {problem && <p className="bright-error" role="alert">{problem}</p>}
          {dictation.error && !hearing && !recorded && !problem && !job.current && <p className="bright-error" role="alert">{dictation.error}</p>}
        </div>
        {!draft && <div className="margin-voice-actions">
          {hearing && <button type="button" className="bright-primary" onClick={() => finish()}>Stop and tidy</button>}
          {phase === "failed" && <button type="button" className="bright-primary" onClick={writeOut}>Try again</button>}
          {phase === "failed" && job.current?.parts.length > 0 && <button type="button" className="bright-secondary margin-outline"
            onClick={keepWritten}>Keep what was written</button>}
          {phase === "writing" && job.current?.heard && <button type="button" className="bright-secondary margin-outline"
            onClick={keepBrowserWords}>Use my browser’s words</button>}
          {request.pending && phase === "idle" && <button type="button" className="bright-secondary margin-outline" onClick={() => keepExact()}>Keep my exact words</button>}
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
      decline="Keep my exact words" onDecline={() => keepExact(note)} onAccept={() => tidyUp(words, note)} />}
    {idle && offered && !dictate.on && offer && <ConsentCard feature="dictate" margin={margin} title="Want your words written more accurately?"
      turnOn="Use better dictation" decline="Not now" onDecline={() => setOffer(false)} />}
    <p className="margin-foot">{offered && dictate.on
      ? "Margin records you as you talk and sends the recording securely to be written out. Your browser may also use an online service to show the words. Up to three minutes at a time."
      : "Your browser turns speech into text, and may use an online service to do it. If you choose to, Margin then tidies the words."}</p>
  </div>;
}

import { useEffect, useRef, useState } from "react";
import { Nearby, spokenParts, UsedUp } from "./MarginAnswer";
import { clock, Orb, Working } from "./MarginParts";
import { useDictation } from "../helpers/use-margin";

/** Ask by voice: listening, looking, then an answer on screen and aloud. */
export default function AskOutLoud({ send, cancel, waking, voice, readAloud, notes, usedUp, resetsAt, onOpen, onSearch, onClose }) {
  const orb = useRef(null);
  const heading = useRef(null);
  const turn = useRef(0);
  const [stage, setStage] = useState("listening");
  const [question, setQuestion] = useState("");
  const [entry, setEntry] = useState(null);
  const dictation = useDictation(orb);
  const { start, cancel: stopListening } = dictation;

  useEffect(() => {
    heading.current?.focus();
    start();
    const turns = turn;
    return () => {
      turns.current += 1;
      stopListening();
    };
  }, [start, stopListening]);

  async function done() {
    const mine = ++turn.current;
    const heard = (await dictation.stop()).slice(0, 500);
    if (turn.current !== mine) return;
    if (!heard) return setStage("unheard");
    setQuestion(heard);
    setStage("looking");
    const reply = await send(heard);
    if (turn.current !== mine) return;
    if (!reply) return onClose();
    setEntry(reply);
    setStage("answering");
    if (readAloud && reply.status !== "error") voice.speak(reply.id, spokenParts(reply));
  }

  function again() {
    turn.current += 1;
    cancel();
    voice.stop();
    setEntry(null);
    setQuestion("");
    setStage("listening");
    start();
  }

  const speaking = entry && voice.speaking === entry.id;
  const failed = stage === "listening" && !dictation.listening && dictation.error;
  const answered = stage === "answering" && entry.status === "answered";
  const source = answered ? entry.sources[0] : null;
  const label = failed || stage === "unheard" ? "Not listening"
    : stage === "listening" ? dictation.ended ? "Stopped listening" : "Listening"
      : stage === "looking" ? "Looking through your notes" : "Margin is answering";

  return <div className="margin-page margin-voice-page">
    <header><h1 tabIndex={-1} ref={heading}>Ask out loud</h1><p className="margin-muted">Searches all your notes</p></header>
    <div className="margin-voice">
      <div className="margin-voice-orb">
        <Orb ref={orb} mode={stage === "listening" ? failed ? "idle" : "listening" : stage === "looking" ? "think" : speaking ? "speak" : "idle"} />
      </div>
      <div className="margin-voice-words">
        <p className="margin-state" role="status">{label}{stage === "listening" && dictation.listening && <span aria-hidden="true"> · {clock(dictation.seconds)}</span>}</p>
        {stage === "listening" && <p className="margin-said">{dictation.text}</p>}
        {stage === "looking" && <><p className="margin-said">{question}</p>{waking && <Working waking />}</>}
        {(failed || stage === "unheard") && <p className="bright-error" role="alert">{dictation.error || "I didn’t catch that."}</p>}
        {stage === "answering" && <div className="margin-said margin-said--big" aria-live="polite">
          <p className="margin-muted">You asked: {question}</p>
          {entry.status === "error" && !usedUp && <p className="bright-error" role="alert">{entry.error}</p>}
          {entry.status === "not-found" && <Nearby nearby={entry.nearby} notes={notes} onOpen={onOpen} />}
          {answered && <>
            {entry.sentences.map((sentence, index) => <p key={index}><mark>{sentence.text}</mark></p>)}
            <small>From “{source.title}”: {source.quote}{entry.sources.length > 1 && ` (and ${entry.sources.length - 1} more in the chat)`}</small>
          </>}
          {usedUp && entry.status === "error" && <UsedUp resetsAt={resetsAt} onSearch={onSearch} />}
        </div>}
      </div>
      <div className="margin-voice-actions">
        {stage === "listening" && !failed && <button type="button" className="bright-primary" onClick={done}>Done</button>}
        {(failed || stage === "unheard") && <button type="button" className="bright-primary" onClick={again}>Try again</button>}
        {stage === "answering" && !usedUp && <button type="button" className="bright-primary" onClick={again}>Ask another</button>}
        {speaking && <button type="button" className="bright-secondary margin-outline" onClick={voice.stop}>Stop voice</button>}
        {stage === "answering" && !speaking && answered && voice.available && <button type="button" className="bright-secondary margin-outline"
          onClick={() => voice.speak(entry.id, spokenParts(entry))}>Listen</button>}
        {source && notes.some(note => note._id === source.noteId) && <button type="button" className="bright-secondary margin-outline"
          onClick={() => onOpen(source)}>Open note</button>}
        <button type="button" className="bright-secondary margin-outline" onClick={onClose}>{stage === "answering" ? "Back to chat" : "Cancel"}</button>
      </div>
    </div>
    <p className="margin-foot">Your browser turns speech into text, and may use an online service to do it.</p>
  </div>;
}

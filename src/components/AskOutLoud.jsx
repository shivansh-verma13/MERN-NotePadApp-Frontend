import { useEffect, useRef, useState } from "react";
import { Nearby, UsedUp } from "./MarginAnswer";
import { clock, Orb, Searching, VoiceOffer } from "./MarginParts";
import { useDictation } from "../helpers/use-margin";
import { betterVoiceAvailable, setNaturalVoice } from "../helpers/speech";
import { closer, linesOutLoud, opener, searchingPart, spokenParts } from "../helpers/spoken";

/** Ask by voice: listening, looking, then an answer on screen and aloud. */
export default function AskOutLoud({ send, cancel, voice, readAloud, offer, hosted, notes, usedUp, usedUpReason, resetsAt, onOpen, onSearch, onClose, onUseVoice }) {
  const orb = useRef(null);
  const heading = useRef(null);
  const turn = useRef(0);
  const [stage, setStage] = useState("listening");
  const [question, setQuestion] = useState("");
  const [entry, setEntry] = useState(null);
  const finishing = useRef(null);
  const dictation = useDictation(orb, { onQuiet: () => finishing.current() });
  const { start, cancel: stopListening } = dictation;
  const [waiting, setWaiting] = useState(searchingPart);
  const { prepare } = voice;

  useEffect(() => { if (readAloud) prepare([waiting]); }, [readAloud, prepare, waiting]);

  // The other fixed lines are fetched once the answer has been said, never while it is being made.
  const quiet = stage === "answering" && voice.speaking === null;
  useEffect(() => { if (readAloud && quiet) prepare(linesOutLoud()); }, [readAloud, prepare, quiet]);

  useEffect(() => {
    heading.current?.focus();
    start();
    const turns = turn;
    return () => {
      turns.current += 1;
      stopListening();
    };
  }, [start, stopListening]);

  async function finishListening() {
    const mine = ++turn.current;
    voice.unlock();
    const heard = (await dictation.stop()).slice(0, 500);
    if (turn.current !== mine) return;
    if (!heard) return setStage("unheard");
    setQuestion(heard);
    setStage("looking");
    // Say something while the answer is fetched, so the wait is not silent.
    const filler = readAloud ? voice.speak("searching", [waiting]) : null;
    const reply = await send(heard);
    if (turn.current !== mine) return;
    if (!reply) return onClose();
    setEntry(reply);
    setStage("answering");
    if (!readAloud) return;
    if (reply.status === "error") voice.stop();
    // Straight to the facts. A line that has not been heard by now is dropped, not waited for.
    else voice.speak(reply.id, spokenParts(reply, { lead: false }), { after: Boolean(filler?.sounding) });
  }

  finishing.current = finishListening;

  function again() {
    turn.current += 1;
    cancel();
    voice.stop();
    voice.unlock();
    setWaiting(searchingPart());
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
      : stage === "looking" ? "One moment" : "Margin is answering";

  return <div className="margin-page margin-voice-page">
    <header><h1 tabIndex={-1} ref={heading}>Ask out loud</h1><p className="margin-muted">Searches all your notes{onUseVoice && <> · <button type="button" className="margin-link" onClick={onUseVoice}>Use Margin’s voice</button></>}</p></header>
    {offer && <VoiceOffer {...offer} />}
    <div className={"margin-voice" + (stage === "answering" ? " margin-voice--answer" : "")}>
      <div className="margin-voice-orb">
        <Orb ref={orb} mode={stage === "listening" ? failed ? "idle" : "listening" : stage === "looking" ? "think" : speaking ? "speak" : "idle"} />
      </div>
      <div className="margin-voice-words">
        <p className="margin-state" role="status">{label}{stage === "listening" && dictation.listening && <span aria-hidden="true"> · {clock(dictation.seconds)}</span>}</p>
        {stage === "listening" && <p className="margin-said">{dictation.text}</p>}
        {stage === "listening" && !failed && <p className="margin-muted">Just stop talking when you’re done, and Margin will answer.</p>}
        {stage === "looking" && <><p className="margin-said">{question}</p><Searching /></>}
        {(failed || stage === "unheard") && <p className="bright-error" role="alert">{dictation.error || "I didn’t catch that."}</p>}
        {stage === "answering" && <div className="margin-said margin-said--big" aria-live="polite">
          <p className="margin-muted">You asked: {question}</p>
          {entry.status === "error" && !usedUp && <p className="bright-error" role="alert">{entry.error}</p>}
          {entry.status === "not-found" && <Nearby nearby={entry.nearby} notes={notes} onOpen={onOpen} />}
          {answered && <>
            <p>{opener(entry)}</p>
            {entry.sentences.map((sentence, index) => <p key={index}><mark>{sentence.text}</mark></p>)}
            <p>{closer(entry)}</p>
            <small>From “{source.title}”: {source.quote}{entry.sources.length > 1 && ` (and ${entry.sources.length - 1} more in the chat)`}</small>
          </>}
          {usedUp && entry.status === "error" && <UsedUp reason={usedUpReason} resetsAt={resetsAt} onSearch={onSearch} />}
        </div>}
      </div>
      <div className="margin-voice-actions">
        {stage === "listening" && !failed && <button type="button" className="bright-primary" onClick={finishListening}>Done</button>}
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
    {stage === "answering" && answered && !offer && !onUseVoice && !hosted && betterVoiceAvailable() && <p className="margin-foot">
      Sounds robotic? <button type="button" className="margin-link" onClick={() => {
        setNaturalVoice(true);
        voice.speak(entry.id, spokenParts(entry));
      }}>Use a more natural voice</button>. Answers are then read out by your browser’s online voice service.
    </p>}
    <p className="margin-foot">Your browser turns speech into text, and may use an online service to do it.</p>
  </div>;
}

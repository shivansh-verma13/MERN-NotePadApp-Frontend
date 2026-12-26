import { useCallback, useEffect, useRef, useState } from "react";
import MicIcon from "@mui/icons-material/Mic";
import AskOutLoud from "./AskOutLoud";
import { Answer, UsedUp } from "./MarginAnswer";
import { ConsentCard, Searching, VoiceOffer } from "./MarginParts";
import { askMargin } from "../helpers/api-communicators";
import { recogniser } from "../helpers/speech";
import { useMarginRequest, useVoice } from "../helpers/use-margin";

function readReply(data) {
  if (data?.status === "answered" && Array.isArray(data.sources) && data.sources.length && Array.isArray(data.sentences)
      && data.sentences.length && data.sentences.every(sentence => typeof sentence?.text === "string"
        && Array.isArray(sentence.sources) && sentence.sources.every(index => data.sources[index]))) return data;
  if (data?.status === "not-found" && Array.isArray(data.nearby)) return data;
  return null;
}

const DECLINED_KEY = "notes-voice-declined";

/**
 * The hosted voice is offered after an answer until the person says no thanks.
 * `open` brings the offer back for as long as the voice is off.
 */
function useVoiceOffer(margin, hasAnswer) {
  const [declined, setDeclined] = useState(() => {
    try { return window.localStorage.getItem(DECLINED_KEY) === "yes"; } catch { return true; }
  });
  const [asked, setAsked] = useState(false);
  const off = margin.voice?.available === true && !margin.voice.on;
  const show = off && (asked || (hasAnswer && !declined));

  function onClose() {
    setAsked(false);
    setDeclined(true);
    try { window.localStorage.setItem(DECLINED_KEY, "yes"); } catch { /* offered again next visit */ }
  }

  return { offer: show ? { margin, onClose } : null, open: off && !show ? () => setAsked(true) : undefined };
}

// The chat lives only in this component, so logging out clears it.
export default function AskMargin({ margin, notes, active, readAloud, onOpenSource, onSearch, onLeave, onVoiceChange }) {
  const [entries, setEntries] = useState([]);
  const [question, setQuestion] = useState("");
  const [talking, setTalking] = useState(false);
  const [limit, setLimit] = useState(null);
  const request = useMarginRequest();
  const hosted = Boolean(margin.voice?.available && margin.voice.on);
  const voice = useVoice(hosted, margin.voice?.phrases);
  const { offer, open: useMarginVoiceNow } = useVoiceOffer(margin, entries.some(entry => entry.status === "answered"));
  const log = useRef(null);
  const input = useRef(null);
  const speakButton = useRef(null);
  const returnFocus = useRef(false);
  const count = useRef(0);
  const last = useRef("");
  const ask = margin.features.ask;
  const left = Math.max(0, ask.limit - ask.used);
  const usedUp = limit !== null || left === 0;
  const { run, cancel } = request;
  const { stop } = voice;

  useEffect(() => {
    if (active) return;
    stop();
    setTalking(false);
  }, [active, stop]);

  useEffect(() => { onVoiceChange(talking); }, [talking, onVoiceChange]);

  useEffect(() => {
    if (!talking && returnFocus.current) {
      returnFocus.current = false;
      (speakButton.current ?? input.current)?.focus();
    }
  }, [talking]);

  useEffect(() => {
    const box = log.current;
    if (box && entries.length) box.lastElementChild?.scrollIntoView?.({ block: "nearest" });
  }, [entries]);

  const send = useCallback(async asked => {
    const id = ++count.current;
    const put = values => setEntries(all => all.map(entry => entry.id === id ? { ...entry, ...values } : entry));
    const previousQuestion = last.current;
    const result = await run(signal => {
      setEntries(all => [...all, { id, question: asked, status: "pending" }]);
      return askMargin({ question: asked, ...(previousQuestion && { previousQuestion }) }, signal);
    });
    if (!result) {
      // Cancelled: drop the unanswered question.
      setEntries(all => all.filter(entry => entry.id !== id || entry.status !== "pending"));
      return null;
    }
    const reply = result.failure ? null : readReply(result.data);
    if (!reply) {
      const failure = result.failure ?? { kind: "unusable", message: "Margin couldn’t read the reply. Please try again." };
      margin.fail(failure);
      if (failure.kind === "used-up") setLimit({ reason: failure.reason, resetsAt: failure.resetsAt ?? margin.resetsAt });
      const entry = { id, question: asked, status: "error", error: failure.message };
      put(entry);
      return entry;
    }
    last.current = asked;
    if (Number.isFinite(reply.used)) margin.patch("ask", { used: reply.used, limit: reply.limit });
    const entry = { ...reply, id, question: asked };
    put(entry);
    return entry;
  }, [run, margin]);

  function submit(event) {
    event.preventDefault();
    const asked = question.trim();
    if (!asked || request.pending) return;
    setQuestion("");
    stop();
    send(asked);
  }

  function closeVoice() {
    cancel();
    stop();
    returnFocus.current = true;
    setTalking(false);
  }

  if (!ask.on) return <div className="margin-page">
    <header><h1>Ask Margin</h1></header>
    <ConsentCard feature="ask" margin={margin} title="Before your first question" turnOn="Turn on Margin" decline="Not now" onDecline={onLeave} />
  </div>;

  if (talking && active) return <AskOutLoud send={send} cancel={cancel} voice={voice} readAloud={readAloud}
    offer={offer} onUseVoice={useMarginVoiceNow} hosted={hosted} notes={notes} usedUp={usedUp} usedUpReason={limit?.reason} resetsAt={limit?.resetsAt ?? margin.resetsAt} onOpen={onOpenSource} onSearch={onSearch} onClose={closeVoice} />;

  return <div className="margin-page margin-page--chat">
    <header>
      <h1>Ask Margin</h1>
      <p className="margin-muted">Searches all {notes.length} {notes.length === 1 ? "note" : "notes"} · {usedUp ? "no questions" : left + (left === 1 ? " question" : " questions")} left today{useMarginVoiceNow && <> · <button type="button" className="margin-link" onClick={useMarginVoiceNow}>Use Margin’s voice</button></>}</p>
    </header>
    <div className="margin-chat" role="log" aria-label="Conversation" ref={log}>
      {!entries.length && <p className="margin-muted">Ask anything you’ve written down. Every answer shows the lines it came from. This chat is cleared when you log out.</p>}
      {entries.map(entry => <article key={entry.id}>
        <h2 className="margin-question">{entry.question}</h2>
        {entry.status === "pending" ? <Searching />
          : entry.status === "error" ? <div className="margin-answer">
            <p className="bright-error">{entry.error}</p>
            {!usedUp && <button type="button" className="bright-secondary margin-outline" disabled={request.pending}
              onClick={() => {
                stop();
                send(entry.question);
              }}>Try again</button>}
          </div>
            : <Answer entry={entry} notes={notes} onOpen={onOpenSource} voice={voice} />}
      </article>)}
    </div>
    {offer && <VoiceOffer {...offer} />}
    {usedUp ? <UsedUp reason={limit?.reason} resetsAt={limit?.resetsAt ?? margin.resetsAt} onSearch={onSearch} />
      : <form className="margin-composer" onSubmit={submit}>
        <label className="bright-visually-hidden" htmlFor="margin-question">Ask Margin about your notes</label>
        <input id="margin-question" ref={input} value={question} maxLength={500} autoComplete="off" placeholder="Ask Margin about your notes"
          onChange={event => setQuestion(event.target.value)} />
        {recogniser() && <button type="button" ref={speakButton} className="bright-icon" aria-label="Speak your question" title="Speak your question"
          disabled={request.pending} onClick={() => {
            stop();
            // This tap is the one that lets a phone play the spoken reply later.
            voice.unlock();
            setTalking(true);
          }}><MicIcon aria-hidden="true" /></button>}
        <button type="submit" className="bright-primary" disabled={!question.trim() || request.pending}>Ask</button>
      </form>}
  </div>;
}

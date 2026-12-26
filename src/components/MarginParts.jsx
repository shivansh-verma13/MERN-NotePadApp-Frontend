import { forwardRef, useEffect, useRef, useState } from "react";
import MicIcon from "@mui/icons-material/Mic";
import { LoadingIndicator } from "./NotesLoading";
import { marginFailure } from "../helpers/margin";

export const consentText = {
  ask: "Margin answers from your own notes. To do that, your question and the few lines that match it, with their note titles, are sent securely to be processed. Your other notes are not sent.",
  tidy: "To tidy what you say, the words you spoke are sent securely to be processed. Your notes are not sent.",
  dictate: "To write your words more accurately, the recording of your voice is sent securely to be turned into text. Notes doesn’t keep the recording.",
  photo: "To read your writing, the photo is sent securely to be processed. Notes doesn’t keep the photo.",
};

export function ConsentCard({ feature, margin, title, turnOn, decline, onDecline, onAccept }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  async function accept() {
    setSaving(true);
    setError("");
    try {
      await margin.change(feature, true);
      onAccept?.();
    } catch (failure) {
      const reason = marginFailure(failure);
      margin.fail(reason);
      setError(reason.message);
      setSaving(false);
    }
  }

  return <section className="margin-card" aria-label={title}>
    <h2>{title}</h2>
    <p>{consentText[feature]}</p>
    {error && <p className="bright-error" role="alert">{error}</p>}
    <div className="margin-row">
      <button type="button" className="bright-primary" disabled={saving} onClick={accept}>{saving ? <><LoadingIndicator />Turning on…</> : turnOn}</button>
      <button type="button" className="bright-secondary" onClick={onDecline}>{decline}</button>
    </div>
  </section>;
}

// What Margin says while the answer is on its way, by how long it has been.
const waits = [
  [0, "Sure, give me a second to go through your notes…"],
  [3000, "Reading the lines that match best…"],
  [10000, "This is taking longer than usual. I’m still on it…"],
];

export function Searching() {
  const [step, setStep] = useState(0);
  useEffect(() => {
    const timers = waits.slice(1).map(([after], index) => setTimeout(() => setStep(index + 1), after));
    return () => timers.forEach(clearTimeout);
  }, []);
  return <p className="margin-searching" role="status"><LoadingIndicator />{waits[step][1]}</p>;
}

export const voiceDetail = "The words of an answer, which come from your notes, and the titles of those notes are sent securely to an outside voice service to be spoken.";

export function VoiceOffer({ margin, onClose }) {
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const card = useRef(null);
  useEffect(() => { card.current?.scrollIntoView?.({ block: "nearest" }); }, []);

  async function accept() {
    setSaving(true);
    setError("");
    try {
      await margin.changeVoice(true);
      onClose();
    } catch (failure) {
      setError(marginFailure(failure).message);
      setSaving(false);
    }
  }

  return <section ref={card} className="margin-card" aria-label="Margin’s voice">
    <h2>Want a more human voice?</h2>
    <p>{voiceDetail}</p>
    {error && <p className="bright-error" role="alert">{error}</p>}
    <div className="margin-row">
      <button type="button" className="bright-primary" disabled={saving} onClick={accept}>Use Margin’s voice</button>
      <button type="button" className="bright-secondary" onClick={onClose}>No thanks</button>
    </div>
  </section>;
}

export function Working({ waking, children }) {
  return <p className="margin-working" role="status"><LoadingIndicator />{waking ? "Waking up your notebook…" : children}</p>;
}

/** The centred microphone. --level (0 to 1) makes it move with the voice. */
export const Orb = forwardRef(function Orb({ mode = "idle", onClick, label }, ref) {
  const face = <><i aria-hidden="true" /><i aria-hidden="true" /><span aria-hidden="true"><MicIcon /></span></>;
  return onClick
    ? <button type="button" ref={ref} className={"margin-orb margin-orb--" + mode} aria-label={label} onClick={onClick}>{face}</button>
    : <div ref={ref} className={"margin-orb margin-orb--" + mode} aria-hidden="true">{face}</div>;
});

export const clock = seconds => Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");

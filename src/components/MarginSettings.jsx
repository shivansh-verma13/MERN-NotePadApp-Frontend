import { useEffect, useRef, useState } from "react";
import { voiceDetail } from "./MarginParts";
import { marginFailure } from "../helpers/margin";
import { hasOnlineVoice, localVoice, naturalVoiceOn, setNaturalVoice } from "../helpers/speech";

const sent = [
  ["ask", "Ask my notebook", "Your question and the matching lines are sent securely when you ask."],
  ["dictate", "Better dictation", "The recording of your voice is sent securely to be written out. Notes doesn’t keep it."],
  ["tidy", "Tidy what you say", "The words you spoke are sent securely to be tidied."],
  ["photo", "Read photos of handwriting", "The photo is sent securely to be read."],
];

function Toggle({ id, title, detail, on, disabled, onChange }) {
  return <div className="margin-setting">
    <div><strong id={id}>{title}</strong><small id={id + "-detail"}>{detail}</small></div>
    <button type="button" role="switch" className="margin-switch" aria-checked={on} aria-labelledby={id}
      aria-describedby={id + "-detail"} disabled={disabled} onClick={() => onChange(!on)} />
  </div>;
}

export default function MarginSettings({ margin, readAloud, setReadAloud, remind, setRemind }) {
  const heading = useRef(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const hosted = margin.voice?.available === true;
  const voice = Boolean(localVoice()) || Boolean(hosted && margin.voice.on);
  const [natural, setNatural] = useState(naturalVoiceOn);
  const { ask } = margin.features;
  // A server may not offer every feature.
  const offeredFeatures = sent.filter(([feature]) => margin.features[feature]);

  useEffect(() => { heading.current?.focus(); }, []);

  async function apply(changes, voiceOn) {
    setSaving(true);
    setError("");
    try {
      for (const [feature, on] of changes) await margin.change(feature, on);
      if (voiceOn !== undefined) await margin.changeVoice(voiceOn);
    } catch (failure) {
      const reason = marginFailure(failure);
      margin.fail(reason);
      setError("That change wasn’t saved. " + reason.message);
    }
    setSaving(false);
  }

  return <div className="margin-page margin-settings">
    <header><h1 tabIndex={-1} ref={heading}>Margin and privacy</h1></header>
    <div className="margin-paper">
      {error && <p className="bright-error" role="alert">{error}</p>}
      {offeredFeatures.map(([feature, title, detail]) => <Toggle key={feature} id={"margin-set-" + feature} title={title} detail={detail}
        on={margin.features[feature].on} disabled={saving} onChange={on => apply([[feature, on]])} />)}
      {hosted && <Toggle id="margin-set-voice" title="Margin’s voice" on={margin.voice.on} disabled={saving}
        onChange={on => apply([], on)} detail={"A warmer, more human voice. " + voiceDetail} />}
      <Toggle id="margin-set-aloud" title="Read answers aloud" on={voice && readAloud} disabled={!voice} onChange={setReadAloud}
        detail={voice ? "When you ask by voice, Margin answers out loud." : "This device has no built-in voice."} />
      {hasOnlineVoice() && <Toggle id="margin-set-natural" title="Natural voice" on={natural} onChange={on => {
        setNaturalVoice(on);
        setNatural(on);
      }} detail="Sounds more human. The answer’s text is sent to your browser’s online voice service to be read out." />}
      <Toggle id="margin-set-remind" title="This reminds me" detail="Works on your device. Nothing is sent." on={remind} onChange={setRemind} />
      <p className="margin-muted">Today: {ask.used} of {ask.limit} questions used.</p>
      <button type="button" className="bright-danger" disabled={saving} onClick={() => {
        setReadAloud(false);
        setNaturalVoice(false);
        setNatural(false);
        setRemind(false);
        apply(offeredFeatures.filter(([feature]) => margin.features[feature].on).map(([feature]) => [feature, false]),
          hosted && margin.voice.on ? false : undefined);
      }}>Turn everything off</button>
    </div>
  </div>;
}

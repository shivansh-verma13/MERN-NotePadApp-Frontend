import { useEffect, useRef, useState } from "react";
import { marginFailure } from "../helpers/margin";
import { localVoice } from "../helpers/speech";

const sent = [
  ["ask", "Ask my notebook", "Your question and the matching lines are sent securely when you ask."],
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
  const voice = Boolean(localVoice());
  const { ask } = margin.features;

  useEffect(() => { heading.current?.focus(); }, []);

  async function apply(changes) {
    setSaving(true);
    setError("");
    try {
      for (const [feature, on] of changes) await margin.change(feature, on);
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
      {sent.map(([feature, title, detail]) => <Toggle key={feature} id={"margin-set-" + feature} title={title} detail={detail}
        on={margin.features[feature].on} disabled={saving} onChange={on => apply([[feature, on]])} />)}
      <Toggle id="margin-set-aloud" title="Read answers aloud" on={voice && readAloud} disabled={!voice} onChange={setReadAloud}
        detail={voice ? "When you ask by voice, Margin answers with a voice built into this device." : "This device has no built-in voice."} />
      <Toggle id="margin-set-remind" title="This reminds me" detail="Works on your device. Nothing is sent." on={remind} onChange={setRemind} />
      <p className="margin-muted">Today: {ask.used} of {ask.limit} questions used.</p>
      <button type="button" className="bright-danger" disabled={saving} onClick={() => {
        setReadAloud(false);
        setRemind(false);
        apply(sent.filter(([feature]) => margin.features[feature].on).map(([feature]) => [feature, false]));
      }}>Turn everything off</button>
    </div>
  </div>;
}

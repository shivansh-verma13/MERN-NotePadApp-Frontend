import { useState } from "react";
import { Link } from "react-router-dom";
import { sendMessage } from "../helpers/contact";
import PlainPage from "./PlainPage";

const failure = error => [429, 503].includes(error?.response?.status)
  ? error.response.data?.message || "Messages can’t be taken right now. Please try again later."
  : "Your message didn’t send. It’s still here, so try again.";

export default function Contact() {
  const [message, setMessage] = useState("");
  const [reply, setReply] = useState("");
  const [state, setState] = useState("writing");
  const [error, setError] = useState("");

  const submit = async event => {
    event.preventDefault();
    if (state === "sending" || !message.trim()) return;
    setState("sending");
    setError("");
    try {
      await sendMessage(message.trim(), reply.trim());
      setMessage("");
      setReply("");
      setState("sent");
    } catch (problem) {
      setError(failure(problem));
      setState("writing");
    }
  };

  return <PlainPage title="Contact us">
    {state === "sent" ? <>
      <p role="status">Your message was sent. If you left a way to reach you, any reply will go there.</p>
      <button type="button" className="bright-secondary" onClick={() => setState("writing")}>Write another</button>
    </> : <form className="bright-contact" onSubmit={submit}>
      <p>Ask a question, report a problem or ask about your data. Don’t include your password.</p>
      <label>Your message
        <textarea required maxLength={2000} rows={7} value={message} onChange={event => setMessage(event.target.value)} />
      </label>
      <label>How can we reply? (optional)
        <input maxLength={200} value={reply} onChange={event => setReply(event.target.value)} />
        <span>An email address or anything else you check. Without it we can’t answer you.</span>
      </label>
      {error && <p role="alert" className="bright-contact-error">{error}</p>}
      <button type="submit" className="bright-primary" disabled={state === "sending" || !message.trim()}>{state === "sending" ? "Sending…" : "Send message"}</button>
      <p>Messages are kept for up to 90 days. <Link to="/privacy">Privacy</Link></p>
    </form>}
  </PlainPage>;
}

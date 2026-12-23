import { useEffect, useState } from "react";
import { deleteMessage, getMessages } from "../helpers/contact";
import { useAuth } from "../context/AuthContext";
import PlainPage from "./PlainPage";

const when = value => new Date(value).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });

// Only the owner's account gets anything back; the server decides, not this page.
export default function Inbox() {
  const auth = useAuth();
  const [inbox, setInbox] = useState(null);
  const [status, setStatus] = useState("loading");
  const [error, setError] = useState("");

  useEffect(() => {
    if (!auth?.isOwner) return;
    const controller = new AbortController();
    getMessages(controller.signal).then(data => { setInbox(data); setStatus("ready"); })
      .catch(() => { if (!controller.signal.aborted) setStatus("error"); });
    return () => controller.abort();
  }, [auth?.isOwner]);

  const remove = async id => {
    setError("");
    try {
      await deleteMessage(id);
      setInbox(current => ({ total: current.total - 1, messages: current.messages.filter(item => item._id !== id) }));
    } catch {
      setError("Couldn’t delete that message. Try again.");
    }
  };

  if (auth?.status === "loading") return <PlainPage title="Messages"><p role="status">Loading…</p></PlainPage>;
  if (!auth?.isOwner) return <PlainPage title="Messages"><p>There’s nothing here for this account.</p></PlainPage>;

  return <PlainPage title="Messages">
    {status === "loading" && <p role="status">Loading…</p>}
    {status === "error" && <p role="alert">Couldn’t load your messages. Reload to try again.</p>}
    {error && <p role="alert" className="bright-contact-error">{error}</p>}
    {status === "ready" && (inbox.messages.length === 0 ? <p>No messages yet. New ones show up here.</p> : <>
      {inbox.total > inbox.messages.length && <p>Showing the newest {inbox.messages.length} of {inbox.total}.</p>}
      <ul className="bright-inbox">
        {inbox.messages.map(item => <li key={item._id}>
          <p className="bright-inbox-text">{item.message}</p>
          <p className="bright-inbox-meta">{when(item.createdAt)}. {item.reply ? "Reply to: " + item.reply : "No reply address"}</p>
          <button type="button" className="bright-secondary" aria-label={"Delete message from " + when(item.createdAt)} onClick={() => remove(item._id)}>Delete</button>
        </li>)}
      </ul>
    </>)}
  </PlainPage>;
}

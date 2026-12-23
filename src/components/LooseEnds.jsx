import { useEffect, useRef, useState } from "react";
import { getLooseEndsDone, setLooseEndDone } from "../helpers/api-communicators";
import { findLooseEnds } from "../helpers/loose-ends";
import { LoadingIndicator } from "./NotesLoading";

const markId = mark => mark.noteId + ":" + mark.key;
const tooMany = "Too many requests. Wait a few minutes, then try again.";

export default function LooseEnds({ notes }) {
  const [items, setItems] = useState(null);
  const [done, setDone] = useState(() => new Set());
  const [load, setLoad] = useState({ status: "loading" });
  const [attempt, setAttempt] = useState(0);
  const [tickError, setTickError] = useState("");
  const mounted = useRef(true);

  useEffect(() => {
    mounted.current = true;
    return () => { mounted.current = false; };
  }, []);

  useEffect(() => {
    let current = true;
    findLooseEnds(notes).then(
      found => { if (current) setItems(found); },
      () => { if (current) setItems([]); },
    );
    return () => { current = false; };
  }, [notes]);

  useEffect(() => {
    const controller = new AbortController();
    setLoad({ status: "loading" });
    async function read() {
      try {
        const response = await getLooseEndsDone(controller.signal);
        if (!Array.isArray(response?.done)) throw new Error("Invalid response.");
        if (controller.signal.aborted) return;
        setDone(previous => new Set([...previous, ...response.done.map(markId)]));
        setLoad({ status: "ready" });
      } catch (failure) {
        if (controller.signal.aborted) return;
        setLoad({ status: "error", message: failure?.response?.status === 429 ? tooMany : "" });
      }
    }
    read();
    return () => controller.abort();
  }, [attempt]);

  function setHidden(id, hidden) {
    setDone(previous => {
      const next = new Set(previous);
      if (hidden) next.add(id);
      else next.delete(id);
      return next;
    });
  }

  async function tick(item) {
    const id = markId(item);
    setTickError("");
    setHidden(id, true);
    try {
      await setLooseEndDone(item.noteId, item.key, true);
    } catch (failure) {
      if (!mounted.current) return;
      setHidden(id, false);
      setTickError(failure?.response?.status === 429 ? tooMany : "Couldn’t save that tick. Try again.");
    }
  }

  const open = items?.filter(item => !done.has(markId(item)));

  return <div className="bright-ends-column">
    <header>
      <h1>Loose ends</h1>
      <p>Things you wrote and haven’t closed</p>
    </header>
    <div className="bright-ends-sheet">
      {tickError && <p className="bright-error" role="alert">{tickError}</p>}
      {load.status === "error" && <div>
        <p className="bright-error" role="alert">Couldn’t check what you’ve already ticked. {load.message}</p>
        <button type="button" className="bright-secondary" onClick={() => setAttempt(count => count + 1)}>Try again</button>
      </div>}
      {load.status === "loading" || !open ? <p role="status"><LoadingIndicator />Gathering loose ends…</p>
        : !open.length ? <p>Nothing open right now.</p>
          : <ul aria-label="Open loose ends">
            {open.map(item => <li key={markId(item)}>
              <label>
                <input type="checkbox" checked={false} onChange={() => tick(item)} />
                <strong>{item.text}</strong>
                <small>{item.noteTitle}</small>
              </label>
              <em>{item.kind}</em>
            </li>)}
          </ul>}
      <p className="bright-ends-help">Found from lines that start with a box or “todo”, and lines ending in a question mark. Ticking one hides it here and leaves your note as it is.</p>
    </div>
  </div>;
}

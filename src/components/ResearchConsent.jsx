import { useEffect, useLayoutEffect, useRef, useState } from "react";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import { getResearchCapability, previewResearch, confirmResearch } from "../helpers/api-communicators";
import { anchorKey } from "../helpers/evidence";

const messages = {
  "source-unavailable": "A selected passage is unavailable. Refresh notes and start a new preview.",
  "source-changed": "A selected passage changed. Refresh notes and start a new preview.",
  "preview-expired": "This preview expired. Review a new preview to continue.",
  "budget-unavailable": "The demo is busy. Try again later.",
  "preview-limit": "Too many recent previews. Wait up to 2 minutes before trying again.",
  timeout: "The demo timed out. Review the passages again.",
};

function selectionFor({ noteId, revision, start, end }) {
  return { noteId, revision: revision ?? 0, start, end };
}

function sameSource(anchor, source) {
  return anchor.noteId === source.noteId && anchor.revision === source.revision;
}

function isMatchingPreview(data, question, pins, synthetic) {
  const display = data?.display;
  return data?.status === "preview" && data.synthetic === synthetic &&
    typeof data.previewId === "string" && /^[\w-]{43}$/.test(data.previewId) &&
    display?.question === question && display.destination === (synthetic ? "Local synthetic fixture" : "Cloudflare Workers AI") &&
    typeof display.privacyTerms === "string" && display.privacyTerms.trim().length > 0 &&
    Array.isArray(display.excerpts) && display.excerpts.length === pins.length &&
    display.excerpts.every((excerpt, index) => {
      const pin = pins[index];
      return excerpt && sameSource(excerpt, selectionFor(pin)) &&
        excerpt.start === pin.start && excerpt.end === pin.end && excerpt.quote === pin.quote;
    });
}

function sourceFor(citation, pins) {
  return pins.find(pin => {
    const source = selectionFor(pin);
    return citation && sameSource(citation, source) &&
      Number.isSafeInteger(citation.start) && Number.isSafeInteger(citation.end) &&
      citation.start >= source.start && citation.end <= source.end &&
      citation.start < citation.end &&
      pin.quote.slice(citation.start - source.start, citation.end - source.start) === citation.quote;
  });
}

function isMatchingResult(data, pins, synthetic) {
  if (data?.synthetic !== synthetic || !Array.isArray(data.items) ||
      !Number.isSafeInteger(data.omitted) || data.omitted < 0 ||
      data.items.length + data.omitted > 5) return false;
  if (data.status === "abstained") return data.items.length === 0;
  return data.status === "answered" && data.items.length > 0 &&
    data.items.every(item => {
      if (!Array.isArray(item?.accounts)) return false;
      const hasAccounts = item.kind === "contradiction"
        ? item.support === "contradictory" && item.accounts.length === 2
        : item.kind === "claim" && ["supported", "qualified"].includes(item.support) && item.accounts.length === 1;
      return hasAccounts && item.accounts.every(account =>
        typeof account?.text === "string" && account.text.trim() && account.text.length <= 500 &&
        Array.isArray(account.citations) && account.citations.length > 0 && account.citations.length <= 3 &&
        account.citations.every(citation => sourceFor(citation, pins)));
    });
}

export default function ResearchConsent({ question, pins, contextKey, recheckSession, sourceAction }) {
  const [mode, setMode] = useState(null);

  useEffect(() => {
    const controller = new AbortController();
    async function check() {
      try {
        const data = await getResearchCapability(controller.signal);
        if (!controller.signal.aborted) setMode(data?.available === true && typeof data.synthetic === "boolean" ? data.synthetic : null);
      } catch (error) {
        if (!controller.signal.aborted && error?.response?.status === 401) recheckSession?.();
      }
    }
    check();
    return () => controller.abort();
  }, [recheckSession]);

  if (mode === null) return <p className="folio-status">Search matches words in your browser.</p>;

  return <details className="folio-consent">
    <summary>{mode ? "Try a demo answer" : "Ask AI about these notes"}<ExpandMoreIcon /></summary>
    <ConsentFlow key={JSON.stringify([contextKey, mode])} synthetic={mode} question={question} pins={pins}
      recheckSession={recheckSession} sourceAction={sourceAction} />
  </details>;
}

function ConsentFlow({ synthetic, question, pins, recheckSession, sourceAction }) {
  const [selected, setSelected] = useState([]);
  const [preview, setPreview] = useState(null);
  const [result, setResult] = useState(null);
  const [consent, setConsent] = useState(false);
  const [pending, setPending] = useState("");
  const [error, setError] = useState("");
  const operation = useRef(null);
  const followupHeading = useRef(null);
  const previewButton = useRef(null);
  const restoreFocus = useRef(false);
  const chosen = pins.filter(pin => selected.includes(anchorKey(pin)));

  useLayoutEffect(() => {
    function dropResearch() {
      if (!document.hidden) return;
      operation.current?.abort();
      operation.current = null;
      setPending("");
      setPreview(null);
      setResult(null);
      setConsent(false);
      setError("");
    }

    document.addEventListener("visibilitychange", dropResearch);
    return () => {
      document.removeEventListener("visibilitychange", dropResearch);
      operation.current?.abort();
      operation.current = null;
    };
  }, []);

  useEffect(() => {
    if (preview || result) followupHeading.current?.focus();
  }, [preview, result]);

  useLayoutEffect(() => {
    if (restoreFocus.current && !preview && !result && !pending) {
      restoreFocus.current = false;
      previewButton.current?.focus();
    }
  }, [pending, preview, result]);

  function cancel() {
    restoreFocus.current = true;
    reset();
  }

  function reset() {
    operation.current?.abort();
    operation.current = null;
    setPending("");
    setPreview(null);
    setConsent(false);
    setResult(null);
    setError("");
  }

  async function run(step) {
    if (operation.current || document.hidden) return;
    if (step === "confirm" && (!preview || !consent)) return;
    reset();
    const controller = new AbortController();
    operation.current = controller;
    setPending(step);
    try {
      if (step === "preview") {
        const data = await previewResearch({ question, selections: chosen.map(selectionFor) }, controller.signal);
        if (controller.signal.aborted) return;
        if (!isMatchingPreview(data, question, chosen, synthetic)) {
          setError("The preview did not match your question and selected passages. Refresh your sources, then review a new preview.");
          return;
        }
        setPreview(data);
      } else {
        const data = await confirmResearch(preview.previewId, controller.signal);
        if (controller.signal.aborted) return;
        if (!isMatchingResult(data, chosen, synthetic)) throw new Error("Unexpected research result.");
        setResult(data);
      }
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (failure?.response?.status === 401) recheckSession?.();
      const status = failure?.response?.data?.status;
      const message = Object.hasOwn(messages, status) ? messages[status] :
        "The demo couldn’t finish. Review the passages to try again.";
      setError(synthetic ? message : message.replace("The demo", "AI"));
    } finally {
      if (operation.current === controller) {
        operation.current = null;
        setPending("");
      }
    }
  }

  return <div className="folio-consent-body">
    <p>{synthetic ? "Use fictional notes only. Choose up to five pinned passages for the demo." : "Choose up to five passages. You’ll see exactly what goes to Cloudflare before you send it."}</p>
    {!question && <p>Enter a question in the search field.</p>}
    {!pins.length && <p>Pin a passage from a selected note to include it.</p>}
    {pins.length > 0 && <fieldset>
      <legend>Passages to include</legend>
      {pins.map(pin => {
        const key = anchorKey(pin);
        const checked = selected.includes(key);
        return <label key={key}>
          <input type="checkbox" checked={checked} disabled={!checked && selected.length >= 5}
            onChange={event => {
              reset();
              setSelected(event.target.checked ? [...selected, key] : selected.filter(id => id !== key));
            }} />
          {pin.title} · {pin.quote}
        </label>;
      })}
    </fieldset>}
    {!preview && !result && <button ref={previewButton} type="button" className="folio-primary"
      disabled={!question || !chosen.length || Boolean(pending)} onClick={() => run("preview")}>Review passages</button>}
    {!!pending && <p role="status">{pending === "preview" ? "Checking the selected passages…" : synthetic ? "Running demo…" : "Finding supporting lines…"}</p>}
    {error && <p role="alert">{error}</p>}
    {preview && <div>
      <h3 ref={followupHeading} tabIndex={-1}>Review question and passages</h3>
      <p><strong>Question</strong> {preview.display.question}</p>
      <p><strong>Destination</strong> {preview.display.destination}</p>
      <p>{preview.display.privacyTerms}</p>
      <p className="folio-status">Up to 5 passages, 1,000 characters each and 4,000 total. The preview expires within 2 minutes.</p>
      <ol>{preview.display.excerpts.map((excerpt, index) => <li key={anchorKey(chosen[index])}>
        <strong>{chosen[index].title}</strong>
        <blockquote>{excerpt.quote}</blockquote>
      </li>)}</ol>
      <label><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} />
        {synthetic ? "Allow this demo to use the question and passages above." : "Allow Cloudflare to read this question and these passages once."}</label>
      <button type="button" className="folio-primary" disabled={!consent}
        onClick={() => run("confirm")}>{synthetic ? "Run demo" : "Send to Cloudflare"}</button>
    </div>}
    {result && <div>
      <h3 ref={followupHeading} tabIndex={-1}>{synthetic ? "Demo answer" : "AI-suggested lines from your notes"}</h3>
      {result.status === "abstained" && <p>{synthetic ? "The demo found too little support for an answer." : "AI couldn’t find a line to answer your question."}</p>}
      {result.omitted > 0 && <p>Left out {result.omitted} {result.omitted === 1 ? "item" : "items"} with too little support.</p>}
      {result.items.map((item, index) => <article key={index}>
        {item.kind === "contradiction" && <h4>Unresolved contradiction</h4>}
        {synthetic && item.support === "qualified" && <p className="folio-status">Partly supported</p>}
        {item.accounts.map((account, accountIndex) => <div key={accountIndex}>
          {synthetic && <p>{account.text}</p>}
          <ul>{account.citations.map((citation, citationIndex) => {
            const pin = sourceFor(citation, chosen);
            const anchor = { ...citation, revision: pin.revision, legacyBody: pin.legacyBody };
            return <li key={citationIndex}>
              <strong>{pin.title}</strong>
              <blockquote>{citation.quote}</blockquote>
              {sourceAction(anchor, "current")}
            </li>;
          })}</ul>
        </div>)}
      </article>)}
    </div>}
    {(preview || result || pending) && <button type="button" className="folio-link" onClick={cancel}>
      {result ? "Clear answer" : synthetic ? "Cancel demo" : "Cancel"}
    </button>}
  </div>;
}

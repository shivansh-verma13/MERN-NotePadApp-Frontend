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

function isMatchingPreview(data, question, pins, synthetic, intent) {
  const display = data?.display;
  return data?.status === "preview" && data.synthetic === synthetic && data.intent === intent &&
    typeof data.previewId === "string" && /^[\w-]{43}$/.test(data.previewId) &&
    display?.question === question && display.destination === (synthetic ? "Local synthetic fixture" : "Secure processing") &&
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

function isMatchingResult(data, pins, synthetic, intent) {
  if (data?.synthetic !== synthetic || data.intent !== intent || !Array.isArray(data.items) ||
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

export function useResearchMode(active, recheckSession, requiredCapability) {
  const [mode, setMode] = useState(null);

  useEffect(() => {
    if (!active) return;
    const controller = new AbortController();
    async function check() {
      try {
        const data = await getResearchCapability(controller.signal);
        if (controller.signal.aborted) return;
        const allowed = data?.available === true && typeof data.synthetic === "boolean"
          && (!requiredCapability || (data.synthetic === false && data[requiredCapability] === true));
        setMode({ recheckSession, requiredCapability, synthetic: allowed ? data.synthetic : null });
      } catch (error) {
        if (controller.signal.aborted) return;
        setMode(null);
        if (error?.response?.status === 401) recheckSession?.();
      }
    }
    check();
    return () => controller.abort();
  }, [active, recheckSession, requiredCapability]);

  return active && mode?.recheckSession === recheckSession && mode?.requiredCapability === requiredCapability
    ? mode?.synthetic ?? null : null;
}

export default function ResearchConsent({ mode, question, pins, contextKey, initialKeys, intent, recheckSession, sourceAction, renderSummary }) {
  if (mode === null) return <p className="folio-status">Search matches words in your browser.</p>;

  return <details className="folio-consent">
    <summary>{intent === "summary" ? "Summarize saved PDF text" : mode ? "Try a demo answer" : "Ask Margin about these notes"}<ExpandMoreIcon /></summary>
    <ConsentFlow key={JSON.stringify([contextKey, mode])} synthetic={mode} question={question} pins={pins}
      initialKeys={initialKeys} intent={intent}
      recheckSession={recheckSession} sourceAction={sourceAction} renderSummary={renderSummary} />
  </details>;
}

function ConsentFlow({ synthetic, question, pins, initialKeys, intent, recheckSession, sourceAction, renderSummary }) {
  const [selected, setSelected] = useState(() => initialKeys ?? []);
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
  const summarizing = intent === "summary";
  const selectedLength = chosen.reduce((length, pin) => length + pin.quote.length, 0);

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
        const input = { question, selections: chosen.map(selectionFor), ...(intent ? { intent } : {}) };
        const data = await previewResearch(input, controller.signal);
        if (controller.signal.aborted) return;
        if (!isMatchingPreview(data, question, chosen, synthetic, intent)) {
          setError("The preview did not match your question and selected passages. Refresh your sources, then review a new preview.");
          return;
        }
        setPreview(data);
      } else {
        const data = await confirmResearch(preview.previewId, controller.signal);
        if (controller.signal.aborted) return;
        if (!isMatchingResult(data, chosen, synthetic, intent)) throw new Error("Unexpected research result.");
        setResult(data);
      }
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (failure?.response?.status === 401) recheckSession?.();
      const status = failure?.response?.data?.status;
      const message = Object.hasOwn(messages, status) ? messages[status] :
        "The demo couldn’t finish. Review the passages to try again.";
      setError(synthetic ? message : status === "budget-unavailable"
        ? "Margin is busy or has reached today’s limit. Try again later."
        : message.replace("The demo", "Margin"));
    } finally {
      if (operation.current === controller) {
        operation.current = null;
        setPending("");
      }
    }
  }

  return <div className="folio-consent-body">
    <p>{summarizing ? "Choose saved PDF passages for the summary. You’ll review the exact text before sending it." : synthetic ? "Use fictional notes only. Choose up to five pinned passages for the demo." : "Choose up to five passages. Review what will be sent before you send it."}</p>
    {!question && <p>Enter a question in the search field.</p>}
    {!pins.length && <p>Pin a quote from a matching passage to include it.</p>}
    {pins.length > 0 && <fieldset>
      <legend>Passages to include</legend>
      {pins.map(pin => {
        const key = anchorKey(pin);
        const checked = selected.includes(key);
        return <label key={key}>
          <input type="checkbox" checked={checked} disabled={!checked && (selected.length >= 5 || (summarizing && selectedLength + pin.quote.length > 4000))}
            onChange={event => {
              reset();
              setSelected(event.target.checked ? [...selected, key] : selected.filter(id => id !== key));
            }} />
          {pin.title}{pin.truncated ? " (first part)" : ""} · {pin.quote}
        </label>;
      })}
    </fieldset>}
    {!preview && !result && <button ref={previewButton} type="button" className="folio-primary"
      disabled={!question || !chosen.length || Boolean(pending)} onClick={() => run("preview")}>Review passages</button>}
    {!!pending && <p role="status">{pending === "preview" ? "Checking the selected passages…" : synthetic ? "Running demo…" : "Finding supporting lines…"}</p>}
    {error && <p role="alert">{error}</p>}
    {preview && <div className="folio-consent-preview">
      <h3 ref={followupHeading} tabIndex={-1}>Review question and passages</h3>
      <p><strong>Question</strong> {preview.display.question}</p>
      {synthetic && <p><strong>Destination</strong> {preview.display.destination}</p>}
      <p>{synthetic ? preview.display.privacyTerms : "The question and passages shown here are sent securely, and only when you press Send."}</p>
      <p className="folio-status">Up to 5 passages, 1,000 characters each and 4,000 total. The preview expires within 2 minutes.</p>
      <ol>{preview.display.excerpts.map((excerpt, index) => <li key={anchorKey(chosen[index])}>
        <strong>{chosen[index].title}</strong>
        <blockquote>{excerpt.quote}</blockquote>
      </li>)}</ol>
      <label><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} />
        {synthetic ? "Allow this demo to use the question and passages above." : "Allow this question and these passages to be read once."}</label>
      <button type="button" className="folio-primary" disabled={!consent}
        onClick={() => run("confirm")}>{synthetic ? "Run demo" : "Send"}</button>
    </div>}
    {result && <div className="folio-consent-result">
      <h3 ref={followupHeading} tabIndex={-1}>{summarizing ? "Suggested summary" : synthetic ? "Demo answer" : "Lines Margin picked from your notes"}</h3>
      {result.status === "abstained" && <p>{summarizing ? "Margin couldn’t find lines to include in a summary." : synthetic ? "The demo found too little support for an answer." : "Margin couldn’t find a line to answer your question."}</p>}
      {result.omitted > 0 && <p>Left out {result.omitted} {result.omitted === 1 ? "item" : "items"} with too little support.</p>}
      {summarizing && result.status === "answered" && renderSummary?.(result, citation => sourceFor(citation, chosen))}
      {result.items.map((item, index) => <article key={index}>
        {item.kind === "contradiction" && <h4>Your notes disagree</h4>}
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
      {result ? summarizing ? "Clear summary" : "Clear answer" : synthetic ? "Cancel demo" : "Cancel"}
    </button>}
  </div>;
}

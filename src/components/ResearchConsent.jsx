import { useEffect, useLayoutEffect, useRef, useState } from "react";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import { getResearchCapability, previewResearch, confirmResearch } from "../helpers/api-communicators";
import { anchorKey } from "../helpers/evidence";

const messages = {
  "source-unavailable": "A selected passage is unavailable. Refresh research sources and start a new preview.",
  "source-changed": "A selected passage changed. Refresh research sources and start a new preview.",
  "preview-expired": "This preview expired. Review a new preview to continue.",
  "budget-unavailable": "Fixture capacity is unavailable. Try a new preview later.",
  "preview-limit": "Too many recent previews. Wait up to 2 minutes before trying again.",
  timeout: "The fixture timed out. Review a new preview to try again.",
};

function selectionFor({ noteId, revision, start, end }) {
  return { noteId, revision: revision ?? 0, start, end };
}

function sameSource(anchor, source) {
  return anchor.noteId === source.noteId && anchor.revision === source.revision;
}

function isMatchingPreview(data, question, pins) {
  const display = data?.display;
  return data?.status === "preview" && data.synthetic === true &&
    typeof data.previewId === "string" && /^[\w-]{43}$/.test(data.previewId) &&
    display?.question === question && display.destination === "Local synthetic fixture" &&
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

function isMatchingResult(data, pins) {
  if (data?.synthetic !== true || !Array.isArray(data.items) ||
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
  const [available, setAvailable] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    async function check() {
      try {
        const data = await getResearchCapability(controller.signal);
        if (!controller.signal.aborted) setAvailable(data?.available === true && data.synthetic === true);
      } catch (error) {
        if (!controller.signal.aborted && error?.response?.status === 401) recheckSession?.();
      }
    }
    check();
    return () => controller.abort();
  }, [recheckSession]);

  if (!available) return <p className="folio-status">AI answers are unavailable. Keyword search stays in this browser.</p>;

  return <details className="folio-consent">
    <summary>Synthetic answer preview<ExpandMoreIcon /></summary>
    <ConsentFlow key={contextKey} question={question} pins={pins}
      recheckSession={recheckSession} sourceAction={sourceAction} />
  </details>;
}

function ConsentFlow({ question, pins, recheckSession, sourceAction }) {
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
        if (!isMatchingPreview(data, question, chosen)) {
          setError("The preview did not match your question and selected passages. Refresh your sources, then review a new preview.");
          return;
        }
        setPreview(data);
      } else {
        const data = await confirmResearch(preview.previewId, controller.signal);
        if (controller.signal.aborted) return;
        if (!isMatchingResult(data, chosen)) throw new Error("Unexpected fixture result.");
        setResult(data);
      }
    } catch (failure) {
      if (controller.signal.aborted) return;
      if (failure?.response?.status === 401) recheckSession?.();
      const status = failure?.response?.data?.status;
      setError(Object.hasOwn(messages, status) ? messages[status] :
        "The synthetic answer service could not finish the request. Review a new preview to try again.");
    } finally {
      if (operation.current === controller) {
        operation.current = null;
        setPending("");
      }
    }
  }

  return <div className="folio-consent-body">
    <p>Tests with fictional notes only. Choose up to five pinned passages for your question.</p>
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
      disabled={!question || !chosen.length || Boolean(pending)} onClick={() => run("preview")}>Review fixture preview</button>}
    {!!pending && <p role="status">{pending === "preview" ? "Checking the selected passages…" : "Running the synthetic fixture…"}</p>}
    {error && <p role="alert">{error}</p>}
    {preview && <div>
      <h3 ref={followupHeading} tabIndex={-1}>Review exact question and passages</h3>
      <p><strong>Question</strong> {preview.display.question}</p>
      <p><strong>Destination</strong> {preview.display.destination}</p>
      <p>{preview.display.privacyTerms}</p>
      <p className="folio-status">Up to 5 passages, 1,000 characters each and 4,000 total. The preview expires within 2 minutes.</p>
      <ol>{preview.display.excerpts.map((excerpt, index) => <li key={anchorKey(chosen[index])}>
        <strong>{chosen[index].title}</strong>
        <blockquote>{excerpt.quote}</blockquote>
      </li>)}</ol>
      <label><input type="checkbox" checked={consent} onChange={event => setConsent(event.target.checked)} />
        Allow this local test to use the question and passages above.</label>
      <button type="button" className="folio-primary" disabled={!consent}
        onClick={() => run("confirm")}>Run synthetic answer</button>
    </div>}
    {result && <div>
      <h3 ref={followupHeading} tabIndex={-1}>Synthetic result</h3>
      {result.status === "abstained" && <p>The fixture did not find enough support for an answer.</p>}
      {result.omitted > 0 && <p>Omitted {result.omitted} fixture {result.omitted === 1 ? "item" : "items"} that did not pass verification.</p>}
      {result.items.map((item, index) => <article key={index}>
        {item.kind === "contradiction" && <h4>Unresolved contradiction</h4>}
        {item.support === "qualified" && <p className="folio-status">Qualified by the fixture</p>}
        {item.accounts.map((account, accountIndex) => <div key={accountIndex}>
          <p>{account.text}</p>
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
      {result ? "Clear synthetic result" : "Cancel synthetic answer"}
    </button>}
  </div>;
}

import { useEffect, useRef, useState } from "react";
import {
  allowedMeetingOrigin, getMeetingExportRequest, postMeetingExport, safeMeetingNoteUrl,
} from "../helpers/meeting-export-consent.js";

const REQUEST = "notes-export:request";
const EXPIRED = "This export is no longer available. Return to VideoMeet to start a new export.";

export default function MeetingExportConsent({ meetingOrigin, browser = window, api = postMeetingExport, renderSignIn }) {
  const trustedOrigin = allowedMeetingOrigin(meetingOrigin);
  const opener = browser.opener;
  const proof = useRef(null);
  const busy = useRef(false);
  const mounted = useRef(false);
  const [view, update] = useState({ state: "waiting" });
  const [problem, setProblem] = useState("");
  const heading = useRef(null);

  const notify = (outcome) => {
    if (trustedOrigin && opener) opener.postMessage({ type: "notes-export:result", outcome }, trustedOrigin);
  };

  async function act(operation) {
    if (!proof.current || busy.current) return;
    busy.current = true;
    setProblem("");
    update(old => ({...old, pending:true}));
    try {
      const res = await api(operation, proof.current);
      if (!mounted.current) return;
      if (res.status === 410) {
        proof.current = null;
        update({state:"expired"});
        notify("expired");
      } else if (res.status === 401) {
        update({state:"sign-in"});
      } else if (!res.ok) {
        setProblem("Notes couldn’t complete this request. Try again.");
        update(old => ({...old,pending:false}));
      } else if (operation === "preview") {
        const data = res.body;
        if (typeof data?.notesAccount !== "string" || !data.notesAccount.trim() || typeof data?.draft?.title !== "string" ||
            typeof data?.draft?.body !== "string" || !Array.isArray(data?.draft?.sources) || !Number.isFinite(Date.parse(data.expiresAt))) throw Error("Invalid preview");
        update({state:"review", notesAccount:data.notesAccount, title:data.draft.title, body:data.draft.body});
      } else if (operation === "confirm") {
        const link = safeMeetingNoteUrl(res.body?.url, browser.location.origin);
        if (!link) throw Error("Invalid Notes link");
        proof.current = null;
        update({state:"saved",link});
        notify("saved");
      } else {
        if (res.body?.declined !== true) throw Error("Invalid decline");
        proof.current = null;
        update({state:"declined"});
        notify("declined");
      }
    } catch {
      if (mounted.current) {
        setProblem("Notes couldn’t complete this request. Try again.");
        update(old => ({...old,pending:false}));
      }
    } finally {busy.current=false;}
  }

  // Listen before sending ready. Only the same opener at the explicitly configured
  // VideoMeet origin can supply a proof; direct visits cannot start an export.
  const latestAct = useRef(act);
  latestAct.current = act;
  useEffect(() => {
    if (!trustedOrigin || !opener) return undefined;
    mounted.current = true;
    let received = false;
    function onMessage(event) {
      const incoming = getMeetingExportRequest(event, trustedOrigin, opener, REQUEST);
      if (!incoming || received) return;
      received = true;
      proof.current = incoming;
      void latestAct.current("preview");
    }
    browser.addEventListener("message",onMessage);
    opener.postMessage({type:"notes-export:ready"},trustedOrigin);
    return () => {
      mounted.current = false;
      browser.removeEventListener("message",onMessage);
    };
  },[browser,opener,trustedOrigin]);
  useEffect(() => { if (view.state!=="waiting") heading.current?.focus(); },[view.state]);

  const inert = !trustedOrigin || !opener;
  return <main aria-labelledby="meeting-export-title">
    <h1 id="meeting-export-title" ref={heading} tabIndex={-1}>Save a VideoMeet recap to Notes</h1>
    {inert ? <p>Open this window from VideoMeet to review an export.</p> : <>
      {view.state === "waiting" && <p role="status">{view.pending ? "Loading the recap…" : "Waiting for the recap from VideoMeet…"}</p>}
      {view.state === "waiting" && problem && <button type="button" onClick={() => act("preview")}>Retry preview</button>}
      {view.state === "sign-in" && <>
        <p>Sign in to Notes. Your VideoMeet session does not choose your Notes account.</p>
        {renderSignIn ? renderSignIn({ onSignedIn:() => act("preview") }) :
          <button type="button" disabled={view.pending} onClick={() => act("preview")}>Check Notes sign-in again</button>}
      </>}
      {view.state === "review" && <>
        <p>Save to Notes as <strong>{view.notesAccount}</strong>?</p>
        <section aria-label="Recap preview"><h2>{view.title}</h2><p style={{whiteSpace:"pre-wrap",overflowWrap:"anywhere"}}>{view.body}</p></section>
        <button type="button" disabled={view.pending} onClick={() => act("confirm")}>Confirm save</button>{" "}
        <button type="button" disabled={view.pending} onClick={() => act("decline")}>Decline</button>
      </>}
      {view.state === "saved" && <p role="status">Recap saved. <a href={view.link}>Open saved note</a></p>}
      {view.state === "declined" && <p role="status">Nothing was saved.</p>}
      {view.state === "expired" && <p role="status">{EXPIRED}</p>}
      {problem && <p role="alert">{problem}</p>}
    </>}
  </main>;
}

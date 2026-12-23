import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import "./GuidedSpotlight.css";

const storageKey = "notes.guided-spotlight.v1";
let completedInMemory = false;

function hasSeenTour() {
  if (completedInMemory) return true;
  try { return window.localStorage.getItem(storageKey) === "seen"; }
  catch { return false; }
}

function rememberTour() {
  completedInMemory = true;
  try { window.localStorage.setItem(storageKey, "seen"); }
  catch { /* keep dismissal for the current browser session */ }
}

const steps = [
  {
    title: "Start with a blank note",
    copy: "In All notes, choose New note, then give your note a title. We’ll use a sample so your own notes stay untouched.",
    selector: ".bright-new",
  },
  {
    title: "Open Add from a PDF",
    copy: "Select Add from a PDF below the note title. The panel opens on the right on a wide screen and below the title on a smaller screen. Choose PDF to browse, or drop a file into the panel.",
    selector: ".pdf-sources-trigger",
  },
  {
    title: "Bring in the pages you need",
    copy: "Check the pages you want, then select Add selected text. Notes adds the text to your draft; the PDF file stays on your device.",
    selector: ".pdf-sources-body:not([hidden]) fieldset > button.bright-primary",
  },
  {
    title: "Save the draft",
    copy: "Read over the text in the editor, then choose Save note. The tutorial uses a sample, so this won’t save or change a real note.",
    selector: ".bright-save-tools button[type='submit']",
  },
];

export function useGuidedSpotlight() {
  const [invitation, setInvitation] = useState(() => !hasSeenTour());
  const [open, setOpen] = useState(false);
  useEffect(() => {
    function sync(event) {
      if (event.key === storageKey && event.newValue === "seen") setInvitation(false);
    }
    window.addEventListener("storage", sync);
    return () => window.removeEventListener("storage", sync);
  }, []);
  function dismiss() {
    rememberTour();
    setInvitation(false);
    setOpen(false);
  }
  return { invitation, open, start: () => setOpen(true), dismiss };
}

export function GuidedSpotlightInvitation({ onStart, onSkip }) {
  return <aside className="notes-tour-invite" aria-label="New to Notes">
    <div>
      <strong>New to Notes?</strong>
      <p>See how to turn a PDF page into a note.</p>
    </div>
    <div className="notes-tour-invite-actions">
      <button className="bright-secondary" type="button" onClick={onStart}>Start walkthrough</button>
      <button className="bright-secondary" type="button" onClick={onSkip}>Skip tutorial</button>
    </div>
  </aside>;
}

function useAnchor(workspace, selector) {
  const [rect, setRect] = useState(null);
  useLayoutEffect(() => {
    let frame;
    const root = workspace.current;
    const target = root?.querySelector(selector);
    function update() {
      if (!target?.isConnected || target.closest("[hidden]")) return setRect(null);
      const next = target.getBoundingClientRect();
      const vw = window.innerWidth, vh = window.innerHeight;
      if (!next.width || !next.height || next.left < 4 || next.top < 4 || next.right > vw - 4 || next.bottom > vh - 4) {
        setRect(null);
      } else {
        setRect({ left: next.left - 4, top: next.top - 4, width: next.width + 8, height: next.height + 8,
          topSide: next.top > vh * .56, leftSide: next.left > vw * .5 });
      }
    }
    function schedule() {
      if (frame) cancelAnimationFrame(frame);
      frame = requestAnimationFrame(update);
    }
    update();
    window.addEventListener("resize", schedule);
    window.addEventListener("scroll", schedule, true);
    const observer = typeof ResizeObserver === "function" && target ? new ResizeObserver(schedule) : null;
    if (observer) observer.observe(target);
    return () => {
      window.removeEventListener("resize", schedule);
      window.removeEventListener("scroll", schedule, true);
      observer?.disconnect();
      if (frame) cancelAnimationFrame(frame);
    };
  }, [workspace, selector]);
  return rect;
}

function SampleNote({ step, advance }) {
  return <div className="notes-tour-sample">
    <div className="notes-tour-sample-label">Practice only · no changes to your notes</div>
    <div key={step} className="notes-tour-sample-scene">
      {step === 0 && <div className="notes-tour-sample-library"><span>All notes</span>
        <button type="button" className="bright-primary notes-tour-target" aria-label="Practice: New note" onClick={advance}>New note</button>
        <span>No notes yet.</span>
      </div>}
      {step === 1 && <div className="notes-tour-sample-paper"><strong>Weekend reading</strong>
        <button type="button" className="bright-secondary notes-tour-target" aria-label="Practice: Add from a PDF" onClick={advance}>
          <span aria-hidden="true">▸</span> Add from a PDF
        </button><p>Choose PDF · or drop a PDF here</p>
      </div>}
      {step === 2 && <div className="notes-tour-sample-paper"><strong>reading-list.pdf</strong>
        <p><span aria-hidden="true">☑ </span>Page 1 selected</p>
        <button type="button" className="bright-primary notes-tour-target" aria-label="Practice: Add selected text" onClick={advance}>Add selected text</button>
      </div>}
      {step === 3 && <div className="notes-tour-sample-paper"><strong>Weekend reading</strong>
        <p>Page 1 added to the draft.</p>
        <button type="button" className="bright-primary notes-tour-target" aria-label="Practice: Save note" onClick={advance}>Save note</button>
      </div>}
    </div>
  </div>;
}

export default function GuidedSpotlight({ workspace, onDismiss }) {
  const [step, setStep] = useState(0);
  const dialogRef = useRef(null);
  const headingRef = useRef(null);
  const titleId = useId();
  const descriptionId = useId();
  const current = steps[step];
  const anchor = useAnchor(workspace, current.selector);
  const last = step === steps.length - 1;
  const advance = () => last ? onDismiss() : setStep(index => Math.min(index + 1, steps.length - 1));

  useLayoutEffect(() => {
    const dialog = dialogRef.current;
    const previous = document.activeElement;
    if (typeof dialog.showModal === "function") dialog.showModal();
    else dialog.setAttribute("open", "");
    return () => {
      if (typeof dialog.close === "function") dialog.close();
      else dialog.removeAttribute("open");
      requestAnimationFrame(() => {
        const root = workspace.current;
        if (!root?.isConnected) return;
        const target = previous && root.contains(previous) ? previous : (root.querySelector(".bright-new") || root.querySelector(".bright-profile > summary"));
        target?.focus({ preventScroll: true });
      });
    };
  }, [workspace]);

  useEffect(() => { headingRef.current?.focus({ preventScroll: true }); }, [step]);

  function onKeyDown(event) {
    if (event.key === "Escape") {
      event.preventDefault();
      onDismiss();
      return;
    }
    if (event.key !== "Tab") return;
    const items = [...dialogRef.current.querySelectorAll("button:not([disabled])")];
    const first = items[0], lastItem = items[items.length - 1];
    if (event.shiftKey && (document.activeElement === first || document.activeElement === headingRef.current)) {
      event.preventDefault();
      lastItem?.focus();
    } else if (!event.shiftKey && document.activeElement === lastItem) {
      event.preventDefault();
      first?.focus();
    }
  }

  const side = anchor?.topSide ? "top" : "bottom";
  return <dialog ref={dialogRef} className="notes-tour-dialog" aria-modal="true" aria-labelledby={titleId} aria-describedby={descriptionId}
    onCancel={event => { event.preventDefault(); onDismiss(); }} onKeyDown={onKeyDown}>
    <div className="notes-tour-stage" data-side={side} data-horizontal={anchor?.leftSide ? "left" : "right"}>
      {anchor ? <div className="notes-tour-ring" aria-hidden="true"
        style={{ top: anchor.top, left: anchor.left, width: anchor.width, height: anchor.height }} /> :
        <div className="notes-tour-shade" aria-hidden="true" />}
      <section className="notes-tour-card">
        <header>
          <span className="notes-tour-kicker">Guided Spotlight · {step + 1} of {steps.length}</span>
          <h2 id={titleId} ref={headingRef} tabIndex={-1}>{current.title}</h2>
          <p id={descriptionId}>{current.copy}</p>
        </header>
        <SampleNote step={step} advance={advance} />
        <footer className="notes-tour-footer">
          <button type="button" className="bright-secondary" onClick={onDismiss}>Skip tour</button>
          {step > 0 && <button type="button" className="bright-secondary" onClick={() => setStep(step - 1)}>Back</button>}
          <button type="button" className="bright-primary" onClick={advance}>{last ? "Finish tour" : "Next step"}</button>
        </footer>
      </section>
    </div>
  </dialog>;
}

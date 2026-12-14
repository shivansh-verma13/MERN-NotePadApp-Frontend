import { useEffect, useId, useRef, useState } from "react";
import Dialog from "@mui/material/Dialog";
import DialogTitle from "@mui/material/DialogTitle";
import DialogContent from "@mui/material/DialogContent";
import useMediaQuery from "@mui/material/useMediaQuery";
import CloseIcon from "@mui/icons-material/Close";
import "./NotesFieldGuide.css";

const chapters = [
  { title: "Create a note", body: "In All notes, choose New note and give your draft a title.", action: "New note", foot: "Station field notes" },
  { title: "Open PDF sources", body: "In the editor, open PDF sources and choose a PDF from your device. The file stays on your device.", action: "PDF sources", foot: "Station survey.pdf" },
  { title: "Choose pages and add text", body: "Select the pages you want, then choose Add selected text. Notes adds the text with its page reference.", action: "Add selected text", foot: "Station survey.pdf · page 3" },
  { title: "Save the note", body: "Review the imported text in your draft, then choose Save note to keep it.", action: "Save note", foot: "The first train leaves at 06:42." },
];

function SampleIllustration({ step, chapter }) {
  return <div className="notes-guide-stage" data-step={step + 1} aria-hidden="true">
    <p className="notes-guide-stage-label">Note. <span>/</span> SAMPLE WORKSPACE</p>
    <div className="notes-guide-stage-art" key={step}>
      <div className="notes-guide-sheet">
        {step === 1 ? <span className="notes-guide-pdf-mark">PDF</span> : <>
          <span /><span /><span />
        </>}
        {step === 2 && <span className="notes-guide-page-mark">3</span>}
      </div>
      <span className="notes-guide-stage-badge">{["+", "↗", "✓", "✓"][step]}</span>
    </div>
    <p className="notes-guide-stage-caption"><strong>{chapter.action}</strong><span>{chapter.foot}</span></p>
    <div className="notes-guide-ticks">{chapters.map(({ title }, index) => (
      <span key={title} className={index === step ? "notes-guide-tick-current" : ""} />
    ))}</div>
  </div>;
}

function moveByArrow(event, setStep) {
  if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
  if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return;
  event.preventDefault();
  const direction = event.key === "ArrowLeft" ? -1 : 1;
  setStep(index => Math.max(0, Math.min(chapters.length - 1, index + direction)));
}

export default function NotesFieldGuide({ dialog = false }) {
  const [step, setStep] = useState(0);
  const [open, setOpen] = useState(false);
  const id = useId();
  const trigger = useRef(null);
  const panel = useRef(null);
  const heading = useRef(null);
  const reducedMotion = useMediaQuery("(prefers-reduced-motion: reduce)");

  useEffect(() => {
    if (open) heading.current?.focus({ preventScroll: true });
  }, [open, step]);

  useEffect(() => {
    const element = panel.current;
    if (dialog || !open || !element) return;
    function handleKey(event) {
      if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
      if (event.key === "Escape") {
        event.preventDefault();
        setOpen(false);
        trigger.current?.focus();
      } else moveByArrow(event, setStep);
    }
    element.addEventListener("keydown", handleKey);
    return () => element.removeEventListener("keydown", handleKey);
  }, [dialog, open]);

  function show() {
    // Also gives the modal a deterministic focus-return target on browsers
    // that don't focus a button clicked with a pointer.
    if (dialog) trigger.current?.focus();
    setStep(0);
    setOpen(true);
  }

  function dismiss() {
    setOpen(false);
    if (!dialog) trigger.current?.focus();
  }

  const chapter = chapters[step];
  const card = <div className="notes-guide-card">
    <SampleIllustration step={step} chapter={chapter} />
    <div className="notes-guide-reading">
      <p className="notes-guide-kicker" id={id + "-count"}>Chapter {step + 1} of {chapters.length}</p>
      <h3 id={id + "-chapter"} tabIndex={-1} ref={heading} aria-describedby={id + "-count"}>{chapter.title}</h3>
      <p className="notes-guide-copy">{chapter.body}</p>
      <div className="notes-guide-controls">
        {!dialog && <button className="notes-guide-quiet" type="button" onClick={dismiss}>Close guide</button>}
        {step > 0 && <button className="notes-guide-quiet" type="button" onClick={() => setStep(step - 1)}>Previous</button>}
        {step === chapters.length - 1
          ? <><button className="notes-guide-quiet" type="button" onClick={() => setStep(0)}>Replay</button>
            <button className="notes-guide-next" type="button" onClick={dismiss}>Done</button></>
          : <button className="notes-guide-next" type="button" onClick={() => setStep(step + 1)}>Next</button>}
      </div>
    </div>
  </div>;
  const intro = <>
    <p className="notes-guide-kicker">A little field guide</p>
    <h2 id={id + "-title"}>Try it with a sample PDF</h2>
    <p id={id + "-summary"}>Four short chapters. No account or file upload needed.</p>
  </>;

  if (dialog) return <>
    <button type="button" ref={trigger} className="notes-guide-header-button" aria-haspopup="dialog"
      aria-expanded={open} aria-controls={open ? id + "-dialog" : undefined} onClick={show}>
      Field Guide
    </button>
    <Dialog open={open} onClose={dismiss} aria-labelledby={id + "-title"} aria-describedby={id + "-summary"}
      onKeyDown={event => moveByArrow(event, setStep)} fullWidth maxWidth="md"
      transitionDuration={reducedMotion ? 0 : undefined}
      TransitionProps={{ onEntered: () => heading.current?.focus({ preventScroll: true }) }}
      PaperProps={{
        id: id + "-dialog",
        className: "notes-guide notes-guide-dialog",
        sx: { m: { xs: 1, sm: 3 }, width: { xs: "calc(100% - 16px)", sm: "calc(100% - 48px)" },
          maxHeight: { xs: "calc(100% - 16px)", sm: "calc(100% - 48px)" } },
      }}>
      <DialogTitle component="div" className="notes-guide-intro notes-guide-dialog-intro">
        <div>{intro}</div>
        <button type="button" className="notes-guide-quiet notes-guide-dialog-close" aria-label="Close field guide" onClick={dismiss}>
          <CloseIcon aria-hidden="true" />
        </button>
      </DialogTitle>
      <DialogContent className="notes-guide-dialog-content">{card}</DialogContent>
    </Dialog>
  </>;

  return <section className="notes-guide" aria-labelledby={id + "-title"}>
    <div className="notes-guide-intro">
      <div>{intro}</div>
      <button type="button" ref={trigger} className="notes-guide-launch" aria-expanded={open} aria-controls={id + "-panel"}
        onClick={open ? dismiss : show}>
        {open ? "Hide field guide" : "Open field guide"}
      </button>
    </div>
    <div id={id + "-panel"} ref={panel} hidden={!open}>{open && card}</div>
  </section>;
}

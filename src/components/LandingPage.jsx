import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import ArrowForwardIcon from "@mui/icons-material/ArrowForward";
import AssignmentOutlinedIcon from "@mui/icons-material/AssignmentOutlined";
import EditNoteOutlinedIcon from "@mui/icons-material/EditNoteOutlined";
import PictureAsPdfOutlinedIcon from "@mui/icons-material/PictureAsPdfOutlined";
import NavigationIcon from "@mui/icons-material/Navigation";
import PauseIcon from "@mui/icons-material/Pause";
import PlayArrowIcon from "@mui/icons-material/PlayArrow";
import SearchIcon from "@mui/icons-material/Search";
import { useAuth } from "../context/AuthContext";
import "@fontsource/instrument-serif/latin-400.css";
import "./NotesLanding.css";
import NotesFieldGuide from "./NotesFieldGuide";

const chapters = [
  { label: "Write a note", icon: EditNoteOutlinedIcon },
  { label: "Bring in a PDF", icon: PictureAsPdfOutlinedIcon },
  { label: "Find a passage", icon: SearchIcon },
];
const openingNote = "Walk the platform before the first train. Check where the queue starts.";
const passage = "The first train leaves at 06:42.";
const context = "The footbridge is busiest ten minutes before departure.";
const excerpt = passage + " " + context;
const source = "Station survey · page 3";

function Wordmark() {
  return <Link className="notes-landing-brand" to="/" aria-label="Notes home">
    <AssignmentOutlinedIcon aria-hidden="true" />
    <span>Note.</span>
  </Link>;
}

function PrimaryLink({ signedIn }) {
  return <Link className="notes-landing-cta" to={signedIn ? "/notes" : "/auth"}>
    {signedIn ? "Open Notes" : "Start writing"} <ArrowForwardIcon aria-hidden="true" />
  </Link>;
}

function NotebookExample() {
  const [{ chapter, direction }, setSlide] = useState({ chapter: 0, direction: 1 });
  const [added, setAdded] = useState(false);
  const [sampleText, setSampleText] = useState(null);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [playing, setPlaying] = useState(() => window.matchMedia?.("(prefers-reduced-motion: reduce)")?.matches === false);
  const [typedText, setTypedText] = useState(() => playing ? "" : openingNote);
  const [cursor, setCursor] = useState(null);
  const stage = useRef(null);
  const tabs = useRef([]);

  useEffect(() => {
    const preference = window.matchMedia?.("(prefers-reduced-motion: reduce)");
    function respectPreference(event) {
      if (event.matches) setPlaying(false);
    }
    preference?.addEventListener("change", respectPreference);
    return () => preference?.removeEventListener("change", respectPreference);
  }, []);

  useEffect(() => {
    if (!playing) return;
    const showChapter = chapter => setSlide(current =>
      current.chapter === chapter ? current : { chapter, direction: 1 });
    const steps = [
      { target: "#notes-demo-tab-0", run() {
        setAdded(false);
        setTypedText("");
        setSourceOpen(false);
        showChapter(0);
      } },
      { target: ".notes-landing-sample-writing", type: true },
      { target: "[data-demo-action='pdf-shortcut']", run: () => showChapter(1) },
      { target: "[data-demo-action='pdf']", run: () => setAdded(true) },
      { target: "[data-demo-action='pdf']", run() {
        setSourceOpen(true);
        showChapter(2);
      } },
      { target: "[data-demo-action='source']", run: () => setSourceOpen(false) },
      { target: "[data-demo-action='source']", run: () => setSourceOpen(true) },
      { target: "#notes-demo-tab-1", run: () => showChapter(1) },
      { target: "#notes-demo-tab-2", run: () => showChapter(2) },
    ];
    let index = 0;
    let timeout;
    const schedule = (callback, delay) => { timeout = window.setTimeout(callback, delay); };

    function blocked() {
      return !stage.current || document.hidden || stage.current.matches(":hover") ||
        stage.current.querySelector(".notes-landing-demo-tabs:focus-within, .notes-landing-window:focus-within");
    }

    function retry() {
      setCursor(null);
      schedule(advance, 500);
    }

    function advance() {
      if (blocked()) return retry();
      const step = steps[index];
      const target = stage.current.querySelector(step.target);
      if (!target) return retry();
      const frame = stage.current.getBoundingClientRect();
      const button = target.getBoundingClientRect();
      const position = {
        x: button.left - frame.left + button.width * .7,
        y: button.top - frame.top + button.height * .62,
      };
      setCursor({ ...position, pressed: false });
      schedule(() => {
        if (blocked()) return retry();
        setCursor({ ...position, pressed: true });
        schedule(() => {
          if (blocked()) return retry();
          setCursor({ ...position, pressed: false });
          if (step.type) {
            let length = 0;
            function write() {
              if (blocked()) return retry();
              length += 4;
              setTypedText(openingNote.slice(0, length));
              if (length < openingNote.length) schedule(write, 24);
              else {
                index++;
                schedule(advance, 550);
              }
            }
            write();
            return;
          }
          step.run();
          index = (index + 1) % steps.length;
          schedule(advance, index === 0 ? 2500 : index === 1 ? 150 : 1500);
        }, 170);
      }, 360);
    }

    schedule(advance, 750);
    return () => window.clearTimeout(timeout);
  }, [playing]);

  function selectChapter(index) {
    setPlaying(false);
    setSlide(current => index === current.chapter ? current : { chapter: index, direction: index > current.chapter ? 1 : -1 });
  }
  const panel = useRef(null);
  const focusResult = useRef(false);

  useLayoutEffect(() => {
    if (chapter !== 2 || !focusResult.current) return;
    focusResult.current = false;
    panel.current?.focus();
  }, [chapter]);

  function findAddedPassage() {
    focusResult.current = true;
    setSourceOpen(true);
    selectChapter(2);
  }

  function moveTab(event, index) {
    const last = chapters.length - 1;
    const target = {
      ArrowLeft: (index + last) % chapters.length, ArrowRight: (index + 1) % chapters.length,
      Home: 0, End: last,
    }[event.key];
    if (target === undefined) return;
    event.preventDefault();
    selectChapter(target);
    tabs.current[target]?.focus();
  }

  return <section ref={stage} className="notes-landing-stage" aria-labelledby="notes-example-title">
    <div className="notes-landing-stage-heading">
      <h2 id="notes-example-title">Try a sample notebook</h2>
      <div className="notes-landing-stage-controls">
        <span>Fictional example</span>
        <button className="notes-landing-playback" type="button" aria-label={playing ? "Pause slideshow" : "Play slideshow"}
          title={playing ? "Pause slideshow" : "Play slideshow"} onClick={() => { setCursor(null); setPlaying(current => !current); }}>
          {playing ? <PauseIcon aria-hidden="true" /> : <PlayArrowIcon aria-hidden="true" />}
        </button>
      </div>
    </div>
    <div className="notes-landing-demo-tabs" role="tablist" aria-label="Notebook examples" style={{ "--nl-active-tab": chapter }}>
      {chapters.map(({ label, icon: Icon }, index) => <button key={label}
        ref={element => { tabs.current[index] = element; }}
        id={"notes-demo-tab-" + index} role="tab" aria-controls="notes-demo-panel"
        type="button" aria-selected={chapter === index} tabIndex={chapter === index ? 0 : -1}
        onClick={() => selectChapter(index)} onKeyDown={event => moveTab(event, index)}>
        <Icon aria-hidden="true" />{label}
      </button>)}
    </div>
    <div className="notes-landing-window">
      <aside className="notes-landing-library" aria-label="Sample notes">
        <div><AssignmentOutlinedIcon aria-hidden="true" /> All notes</div>
        <ul>
          <li className="notes-landing-selected"><strong>Station field notes</strong><small>Observations for the morning route</small></li>
          <li><strong>Monday ideas</strong><small>Things to try this week</small></li>
          <li><strong>Reading list</strong><small>Pick up where I left off</small></li>
        </ul>
      </aside>
      <div key={chapter} ref={panel} className="notes-landing-demo" style={{ "--nl-slide-direction": direction }} id="notes-demo-panel" role="tabpanel" aria-labelledby={"notes-demo-tab-" + chapter} tabIndex={0}>
        <div className="notes-landing-demo-heading">
          <h3>{channelTitle(chapter)}</h3>
        </div>
        {chapter === 0 && <>
          <textarea className="notes-landing-sample-writing" aria-label="Sample note text" value={sampleText ?? typedText}
            rows={3} maxLength={500} onChange={event => { setPlaying(false); setSampleText(event.target.value); }} />
          <div className="notes-landing-sample-source">
            <PictureAsPdfOutlinedIcon aria-hidden="true" />
            <div><strong>Station survey.pdf</strong><small>Source for this note</small></div>
          </div>
          <p className="notes-landing-demo-tip">Try <button type="button" data-demo-action="pdf-shortcut" onClick={() => {
            selectChapter(1);
            tabs.current[1]?.focus();
          }}>Bring in a PDF</button> to add a page to this note.</p>
        </>}
        {chapter === 1 && <>
          <div className="notes-landing-sample-source">
            <PictureAsPdfOutlinedIcon aria-hidden="true" />
            <div><strong>Station survey.pdf</strong><small>Page 3</small></div>
          </div>
          <p>{excerpt}</p>
          <button className="notes-landing-demo-action" type="button" data-demo-action="pdf"
            onClick={added ? findAddedPassage : () => { setPlaying(false); setAdded(true); }}>
            {added ? <>Find this passage <ArrowForwardIcon aria-hidden="true" /></> : "Add page text"}
          </button>
          <p className="notes-landing-demo-status" role="status" aria-live={playing ? "off" : "polite"}>{added ? "Page 3 is now in Station field notes." : ""}</p>
        </>}
        {chapter === 2 && <>
          <p className="notes-landing-demo-query"><SearchIcon aria-hidden="true" /> <span>When does the first train leave?</span></p>
          <blockquote>{sourceOpen ? <><mark>{passage}</mark>{" "}{context}</> : passage}</blockquote>
          <button className="notes-landing-demo-action" type="button" data-demo-action="source" aria-pressed={sourceOpen}
            onClick={() => { setPlaying(false); setSourceOpen(open => !open); }}>
            {sourceOpen ? "Hide source" : "View source"}
          </button>
          <p className="notes-landing-demo-status" role="status" aria-live={playing ? "off" : "polite"}>{sourceOpen ? source : ""}</p>
        </>}
        {chapter === 0 && added && <p className="notes-landing-added"><small>{source}</small>{excerpt}</p>}
      </div>
    </div>
    {playing && cursor && <span className="notes-landing-guide" aria-hidden="true"
      data-pressed={cursor.pressed} style={{ "--nl-guide-x": cursor.x + "px", "--nl-guide-y": cursor.y + "px" }}>
      <NavigationIcon />
    </span>}
  </section>;
}

function channelTitle(chapter) {
  return ["Station field notes", "Bring a page into your note", "Find in notes"][chapter];
}

const features = [
  ["Write in a quiet editor", "Capture a thought, a meeting, or a whole project. Your notes are searchable when you need them."],
  ["Turn PDF pages into notes", "Drop in a PDF and choose the pages you want. The file stays on your device, and Notes saves the text you add."],
  ["Go back to the exact passage", "Find matches across selected notes, pin useful quotes, and jump back to the original text."],
];

export default function LandingPage() {
  const signedIn = useAuth()?.isLoggedIn === true;
  return <div className="notes-landing" id="notes-top">
    <a className="notes-landing-skip" href="#notes-main">Skip to content</a>
    <header className="notes-landing-header notes-landing-width">
      <Wordmark />
      <nav aria-label="Main navigation">
        <a className="notes-landing-nav-demo" href="#how-it-works">How it works</a>
        <Link className="notes-landing-login" to={signedIn ? "/notes" : "/auth?mode=login"}>{signedIn ? "Open Notes" : "Log in"}</Link>
      </nav>
    </header>
    <main id="notes-main">
      <div className="notes-landing-hero notes-landing-width">
        <div className="notes-landing-intro">
          <h1>Keep the thought.<br />Find the source.</h1>
          <p>Write what matters, bring in pages from PDFs, and find the exact passage when you need it again.</p>
          <PrimaryLink signedIn={signedIn} />
        </div>
        <NotebookExample />
      </div>
      <section id="how-it-works" className="notes-landing-details notes-landing-width">
        <h2>From first thought<br />to final detail.</h2>
        <div className="notes-landing-features">
          {features.map(([heading, description], index) => {
            const Icon = chapters[index].icon;
            return <article key={heading}>
              <Icon aria-hidden="true" />
              <div><h3>{heading}</h3><p>{description}</p></div>
            </article>;
          })}
        </div>
      </section>
      <div className="notes-landing-width"><NotesFieldGuide /></div>
      <section className="notes-landing-close">
        <div className="notes-landing-width">
          <h2>What’s on your mind?</h2>
          <PrimaryLink signedIn={signedIn} />
        </div>
      </section>
    </main>
    <footer className="notes-landing-footer notes-landing-width">
      <Wordmark />
      <a href="#notes-top">Back to top</a>
    </footer>
  </div>;
}

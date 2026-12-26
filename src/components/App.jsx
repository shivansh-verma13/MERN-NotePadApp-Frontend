import { RecoveryEmailSetup } from "./EmailRecovery";
import { RecoverySettings } from "./PasswordRecovery.jsx";
import DeleteAccount from "./DeleteAccount";
import { useCallback, useEffect, useRef, useState } from "react";
import AssignmentOutlinedIcon from "@mui/icons-material/AssignmentOutlined";
import CloseIcon from "@mui/icons-material/Close";
import ExpandMoreIcon from "@mui/icons-material/ExpandMore";
import MicIcon from "@mui/icons-material/Mic";
import PhotoCameraOutlinedIcon from "@mui/icons-material/PhotoCameraOutlined";
import QuestionAnswerOutlinedIcon from "@mui/icons-material/QuestionAnswerOutlined";
import SearchIcon from "@mui/icons-material/Search";
import TaskAltIcon from "@mui/icons-material/TaskAlt";
import Dialog from "@mui/material/Dialog";
import DialogTitle from "@mui/material/DialogTitle";
import DialogContent from "@mui/material/DialogContent";
import DialogActions from "@mui/material/DialogActions";
import { useBlocker, useLocation, useNavigate } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import { createNote, deleteUserNote, getAllUserNotes, updateUserNote } from "../helpers/api-communicators";
import NoteEditor from "./NoteEditor";
import LooseEnds from "./LooseEnds";
import AskMargin from "./AskMargin";
import SpeakNote from "./SpeakNote";
import PhotoNote from "./PhotoNote";
import MarginSettings from "./MarginSettings";
import { findQuote } from "../helpers/margin";
import { recogniser } from "../helpers/speech";
import { useMarginSettings, usePreference } from "../helpers/use-margin";
import { EditorLoading, LibraryLoading, LoadingIndicator, SessionLoadingScreen } from "./NotesLoading";
import { sameFormatting } from "../helpers/note-formatting";
import ResearchFolio from "./ResearchFolio";
import GuidedSpotlight, { GuidedSpotlightInvitation, useGuidedSpotlight } from "./GuidedSpotlight";
import "./BrightNotebook.css";
import "./Margin.css";

const researchEnabled = process.env.REACT_APP_RESEARCH_FOLIO !== "off";
const blankNote = { title: "", content: "" };
const marginViews = ["ask", "speak", "photo", "margin"];

let draftCount = 0;

function startDraft(note = blankNote) {
  return {
    // Stays the same across saves of one note; every new blank draft gets its own.
    key: note._id ?? "new-" + ++draftCount,
    noteId: note._id ?? null,
    title: note.title,
    content: note.content,
    formatting: note.formatting ?? [],
    revision: note.revision ?? 0,
    base: note,
  };
}

function readLibrary(notes) {
  if (!Array.isArray(notes) || notes.some(note =>
    typeof note?._id !== "string" || typeof note.title !== "string" || typeof note.content !== "string"
  )) throw new Error("Invalid notes response.");
  return notes;
}

// Saves and deletes answer with just the changed note; older servers send the whole library.
function applyReply(response, listKey, notes) {
  if (Array.isArray(response?.[listKey])) return { notes: readLibrary(response[listKey]) };
  if (typeof response?.deleted === "string") return { notes: notes.filter(note => note._id !== response.deleted) };
  const [note] = readLibrary([response?.note]);
  const known = notes.some(item => item._id === note._id);
  return { note, notes: known ? notes.map(item => item._id === note._id ? note : item) : [...notes, note] };
}

function limitMessage(error) {
  if (error?.response?.status !== 429) return "";
  const seconds = Number(error.response.headers?.["retry-after"]);
  let wait = "a few minutes";
  if (seconds > 0 && seconds <= 90) wait = "a minute";
  else if (seconds > 3600) wait = "about " + Math.ceil(seconds / 3600) + " hours";
  else if (seconds > 90) wait = "about " + Math.ceil(seconds / 60) + " minutes";
  return "Too many requests. Wait " + wait + ", then try again.";
}

// The server's own sentence says how big the library may be.
function fullMessage(error) {
  if (error?.response?.data?.code !== "LIBRARY_FULL") return "";
  return error.response.data.message || "Your library is full. Shorten or delete a note first.";
}

function App() {
  const auth = useAuth();
  return <NotesWorkspace key={JSON.stringify([auth?.isLoggedIn, auth?.sessionVersion, auth?.username])} auth={auth} />;
}

function NotesWorkspace({ auth }) {
  const [view, setView] = useState("notes");
  const spotlight = useGuidedSpotlight();
  const workspace = useRef(null);
  const [mobileEditor, setMobileEditor] = useState(false);
  const [traceNote, setTraceNote] = useState(null);
  const [researchPaused, setResearchPaused] = useState(false);
  const [listItems, setListItems] = useState([]);
  const [query, setQuery] = useState("");
  const [notesStatus, setNotesStatus] = useState("loading");
  const [loadAttempt, setLoadAttempt] = useState(0);
  const [loadError, setLoadError] = useState("");
  const [draft, setDraft] = useState(null);
  const [mutation, setMutation] = useState("");
  const [editorError, setEditorError] = useState("");
  const [deleteError, setDeleteError] = useState("");
  const [saved, setSaved] = useState(false);
  const [createUncertain, setCreateUncertain] = useState(false);
  const [conflict, setConflict] = useState(false);
  const [comparison, setComparison] = useState(null);
  const [confirmation, setConfirmation] = useState(null);
  const [logoutStatus, setLogoutStatus] = useState("");
  const [focusRequest, setFocusRequest] = useState(null);
  const [unsavedCapture, setUnsavedCapture] = useState({ speak: false, photo: false });
  const [talking, setTalking] = useState(false);
  const [sourceLine, setSourceLine] = useState(null);
  const [sourceNotice, setSourceNotice] = useState("");
  const [readAloud, setReadAloud] = usePreference("notes.read-aloud");
  const [remind, setRemind] = usePreference("notes.reminds");
  const margin = useMarginSettings(notesStatus === "ready", auth?.refreshAuth);
  const captured = unsavedCapture.speak || unsavedCapture.photo;
  const speakDirty = useCallback(value => setUnsavedCapture(state => state.speak === value ? state : { ...state, speak: value }), []);
  const photoDirty = useCallback(value => setUnsavedCapture(state => state.photo === value ? state : { ...state, photo: value }), []);
  const pendingMutation = useRef(null);
  const comparisonRequest = useRef(null);
  const createAttempt = useRef(null);
  const session = useRef(null);
  const searchInput = useRef(null);
  const libraryHeading = useRef(null);
  const editorTitle = useRef(null);
  const editorBody = useRef(null);
  const navigate = useNavigate();
  const location = useLocation();
  const initialLinkedNote = useRef(new URLSearchParams(location.search).get("note"));
  const dirty = draft && ((!draft.noteId && draft.title !== draft.base.title) ||
    draft.content !== draft.base.content || !sameFormatting(draft.formatting, draft.base.formatting) || conflict || createUncertain);
  const blocked = useBlocker(Boolean(dirty || captured || mutation) && auth?.isLoggedIn === true);
  const search = query.trim().toLowerCase();
  const visibleNotes = listItems.filter(note =>
    note.title.toLowerCase().includes(search) || note.content.toLowerCase().includes(search)
  );

  useEffect(() => {
    if (!dirty && !captured && !mutation) return;
    const warn = event => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty, captured, mutation]);

  useEffect(() => {
    if (!margin.available && marginViews.includes(view)) setView("notes");
  }, [margin.available, view]);

  // Wait for the editor to hold the note, then select the quoted line in it.
  useEffect(() => {
    if (!sourceLine || view !== "notes" || draft?.noteId !== sourceLine.noteId) return;
    const range = findQuote(draft.content, sourceLine);
    if (range) {
      editorBody.current?.setSelectionRange(range.start, range.end);
      editorBody.current?.focus();
    } else {
      setSourceNotice("That line has changed since the answer.");
      editorTitle.current?.focus();
    }
    setSourceLine(null);
  }, [sourceLine, view, draft]);

  useEffect(() => {
    if (!focusRequest) return;
    const target = { search: searchInput, library: libraryHeading, title: editorTitle, body: editorBody }[focusRequest.target];
    target?.current?.focus();
  }, [focusRequest]);

  function focus(target) {
    setFocusRequest({ target });
  }

  async function mutate(label, request, responseKey) {
    // A ref also guards calls made before the disabled controls render.
    if (!session.current) throw new Error("Session changed.");
    if (pendingMutation.current) throw new Error("Wait for the current note change to finish.");
    const operation = { session: session.current };
    pendingMutation.current = operation;
    setMutation(label);
    try {
      const response = await request();
      if (session.current !== operation.session) throw new Error("Session changed.");
      const result = applyReply(response, responseKey, listItems);
      setListItems(result.notes);
      return result;
    } finally {
      if (pendingMutation.current === operation) {
        pendingMutation.current = null;
        setMutation("");
      }
    }
  }

  function selectDraft(note, openOnMobile = true) {
    comparisonRequest.current?.abort();
    comparisonRequest.current = null;
    createAttempt.current = null;
    setDraft(note ? startDraft(note) : null);
    setMobileEditor(openOnMobile);
    setSaved(false);
    setCreateUncertain(false);
    setConflict(false);
    setComparison(null);
    setEditorError("");
    setDeleteError("");
    setSourceNotice("");
  }

  function switchDraft(action) {
    if (pendingMutation.current || logoutStatus === "pending") return;
    if (dirty) {
      setConfirmation({
        title: "Discard unsaved changes?",
        message: createUncertain
          ? "This save may already have gone through. If you leave this draft, reload your notes to check."
          : "Changes to this note will be lost.",
        actionLabel: "Discard changes",
        cancelLabel: "Keep editing",
        action,
      });
    } else action();
  }

  function openNote(note) {
    if (draft?.noteId === note._id) {
      setMobileEditor(true);
      focus("title");
      return;
    }
    switchDraft(() => {
      selectDraft(note);
      focus("title");
    });
  }

  function backToNotes() {
    switchDraft(() => {
      selectDraft(listItems.find(note => note._id === draft?.noteId) ?? listItems[0], false);
      focus("search");
    });
  }

  function openNotesView() {
    setView("notes");
    focus(mobileEditor && draft ? "title" : "library");
  }

  function openSource(source) {
    const note = listItems.find(item => item._id === source.noteId);
    if (!note || pendingMutation.current) return;
    const show = () => {
      setView("notes");
      setSourceNotice("");
      setSourceLine(source);
    };
    if (draft?.noteId === note._id) {
      setMobileEditor(true);
      show();
    } else switchDraft(() => {
      selectDraft(note);
      show();
    });
  }

  function closeCapture(kind) {
    setUnsavedCapture(state => ({ ...state, [kind]: false }));
    setView("notes");
    focus("library");
  }

  // Saves a spoken or photographed note. Returns the problem to show, if any.
  async function saveCaptured(kind, { title, content, key }) {
    if (pendingMutation.current || logoutStatus === "pending") return "Wait for the current change to finish.";
    const requestSession = session.current;
    try {
      const known = new Set(listItems.map(note => note._id));
      const { note, notes } = await mutate("Saving note", () => createNote(title, content, key), "notes");
      const savedNote = note ?? notes.find(item => !known.has(item._id) && item.title === title.trim() && item.content === content);
      // An unsaved draft in the editor stays where it is.
      if (savedNote && !dirty) {
        selectDraft(savedNote);
        setSaved(true);
        focus("title");
      } else focus("library");
      setUnsavedCapture(state => ({ ...state, [kind]: false }));
      setView("notes");
      return "";
    } catch (failure) {
      if (session.current !== requestSession) return "";
      const status = failure?.response?.status;
      if (status === 401) return "Your session expired. Copy your words before logging in again.";
      if (fullMessage(failure)) return fullMessage(failure) + " Your words are still here.";
      if (status === 409) return "Couldn’t add the note. Check whether your library has reached 200 notes.";
      return limitMessage(failure) || "Couldn’t confirm the save. Your words are still here. Try again.";
    }
  }

  async function save(event) {
    event.preventDefault();
    if (!draft || pendingMutation.current || conflict || !dirty || logoutStatus === "pending") return;
    if (!draft.title.trim() || !draft.content.trim()) {
      setEditorError(!draft.title.trim() ? "Add a title before saving." : "Write something before saving.");
      focus(!draft.title.trim() ? "title" : "body");
      return;
    }
    setEditorError("");
    setDeleteError("");
    const requestSession = session.current;
    try {
      let savedNote;
      if (draft.noteId) {
        const formatting = draft.formatting.length || draft.base.formatting?.length ? [draft.formatting] : [];
        const { notes } = await mutate("Saving note", () => updateUserNote(draft.content, draft.noteId, draft.revision, ...formatting), "notes");
        savedNote = notes.find(note => note._id === draft.noteId);
      } else {
        createAttempt.current ??= { ...draft, key: Date.now() + "." + crypto.randomUUID() };
        const attempt = createAttempt.current;
        const formatting = attempt.formatting.length ? [attempt.formatting] : [];
        const { note, notes } = await mutate("Saving note", () => createNote(attempt.title, attempt.content, attempt.key, ...formatting), "notes");
        const existingIds = new Set(listItems.map(note => note._id));
        const candidates = notes.filter(note => !existingIds.has(note._id) && note.title === attempt.title.trim() && note.content === attempt.content &&
          sameFormatting(note.formatting, attempt.formatting));
        // The older create response returns the library without naming the new ID.
        // A replay returns today's library, not the original created ID.
        // After a lost response, identical text cannot identify our saved note.
        // A one-note reply names the note, including when a retry is replayed.
        if (note) savedNote = note;
        else if (!createUncertain && candidates.length === 1) savedNote = candidates[0];
      }
      selectDraft(savedNote, Boolean(savedNote));
      setSaved(true);
      if (!savedNote) focus("search");
      else if (!draft.noteId) focus("title");
    } catch (failure) {
      if (session.current !== requestSession) return;
      const status = failure?.response?.status;
      const code = failure?.response?.data?.code;
      if (!draft.noteId) {
        const unknown = createUncertain || !status || status === 408 || status >= 500 || code === "CREATE_RETRY_EXPIRED";
        setCreateUncertain(unknown);
        if (!unknown) createAttempt.current = null;
        let message = "Couldn’t confirm the save. Your draft is still here. Try saving again.";
        if (code === "CREATE_RETRY_EXPIRED") message = "This save is too old to retry. Check your notes before making another copy.";
        else if (status === 401) message = "Your session expired. Copy your draft before logging in again.";
        else if (status === 429) message = "Too many saves. Wait before trying again.";
        else if (!unknown && fullMessage(failure)) message = fullMessage(failure) + " Your draft is still here.";
        else if (!unknown && status === 409) message = "Couldn’t add the note. Check whether your library has reached 200 notes.";
        setEditorError(message);
      } else if (code === "NOTE_CONFLICT" || status === 404) {
        setConflict(true);
        setComparison(null);
        setEditorError("Your draft is still here. This note changed or was deleted. Compare the saved version before trying again.");
      } else {
        const full = fullMessage(failure);
        setEditorError(full ? full + " Your draft is still here."
          : limitMessage(failure) || "Couldn’t confirm the save. Your draft is still here. Try saving again.");
      }
    }
  }

  async function compareLatest() {
    if (comparisonRequest.current || pendingMutation.current || !conflict) return;
    const requestSession = session.current;
    const controller = new AbortController();
    comparisonRequest.current = controller;
    setComparison({ status: "loading" });
    try {
      const { userNotes } = await getAllUserNotes(controller.signal);
      if (controller.signal.aborted || session.current !== requestSession) return;
      if (!Array.isArray(userNotes)) throw new Error("Invalid notes response.");
      const note = userNotes.find(item => item?._id === draft.noteId);
      const revision = note?.revision ?? 0;
      if (note && (typeof note.title !== "string" || typeof note.content !== "string" ||
        !Number.isSafeInteger(revision) || revision < 0 || revision >= Number.MAX_SAFE_INTEGER)) {
        throw new Error("Invalid note response.");
      }
      setComparison(note ? { status: "ready", note: { ...note, revision } } : { status: "missing" });
    } catch (failure) {
      if (!controller.signal.aborted && session.current === requestSession) setComparison({ status: "error", message: limitMessage(failure) });
    } finally {
      if (comparisonRequest.current === controller) comparisonRequest.current = null;
    }
  }

  function continueEditing() {
    if (comparison?.status !== "ready" || pendingMutation.current) return;
    const latest = comparison.note;
    setDraft(previous => ({ ...previous, revision: latest.revision, base: latest }));
    setConflict(false);
    setEditorError("");
    focus("body");
  }

  function confirmDelete() {
    if (!draft?.noteId || pendingMutation.current) return;
    setConfirmation({
      title: "Delete this note?",
      message: dirty ? "The note and its unsaved changes will be lost." : "This permanently deletes the note.",
      actionLabel: "Delete note",
      cancelLabel: "Keep note",
      action: deleteNote,
    });
  }

  async function deleteNote() {
    const requestSession = session.current;
    setDeleteError("");
    try {
      const { notes } = await mutate("Deleting note", () => deleteUserNote(draft.noteId, draft.revision), "userNotes");
      selectDraft(notes[0], false);
      focus("search");
    } catch (error) {
      if (session.current !== requestSession) return;
      setDeleteError(error?.response?.data?.code === "NOTE_CONFLICT"
        ? "This note changed. Delete didn’t go through. Copy any unsaved changes, then reload to see the latest note."
        : limitMessage(error) || "Couldn’t confirm the delete. Copy any unsaved changes, then reload and check your notes.");
    }
  }

  async function logout() {
    const requestSession = session.current;
    setLogoutStatus("pending");
    try {
      await auth.logout();
    } catch {
      if (session.current === requestSession) setLogoutStatus("error");
    }
  }

  useEffect(() => {
    if (auth?.status === "anonymous") navigate("/auth", { replace: true });
  }, [auth?.status, navigate]);

  useEffect(() => {
    if (!auth?.isLoggedIn) return;
    const owner = {};
    session.current = owner;
    setNotesStatus("loading");
    async function load() {
      try {
        const response = await getAllUserNotes();
        if (session.current !== owner) return;
        const notes = readLibrary(response.userNotes);
        setListItems(notes);
        const linked = notes.find(note => note._id === initialLinkedNote.current);
        initialLinkedNote.current = null;
        setDraft(linked || notes[0] ? startDraft(linked ?? notes[0]) : null);
        setNotesStatus("ready");
      } catch (failure) {
        if (session.current !== owner) return;
        setLoadError(limitMessage(failure));
        setNotesStatus("error");
      }
    }
    load();
    return () => {
      session.current = null;
      pendingMutation.current = null;
      comparisonRequest.current?.abort();
    };
  }, [auth?.isLoggedIn, loadAttempt]);

  if (auth?.status === "error") return <main className="bright-screen bright-page-message"><p role="alert">Unable to check your session.</p><button type="button" className="bright-primary" onClick={auth.refreshAuth}>Retry session check</button></main>;
  if (!auth?.isLoggedIn) return <SessionLoadingScreen waking={auth?.waking} />;

  const busy = Boolean(mutation) || logoutStatus === "pending";
  const canResearch = researchEnabled && notesStatus === "ready";
  const navDialog = blocked.state === "blocked" ? {
    title: busy ? "Note change in progress" : "Discard unsaved changes?",
    message: busy ? "Wait for the current change to finish." : "Changes to this note will be lost.",
    actionLabel: busy ? undefined : "Discard changes",
    cancelLabel: "Keep editing",
    action: blocked.proceed,
    close: blocked.reset,
  } : null;
  const prompt = navDialog ?? confirmation;
  const closePrompt = () => navDialog ? navDialog.close() : setConfirmation(null);

  return (
    <div ref={workspace} className={"bright-screen bright-workspace bright-workspace--" + (view === "research" ? "find" : view !== "notes" ? view : mobileEditor ? "editing" : "notes") +
      (view === "speak" || (view === "ask" && talking) ? " bright-workspace--voice" : "")}>
      <aside className="bright-sidebar">
        <div className="bright-brand"><AssignmentOutlinedIcon aria-hidden="true" />Note.</div>
        {view === "notes" && notesStatus === "ready" && <button type="button" className="bright-primary bright-new" disabled={busy} onClick={() => switchDraft(() => {
          selectDraft(blankNote);
          focus("title");
        })}>New note</button>}
        {margin.available && <div className="bright-ways">
          {recogniser() && <button type="button" disabled={busy} aria-current={view === "speak" ? "page" : undefined}
            onClick={() => setView("speak")}><MicIcon aria-hidden="true" />Speak</button>}
          <button type="button" disabled={busy} aria-current={view === "photo" ? "page" : undefined}
            onClick={() => setView("photo")}><PhotoCameraOutlinedIcon aria-hidden="true" />Photo</button>
        </div>}
        <nav aria-label="Workspace">
          <button type="button" aria-current={view === "notes" ? "page" : undefined} onClick={openNotesView}>
            <AssignmentOutlinedIcon aria-hidden="true" />All notes
          </button>
          {margin.available && <button type="button" aria-current={view === "ask" ? "page" : undefined} onClick={() => setView("ask")}>
            <QuestionAnswerOutlinedIcon aria-hidden="true" />Ask
          </button>}
          {canResearch && <button type="button" aria-current={view === "research" ? "page" : undefined} onClick={() => setView("research")}>
            <SearchIcon aria-hidden="true" />Find in notes
          </button>}
          {notesStatus === "ready" && <button type="button" aria-current={view === "ends" ? "page" : undefined} onClick={() => setView("ends")}>
            <TaskAltIcon aria-hidden="true" />Loose ends
          </button>}
        </nav>
        <details className="bright-profile">
          <summary aria-label={"Account for " + auth.username}>
            <span className="bright-avatar" aria-hidden="true">{auth.username?.charAt(0).toUpperCase()}</span>
            <span className="bright-profile-name">{auth.username}</span>
            <ExpandMoreIcon aria-hidden="true" />
          </summary>
          <div className="bright-profile-options">
            <RecoverySettings key={auth.sessionVersion} disabled={busy} />
            {margin.available && <button type="button" disabled={busy} onClick={event => {
              const menu = event.currentTarget.closest("details");
              if (menu) menu.open = false;
              setView("margin");
            }}>Margin and privacy</button>}
            <button type="button" disabled={busy} onClick={() => navigate("/privacy")}>Privacy</button>
            <button type="button" disabled={busy} onClick={() => navigate("/contact")}>Contact us</button>
            {auth.isOwner && <button type="button" disabled={busy} onClick={() => navigate("/inbox")}>Messages</button>}
            <button type="button" disabled={busy} onClick={event => {
              const menu = event.currentTarget.closest("details");
              if (menu) {
                menu.open = false;
                menu.querySelector("summary")?.focus();
              }
              spotlight.start();
            }}>Replay Notes tutorial</button>
            <button type="button" disabled={busy} onClick={() => {
              if (captured && !dirty) setConfirmation({
                title: "Discard unsaved changes?",
                message: "The words you haven’t saved will be lost.",
                actionLabel: "Discard changes",
                cancelLabel: "Keep editing",
                action: logout,
              });
              else switchDraft(logout);
            }}>{logoutStatus === "pending" ? <><LoadingIndicator />Logging out…</> : "Log out"}</button>
            {logoutStatus === "error" && <p role="alert">Couldn’t log out. Try again.</p>}
            <DeleteAccount disabled={busy} />
          </div>
        </details>
      </aside>

      <main className="bright-notes" hidden={view !== "notes"}>
        <section className="bright-library" aria-labelledby="bright-library-heading">
          <h1 id="bright-library-heading" className="bright-visually-hidden" tabIndex={-1} ref={libraryHeading}>All notes</h1>
          {auth.emailRecoveryEnabled && <RecoveryEmailSetup key={auth.sessionVersion} disabled={busy} />}
          {notesStatus === "loading" && <LibraryLoading />}
          {notesStatus === "error" && <div className="bright-library-message">
            <p role="alert">Your notes could not be loaded.{loadError && " " + loadError}</p>
            <button className="bright-primary" type="button" onClick={() => setLoadAttempt(count => count + 1)}>Retry loading notes</button>
          </div>}
          {notesStatus === "ready" && <>
            <div className="bright-search" role="search" aria-label="Search your notes">
              <SearchIcon aria-hidden="true" />
              <label htmlFor="notes-search" className="bright-visually-hidden">Search notes</label>
              <input id="notes-search" type="search" maxLength={200} value={query} placeholder="Search notes"
                ref={searchInput} onChange={event => setQuery(event.target.value)} />
              {query && <button className="bright-icon" type="button" aria-label="Clear search" onClick={() => {
                setQuery("");
                searchInput.current?.focus();
              }}><CloseIcon aria-hidden="true" /></button>}
            </div>
            {spotlight.invitation && !spotlight.open && <GuidedSpotlightInvitation onStart={spotlight.start} onSkip={spotlight.dismiss} />}
            <p className="bright-visually-hidden" role="status" aria-label="Notes shown">{visibleNotes.length} of {listItems.length} notes shown</p>
            {!draft && saved && <p className="bright-library-message" role="status">Note saved.</p>}
            {!listItems.length ? <p className="bright-library-message">No notes yet.</p>
              : !visibleNotes.length && <p className="bright-library-message">No notes match. Try a different word.</p>}
            <ul className="bright-list" aria-label="Your notes">
              {visibleNotes.map(note => <li key={note._id}>
                  <button type="button" className="bright-note-row" aria-labelledby={"bright-list-title-" + note._id}
                    aria-describedby={"bright-list-preview-" + note._id} aria-current={draft?.noteId === note._id ? "true" : undefined}
                    disabled={busy} onClick={() => openNote(note)}>
                    <strong id={"bright-list-title-" + note._id}>{note.title}</strong>
                    <span id={"bright-list-preview-" + note._id}>{note.content.slice(0, 200).split(/\r?\n/).map(line => line.trim()).filter(Boolean).reduce((text, line) => text ? text + (/[.,;:!?]$/.test(text) ? " " : ", ") + line : line, "")}</span>
                  </button>
                </li>)}
            </ul>
          </>}
        </section>
        <section className="bright-editor-pane" aria-label="Note editor" aria-busy={notesStatus === "loading"}>
          {!draft && notesStatus === "loading" && <EditorLoading />}
          {sourceNotice && <p className="margin-notice" role="alert">{sourceNotice}</p>}
          {draft && <NoteEditor remind={remind} notes={listItems} onOpenNote={openNote} draft={draft} setDraft={setDraft} dirty={dirty} saved={saved} busy={busy}
            mutation={mutation} error={editorError} deleteError={deleteError} createUncertain={createUncertain}
            conflict={conflict} comparison={comparison} onCompare={compareLatest} onContinue={continueEditing}
            titleRef={editorTitle} bodyRef={editorBody} active={view === "notes"} recheckSession={auth.refreshAuth} onBack={backToNotes} onSave={save} onDelete={confirmDelete}
            onTrace={canResearch && !researchPaused && draft.noteId ? () => {
              setTraceNote({ id: draft.noteId });
              setView("research");
            } : undefined} />}
          {!draft && notesStatus === "ready" && <p className="bright-editor-empty">{listItems.length ? "Choose a note to open it." : "Select New note to start writing."}</p>}
        </section>
      </main>

      {view === "ends" && <main className="bright-ends"><LooseEnds notes={listItems} /></main>}

      {margin.available && <>
        <main className="bright-margin" hidden={view !== "ask"}>
          <AskMargin margin={margin} notes={listItems} active={view === "ask"} readAloud={readAloud} onVoiceChange={setTalking}
            onOpenSource={openSource} onLeave={openNotesView} onSearch={() => {
              setView("notes");
              setMobileEditor(false);
              focus("search");
            }} />
        </main>
        {(view === "speak" || unsavedCapture.speak) && <main className="bright-margin" hidden={view !== "speak"}>
          <SpeakNote margin={margin} active={view === "speak"} busy={busy} onDirtyChange={speakDirty}
            onClose={() => closeCapture("speak")} onSave={note => saveCaptured("speak", note)} />
        </main>}
        {(view === "photo" || unsavedCapture.photo) && <main className="bright-margin" hidden={view !== "photo"}>
          <PhotoNote margin={margin} active={view === "photo"} busy={busy} onDirtyChange={photoDirty}
            onClose={() => closeCapture("photo")} onSave={note => saveCaptured("photo", note)} />
        </main>}
        {view === "margin" && <main className="bright-margin">
          <MarginSettings margin={margin} readAloud={readAloud} setReadAloud={setReadAloud} remind={remind} setRemind={setRemind} />
        </main>}
      </>}

      {canResearch && <div className="bright-find" hidden={view !== "research"}>
        {researchPaused ? <main className="research-folio" aria-labelledby="research-paused-heading">
          <h1 id="research-paused-heading">Find in notes</h1>
          <p role="alert">Find in notes is paused. Copy any unsaved drafts before reloading the page.</p>
          <button type="button" className="bright-primary" onClick={openNotesView}>Return to notes</button>
        </main> : <ResearchFolio notes={listItems} traceNote={traceNote} active={view === "research"}
          recheckSession={auth.refreshAuth} pauseResearch={() => {
            setTraceNote(null);
            setResearchPaused(true);
          }} />}
      </div>}

      {spotlight.open && <GuidedSpotlight workspace={workspace} onDismiss={spotlight.dismiss} />}
      <Dialog open={Boolean(prompt)} onClose={closePrompt} aria-labelledby="bright-dialog-title" aria-describedby="bright-dialog-message"
        PaperProps={{ className: "bright-screen bright-confirmation" }}>
        <DialogTitle id="bright-dialog-title">{prompt?.title}</DialogTitle>
        <DialogContent id="bright-dialog-message">{prompt?.message}</DialogContent>
        <DialogActions>
          <button type="button" className="bright-secondary" onClick={closePrompt}>{prompt?.cancelLabel}</button>
          {prompt?.actionLabel && <button type="button" className="bright-danger" onClick={() => {
            if (!navDialog) setConfirmation(null);
            prompt.action();
          }}>{prompt.actionLabel}</button>}
        </DialogActions>
      </Dialog>
    </div>
  );
}

export default App;

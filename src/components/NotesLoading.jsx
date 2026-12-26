import AssignmentOutlinedIcon from "@mui/icons-material/AssignmentOutlined";
import "./NotesLoading.css";

export function LoadingIndicator() {
  return <span className="notes-loading-indicator" aria-hidden="true" />;
}

export function SessionLoadingScreen({ waking = false }) {
  return <main className="bright-screen notes-session-loading">
    <div className="notes-session-loading-mark">
      <div className="bright-brand" aria-hidden="true"><AssignmentOutlinedIcon />Note.</div>
      <span className="notes-session-loading-rule" aria-hidden="true" />
      <p className="notes-loading-status" role="status"><LoadingIndicator />{waking ? "Waking things up... this can take up to a minute." : "Checking your session…"}</p>
    </div>
  </main>;
}

const noteRows = ["short", "medium", "long"];

export function LibraryLoading() {
  return <>
    <p className="notes-loading-status" role="status"><LoadingIndicator />Loading your notes…</p>
    <div className="notes-library-skeleton" aria-hidden="true">
      <div className="notes-library-skeleton-search"><span className="notes-skeleton-block" /></div>
      <ul className="bright-list">
        {noteRows.map(row => <li key={row} className={"notes-library-skeleton-" + row}>
          <div className="notes-library-skeleton-row">
            <span className="notes-skeleton-block" />
            <span className="notes-skeleton-block" />
          </div>
        </li>)}
      </ul>
    </div>
  </>;
}

export function EditorLoading() {
  return <div className="notes-editor-skeleton" aria-hidden="true">
    <div className="bright-editor-tools notes-editor-skeleton-toolbar">
      <span className="notes-skeleton-block notes-editor-skeleton-control" />
      <span className="notes-skeleton-block notes-editor-skeleton-control notes-editor-skeleton-save" />
    </div>
    <div className="notes-editor-skeleton-page">
      <span className="notes-skeleton-block notes-editor-skeleton-title" />
      <div className="notes-editor-skeleton-ruled">
        <span className="notes-skeleton-block" />
        <span className="notes-skeleton-block" />
        <span className="notes-skeleton-block" />
        <span className="notes-skeleton-block" />
      </div>
    </div>
  </div>;
}

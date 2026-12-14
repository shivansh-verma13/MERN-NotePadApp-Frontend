import AssignmentOutlinedIcon from "@mui/icons-material/AssignmentOutlined";
import "./NotesLoading.css";

export function LoadingIndicator() {
  return <span className="notes-loading-indicator" aria-hidden="true" />;
}

export function SessionLoadingScreen() {
  return <main className="bright-screen notes-session-loading">
    <div className="notes-session-loading-card">
      <div className="bright-brand" aria-hidden="true"><AssignmentOutlinedIcon />Note.</div>
      <p className="notes-loading-status" role="status"><LoadingIndicator />Checking your session…</p>
    </div>
  </main>;
}

export function LibraryLoading() {
  return <>
    <p className="notes-loading-status" role="status"><LoadingIndicator />Loading your notes…</p>
    <div className="notes-library-skeleton" aria-hidden="true">
      <div className="notes-skeleton-block notes-library-skeleton-search" />
      <ul className="bright-list">
        {[0, 1, 2].map(index => <li key={index}>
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
    <div className="notes-editor-skeleton-toolbar"><span className="notes-skeleton-block" /></div>
    <div className="notes-editor-skeleton-page">
      <span className="notes-skeleton-block notes-editor-skeleton-title" />
      <span className="notes-skeleton-block" />
      <span className="notes-skeleton-block" />
      <span className="notes-skeleton-block" />
    </div>
  </div>;
}

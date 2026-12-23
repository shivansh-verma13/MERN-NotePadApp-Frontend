import { useEffect, useRef } from "react";
import AssignmentOutlinedIcon from "@mui/icons-material/AssignmentOutlined";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import "./BrightNotebook.css";

// The paper page used outside the workspace: privacy, contact and the owner's inbox.
export default function PlainPage({ title, children }) {
  const signedIn = useAuth()?.isLoggedIn;
  const heading = useRef(null);
  useEffect(() => { heading.current?.focus(); }, []);

  return <div className="bright-screen bright-auth bright-privacy">
    <header className="bright-auth-header">
      <Link to="/" className="bright-brand"><AssignmentOutlinedIcon aria-hidden="true" />Note.</Link>
      <Link className="bright-privacy-back" to={signedIn ? "/notes" : "/auth"}>{signedIn ? "Back to your notes" : "Back to sign in"}</Link>
    </header>
    <main className="bright-privacy-sheet">
      <h1 tabIndex={-1} ref={heading}>{title}</h1>
      {children}
    </main>
  </div>;
}

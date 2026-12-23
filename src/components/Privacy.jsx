import { useEffect, useRef } from "react";
import AssignmentOutlinedIcon from "@mui/icons-material/AssignmentOutlined";
import { Link } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import "./BrightNotebook.css";

// Every sentence here describes what the code does today. Change it when the code changes.
export default function Privacy() {
  const signedIn = useAuth()?.isLoggedIn;
  const heading = useRef(null);
  useEffect(() => { heading.current?.focus(); }, []);

  return <div className="bright-screen bright-auth bright-privacy">
    <header className="bright-auth-header">
      <Link to="/" className="bright-brand"><AssignmentOutlinedIcon aria-hidden="true" />Note.</Link>
      <Link className="bright-privacy-back" to={signedIn ? "/notes" : "/auth"}>{signedIn ? "Back to your notes" : "Back to sign in"}</Link>
    </header>
    <main className="bright-privacy-sheet">
      <h1 tabIndex={-1} ref={heading}>Privacy</h1>
      <p>What Notes keeps, what it sends, and how to stop it.</p>

      <h2>What is stored</h2>
      <ul>
        <li>Your name, username and password. The password is kept only in a scrambled form that the app checks against.</li>
        <li>Your notes: titles, text and formatting, and which loose ends you have ticked.</li>
        <li>If you set them up, what is needed to recover your account: a scrambled copy of your recovery code, or your recovery email address. Recovery emails go out through an email delivery service.</li>
        <li>Your Margin choices and when you made them, and a daily count of how much you used it.</li>
        <li>Short-lived records that stop repeated guessing, double saves and reuse of a signed-out session.</li>
        <li>In this browser: a cookie that keeps you signed in for up to seven days, and a few settings, such as whether you have seen the tutorial.</li>
      </ul>
      <p>The app and its database run on services provided by other companies.</p>

      <h2>What is sent for processing</h2>
      <p>Margin features are off until you turn them on. When one is on, this is sent to an outside processing service:</p>
      <ul>
        <li><strong>Ask my notebook:</strong> your question, and your previous one for a follow-up, with the lines from your notes that match and the titles of those notes.</li>
        <li><strong>Tidy what you say:</strong> the words you spoke, as text.</li>
        <li><strong>Read photos of handwriting:</strong> the photo. It is made smaller first, which also leaves out its location and camera details. Notes does not save the photo.</li>
      </ul>
      <p>If you are offered a PDF summary, or ask Margin about passages you chose, your question and those passages are sent only when you press Send.</p>
      <p>A PDF you open stays on your device. Notes saves only the text you add.</p>

      <h2>Speaking to Notes</h2>
      <p>Your browser turns speech into text, and may use an online service to do it. This happens even before Margin tidies anything. If you would rather it did not, type instead.</p>

      <h2>The browser check</h2>
      <p>Creating an account, or signing in after several wrong tries, may show a check that you are a person. It is run by an outside service, which receives details about your browser and network address.</p>

      <h2>Turning things off</h2>
      <p>When Margin is available to you, open the account menu and choose <strong>Margin and privacy</strong>. Switch off any feature, or choose <strong>Turn everything off</strong>.</p>

      <h2>Deleting notes and your account</h2>
      <p>You can delete any note from its menu. To delete your account and every note in it, open the account menu, choose <strong>Delete account</strong> and enter your password. This can’t be undone. For questions about your data, write to <strong>[contact address]</strong>.</p>
    </main>
  </div>;
}

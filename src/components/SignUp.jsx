import { PasswordReset } from "./PasswordRecovery.jsx";
import { useEffect, useRef, useState } from "react";
import AssignmentOutlinedIcon from "@mui/icons-material/AssignmentOutlined";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { useAuth } from "../context/AuthContext";
import "./BrightNotebook.css";
import NotesFieldGuide from "./NotesFieldGuide";
import BrowserCheck from "./BrowserCheck";

const checkMessages = {
  "turnstile-required": "Complete the browser check, then try again.",
  "turnstile-failed": "The browser check did not pass. Try it again.",
  "turnstile-unavailable": "The browser check is unavailable. Try again shortly.",
  "accounts-full": "Sign-up is full right now.",
};

function accountError(error, fallback, registering = false) {
  const status = error?.response?.data?.status;
  // These come before the general 503 reply: no account was created.
  if (Object.hasOwn(checkMessages, status)) return checkMessages[status];
  if ([502, 503, 504].includes(error?.response?.status)
    || (!error?.response && ["ECONNABORTED", "ETIMEDOUT", "ERR_NETWORK"].includes(error?.code))) {
    return registering
      ? "Cannot reach Notes right now. Your account may have been created. Wait a minute, then try logging in before signing up again."
      : "Cannot reach Notes right now. Wait a minute, then try logging in again. Your details are still here.";
  }
  if (error?.response?.status !== 429) return fallback;
  const seconds = Number(error.response.headers?.["retry-after"]);
  return Number.isInteger(seconds) && seconds > 0 && seconds <= 900
    ? "Too many attempts. Try again in " + seconds + " seconds."
    : "Too many attempts. Wait a minute, then try again.";
}

export default function SignUp() {
  const [params, setParams] = useSearchParams();
  const resetting = params.get("mode") === "reset";
  const registering = params.get("mode") !== "login";
  const [accountId, setAccountId] = useState("");
  const [name, setName] = useState("");
  const [username, setUsername] = useState("");
  const [password, setPassword] = useState("");
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState("");
  // Signing in asks for the browser check only after the server says so.
  const [loginCheck, setLoginCheck] = useState(false);
  const [checkToken, setCheckToken] = useState("");
  const [attempts, setAttempts] = useState(0);
  const submitting = useRef(false);
  const title = useRef(null);
  const auth = useAuth();
  const navigate = useNavigate();
  const action = registering ? "Create account" : "Log in";

  useEffect(() => {
    if (auth?.isLoggedIn) navigate("/notes", { replace: true });
  }, [auth?.isLoggedIn, navigate]);

  async function submit(event) {
    event.preventDefault();
    if (submitting.current) return;
    submitting.current = true;
    setPending(true);
    setErrorMessage("");
    const check = checkToken ? [checkToken] : [];
    try {
      if (registering) await auth.register(name, username, password, ...check);
      else if (check.length) await auth.login(username, password, accountId.trim() || undefined, ...check);
      else if (accountId) await auth.login(username, password, accountId.trim());
      else await auth.login(username, password);
    } catch (error) {
      const data = error?.response?.data;
      if (!registering && (data?.turnstile === "required" || data?.status?.startsWith?.("turnstile-"))) setLoginCheck(true);
      if (registering && error?.response?.status === 409) {
        setErrorMessage("Username is unavailable. Choose another username and try again.");
      } else {
        setErrorMessage(accountError(error, registering
          ? "Could not create your account. Check your details and try again."
          : "Could not log in. Check your username and password and try again.", registering));
      }
    } finally {
      submitting.current = false;
      setPending(false);
      // A token works once, whatever the reply was.
      setCheckToken("");
      setAttempts(count => count + 1);
    }
  }

  function switchMode() {
    setErrorMessage("");
    setLoginCheck(false);
    setParams(registering ? { mode: "login" } : {}, { replace: true });
    title.current?.focus();
  }

  return (
    <div className="bright-screen bright-auth">
      <header className="bright-auth-header">
        <Link to="/" className="bright-brand"><AssignmentOutlinedIcon aria-hidden="true" />Note.</Link>
        {!resetting && <NotesFieldGuide dialog />}
      </header>
      <main className="bright-auth-main">
        <div className="bright-auth-card">
          {resetting ? <PasswordReset onBack={() => setParams({ mode: "login" }, { replace: true })} /> : <>
          <h1 tabIndex={-1} ref={title}>{action}</h1>
          <form aria-label={action} aria-busy={pending} onSubmit={submit}>
            {registering && <div className="bright-field">
              <label htmlFor="bright-name">Name</label>
              <input id="bright-name" autoComplete="name" required maxLength={100} name="name" value={name}
                onChange={event => setName(event.target.value)} />
            </div>}
            <div className="bright-field">
              <label htmlFor="bright-username">Username</label>
              <input id="bright-username" autoComplete="username" required maxLength={100} name="username"
                autoCapitalize="none" spellCheck={false} value={username} onChange={event => setUsername(event.target.value)} />
            </div>
            <div className="bright-field">
              <label htmlFor="bright-password">Password</label>
              <input id="bright-password" autoComplete={registering ? "new-password" : "current-password"}
                required minLength={registering ? 12 : 6} maxLength={72} name="password" type="password" value={password}
                aria-describedby={registering ? "bright-password-help" : undefined}
                onChange={event => setPassword(event.target.value)} />
              {registering && <p id="bright-password-help">Use at least 12 characters.</p>}
            </div>
            {!registering && <details className="notes-recovery-extra"><summary>Trouble signing in?</summary><div className="bright-field">
              <label htmlFor="notes-login-account-id">Account ID (optional)</label>
              <input id="notes-login-account-id" value={accountId} onChange={event => setAccountId(event.target.value)} maxLength={24} pattern="[a-f0-9]{24}" />
            </div></details>}
            {(registering || loginCheck) && <BrowserCheck key={registering ? "sign-up" : "sign-in"}
              action={registering ? "sign-up" : "sign-in"} attempts={attempts} onToken={setCheckToken} />}
            {errorMessage && <p className="bright-auth-error" role="alert">{errorMessage}</p>}
            <button className="bright-primary" type="submit" disabled={pending}>
              {pending ? registering ? "Creating account…" : "Logging in…" : action}
            </button>
          </form>
          <p className="bright-auth-switch">
            {registering ? "Already have an account?" : "New here?"}{" "}
            <button type="button" disabled={pending} onClick={switchMode}>{registering ? "Log in" : "Create account"}</button>
          </p>
          {!registering && <button className="bright-forgot" type="button" disabled={pending} onClick={() => { setPassword(""); setErrorMessage(""); setParams({ mode: "reset" }); }}>Forgot password?</button>}
          </>}
          <p className="bright-auth-privacy"><Link to="/privacy">Privacy</Link><Link to="/contact">Contact us</Link></p>
        </div>
      </main>
    </div>
  );
}

import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import {
  getEmailRecoveryCapability, getEmailRecoverySettings, enrollRecoveryEmail,
  requestEmailReset, verifyRecoveryEmail, confirmEmailReset,
} from "../helpers/api-communicators";
import { BUSY_MESSAGE, isBusy } from "../helpers/busy";
import "./BrightNotebook.css";
import "./PasswordRecovery.css";
import "./EmailRecovery.css";

const tokenPattern = /^[a-f0-9]{24}\.[A-Za-z0-9_-]{43}$/;

function useSubmission() {
  const active = useRef(false);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState(null);
  async function submit(request, success, error) {
    if (active.current) return;
    active.current = true;
    setPending(true);
    setMessage(null);
    try {
      const result = await request();
      setMessage({ type: "status", text: success });
      return result;
    } catch (failure) {
      const status = failure?.response?.status;
      const text = isBusy(failure) ? BUSY_MESSAGE : status === 429 ? "Too many attempts. Wait a few minutes and try again." : error(status);
      setMessage({ type: "alert", text });
      return null;
    } finally {
      active.current = false;
      setPending(false);
    }
  }
  return { pending, message, submit, clear: () => setMessage(null) };
}

function Notice({ message }) {
  return message ? <p role={message.type}>{message.text}</p> : null;
}

export function EmailResetOption() {
  const [available, setAvailable] = useState(false);
  useEffect(() => {
    const controller = new AbortController();
    Promise.resolve().then(() => getEmailRecoveryCapability(controller.signal)).then(result => {
      if (!controller.signal.aborted) setAvailable(result.enabled === true);
    }).catch(() => {});
    return () => controller.abort();
  }, []);
  return available ? <p className="notes-recovery-switch"><Link to="/account/recovery?action=request">Use a verified email instead</Link></p> : null;
}

function RequestReset() {
  const task = useSubmission();
  const [sent, setSent] = useState(false);
  async function handle(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const accountId = String(fields.get("accountId") || "").trim();
    const result = await task.submit(
      () => requestEmailReset(fields.get("username"), fields.get("email"), accountId || undefined),
      "If those details match a verified recovery email, a reset link will be sent.",
      () => "Email recovery is unavailable right now. Try again later or use a saved recovery code.",
    );
    if (result) setSent(true);
  }
  return <>
    <h1>Email me a reset link</h1>
    <p>Use the username and recovery email you previously verified. If you used an account ID at sign-in, include it here too.</p>
    {!sent && <form aria-label="Request a reset link" onSubmit={handle} aria-busy={task.pending}>
      <div className="bright-field"><label htmlFor="email-reset-username">Username</label><input id="email-reset-username" name="username" autoComplete="username" maxLength={100} required disabled={task.pending} /></div>
      <div className="bright-field"><label htmlFor="email-reset-address">Verified recovery email</label><input id="email-reset-address" name="email" type="email" autoComplete="email" maxLength={254} required disabled={task.pending} /></div>
      <details className="notes-recovery-extra"><summary>Trouble signing in?</summary><div className="bright-field"><label htmlFor="email-reset-account">Account ID (optional)</label><input id="email-reset-account" name="accountId" minLength={24} maxLength={24} pattern="[a-f0-9]{24}" disabled={task.pending} /></div></details>
      <button className="bright-primary" type="submit" disabled={task.pending}>{task.pending ? "Requesting link…" : "Send reset link"}</button>
    </form>}
    <Notice message={task.message} />
  </>;
}

function LinkAction({ action, token }) {
  const task = useSubmission();
  const [finished, setFinished] = useState(false);
  const [validation, setValidation] = useState("");
  const verifying = action === "verify";
  async function handle(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const password = String(fields.get("password") ?? "");
    if (!verifying && password !== fields.get("confirmation")) {
      setValidation("The passwords don’t match.");
      return;
    }
    if (!verifying && new TextEncoder().encode(password).length > 72) {
      setValidation("Use a shorter password.");
      return;
    }
    setValidation("");
    const result = await task.submit(
      () => verifying ? verifyRecoveryEmail(token) : confirmEmailReset(token, password),
      verifying ? "Your recovery email is verified." : "Your password has been changed. Sign in again with your new password.",
      status => status === 400 ? "This link is invalid, expired, or already used." :
        status === 422 ? "Use at least 15 characters and no more than 72 UTF-8 bytes." : "Could not finish. Try again later.",
    );
    if (result) setFinished(true);
  }
  return <>
    <h1>{verifying ? "Verify recovery email" : "Choose a new password"}</h1>
    {!token ? <p role="alert">Open the full link from your email. If it expired, request a new one.</p> :
      !finished && <form aria-label={verifying ? "Verify recovery email" : "Set a new password"} onSubmit={handle} aria-busy={task.pending}>
        {verifying ? <p>Confirm this address for password recovery. This won’t sign you into Notes.</p> : <>
          <div className="bright-field"><label htmlFor="email-reset-password">New password</label><input id="email-reset-password" name="password" type="password" autoComplete="new-password" minLength={15} maxLength={72} required disabled={task.pending} /></div>
          <div className="bright-field"><label htmlFor="email-reset-confirm">Confirm new password</label><input id="email-reset-confirm" name="confirmation" type="password" autoComplete="new-password" minLength={15} maxLength={72} required disabled={task.pending} /></div>
          {validation && <p role="alert">{validation}</p>}
        </>}
        <button className="bright-primary" type="submit" disabled={task.pending}>{task.pending ? "Checking link…" : verifying ? "Verify email" : "Change password"}</button>
      </form>}
    <Notice message={task.message} />
    {!verifying && !finished && <p><Link to="/account/recovery?action=request">Request a new email link</Link></p>}
  </>;
}

function RecoveryAction({ action, hash }) {
  const [token] = useState(() => {
    const secret = new URLSearchParams(hash.slice(1)).get("token");
    return tokenPattern.test(secret ?? "") ? secret : null;
  });
  useEffect(() => {
    if (hash && window.location.hash === hash) {
      window.history.replaceState(window.history.state, "", window.location.pathname + window.location.search);
    }
  }, [hash]);
  return action === "request" ? <RequestReset /> : <LinkAction action={action} token={token} />;
}

export default function EmailRecoveryPage() {
  const location = useLocation();
  const action = new URLSearchParams(location.search).get("action");
  const selected = ["verify", "reset"].includes(action) ? action : "request";
  return <div className="bright-screen bright-auth">
    <div className="bright-auth-header"><Link to="/" className="bright-brand">Note.</Link></div>
    <main className="bright-auth-main">
      <div className="bright-auth-card notes-recovery">
        <RecoveryAction key={location.key} action={selected} hash={location.hash} />
        <p className="notes-recovery-switch"><a href="/auth?mode=login">Back to log in</a> · <a href="/auth?mode=reset">Use a saved recovery code</a></p>
      </div>
    </main>
  </div>;
}

export function RecoveryEmailSetup({ disabled }) {
  const dialog = useRef(null);
  const form = useRef(null);
  const task = useSubmission();
  const [info, setInfo] = useState(null);
  const [dismissed, setDismissed] = useState(false);
  const [sent, setSent] = useState(false);
  useEffect(() => {
    let controller;
    function refresh() {
      controller?.abort();
      const current = new AbortController();
      controller = current;
      getEmailRecoverySettings(current.signal).then(result => {
        if (!current.signal.aborted) setInfo(result);
      }).catch(() => {});
    }
    refresh();
    window.addEventListener("focus", refresh);
    return () => { controller?.abort(); window.removeEventListener("focus", refresh); };
  }, []);
  if (!info?.enabled) return null;
  async function handle(event) {
    event.preventDefault();
    const fields = new FormData(event.currentTarget);
    const result = await task.submit(
      () => enrollRecoveryEmail(fields.get("email"), fields.get("password")),
      "Check your inbox. Your address won’t be used for recovery until you verify it.",
      status => status === 401 ? "Current password is incorrect or your session expired." :
        status === 409 ? "This address is already verified." : status === 422 ? "Enter a valid email address." : "Could not send the link. Try again shortly.",
    );
    if (result) { form.current?.reset(); setSent(true); }
  }
  const prompt = !info.email && !dismissed;
  return <div className={"notes-email-setup" + (prompt ? " notes-email-setup--prompt" : "")}>
    {prompt && <p>Add a verified email so you can get back into Notes if you forget your password.</p>}
    <button type="button" className="bright-secondary" disabled={disabled} onClick={() => dialog.current?.showModal()}>{info.email ? "Manage recovery email" : "Set up recovery email"}</button>
    {prompt && <button type="button" className="bright-secondary" onClick={() => setDismissed(true)}>Not now</button>}
    <dialog ref={dialog} className="notes-recovery-dialog" aria-labelledby="notes-email-setup-heading"
      onCancel={event => { if (task.pending) event.preventDefault(); }}
      onClose={() => { form.current?.reset(); task.clear(); setSent(false); }}>
      <h2 id="notes-email-setup-heading">Recovery email</h2>
      {info.email && <p>Verified address: <strong>{info.email}</strong></p>}
      <p>We’ll send a link to confirm your address. Your existing recovery options stay available until you verify a new email.</p>
      {!sent && <form ref={form} aria-label="Set up recovery email" onSubmit={handle} aria-busy={task.pending}>
        <div className="bright-field"><label htmlFor="notes-recovery-email">Email address</label><input id="notes-recovery-email" name="email" type="email" autoComplete="email" required maxLength={254} disabled={task.pending} /></div>
        <div className="bright-field"><label htmlFor="notes-recovery-current">Current password</label><input id="notes-recovery-current" name="password" type="password" autoComplete="current-password" required maxLength={72} disabled={task.pending} /></div>
        <button className="bright-primary" type="submit" disabled={task.pending}>{task.pending ? "Sending link…" : "Send verification link"}</button>
      </form>}
      <Notice message={task.message} />
      <button className="bright-secondary" type="button" disabled={task.pending} onClick={() => dialog.current?.close()}>Close</button>
    </dialog>
  </div>;
}

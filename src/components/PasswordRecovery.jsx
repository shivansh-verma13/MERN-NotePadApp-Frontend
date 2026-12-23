import { EmailResetOption } from "./EmailRecovery";
import { useRef, useState } from "react";
import { createRecoveryCode, resetAccountPassword } from "../helpers/api-communicators";
import { BUSY_MESSAGE, isBusy } from "../helpers/busy";
import "./PasswordRecovery.css";

function CodeReceipt({ code }) {
  return <div className="notes-recovery-receipt" role="status">
    <p>Save this new one-time code somewhere private. It won’t be shown again.</p>
    <code>{code}</code>
    <p>The part before the dot is your account ID. You can use it with your username to identify your account when signing in.</p>
  </div>;
}

function useRecoveryRequest() {
  const [pending, setPending] = useState(false);
  const pendingRef = useRef(false);
  const [error, setError] = useState("");
  const [newCode, setNewCode] = useState("");
  async function run(action, errorText) {
    if (pendingRef.current) return;
    pendingRef.current = true;
    setPending(true);
    setError("");
    try {
      const { code } = await action();
      if (typeof code !== "string" || !/^[a-f0-9]{24}\.[A-Za-z0-9_-]{43}$/.test(code)) throw new Error("Invalid response");
      setNewCode(code);
    } catch (failure) {
      const status = failure.response?.status;
      setError(isBusy(failure) ? BUSY_MESSAGE : status === 429 ? "Too many attempts. Wait and try again." : status ? errorText(status) : "Couldn’t connect. Try again.");
    } finally {
      pendingRef.current = false;
      setPending(false);
    }
  }
  function clear() { setError(""); setNewCode(""); }
  return { pending, error, newCode, run, clear };
}

export function PasswordReset({ onBack }) {
  const request = useRecoveryRequest();
  const [code, setCode] = useState("");
  const [password, setPassword] = useState("");
  const [confirmation, setConfirmation] = useState("");
  const [validation, setValidation] = useState("");
  function reset(event) {
    event.preventDefault();
    if (password !== confirmation) return setValidation("Passwords don’t match.");
    if (password.length < 12) return setValidation("Use at least 12 characters.");
    if (new TextEncoder().encode(password).length > 72) return setValidation("Use a shorter password.");
    setValidation("");
    void request.run(async () => {
      const result = await resetAccountPassword(code.trim(), password);
      setCode(""); setPassword(""); setConfirmation("");
      return result;
    }, status => status === 400 ? "That recovery code is invalid or has already been used." :
      status === 422 ? "Use at least 12 characters and no more than 72 UTF-8 bytes." : "Couldn’t reset your password. Try again.");
  }
  return <div className="notes-recovery">
    <h1>{request.newCode ? "Password reset" : "Reset password"}</h1>
    {request.newCode ? <CodeReceipt code={request.newCode} /> : <>
      <p>Use the recovery code you saved from your Notes account. If you never generated one, this app cannot verify your identity to reset the password.</p>
      <form onSubmit={reset} aria-label="Reset password" aria-busy={request.pending}>
        <div className="bright-field"><label htmlFor="notes-reset-code">Recovery code</label>
          <input id="notes-reset-code" value={code} onChange={event => setCode(event.target.value)} required maxLength={80} autoCapitalize="none" autoComplete="off" spellCheck={false} disabled={request.pending} /></div>
        <div className="bright-field"><label htmlFor="notes-reset-password">New password</label>
          <input id="notes-reset-password" value={password} onChange={event => setPassword(event.target.value)} type="password" autoComplete="new-password" minLength={12} maxLength={72} required disabled={request.pending} aria-describedby="notes-reset-password-help" />
          <p id="notes-reset-password-help">Use at least 12 characters.</p></div>
        <div className="bright-field"><label htmlFor="notes-reset-confirm">Confirm new password</label>
          <input id="notes-reset-confirm" value={confirmation} onChange={event => setConfirmation(event.target.value)} type="password" autoComplete="new-password" minLength={12} maxLength={72} required disabled={request.pending} /></div>
        {(validation || request.error) && <p role="alert">{validation || request.error}</p>}
        <button className="bright-primary" type="submit" disabled={request.pending}>{request.pending ? "Resetting password…" : "Reset password"}</button>
      </form>
    </>}
    {!request.newCode && <EmailResetOption />}
    <button className="bright-primary notes-recovery-back" type="button" onClick={onBack} disabled={request.pending}>Back to log in</button>
  </div>;
}

export function RecoverySettings({ disabled }) {
  const [password, setPassword] = useState("");
  const request = useRecoveryRequest();
  const dialog = useRef(null);

  function generate(event) {
    event.preventDefault();
    void request.run(async () => {
      const result = await createRecoveryCode(password);
      setPassword("");
      return result;
    }, status => status === 401 ? "Current password is incorrect or your session expired." : "Couldn’t generate a recovery code. Try again.");
  }

  return <>
    <button type="button" disabled={disabled} onClick={() => dialog.current?.showModal()}>Password recovery</button>
    <dialog ref={dialog} className="notes-recovery-dialog" aria-labelledby="notes-recovery-heading"
      onCancel={event => { if (request.pending) event.preventDefault(); }}
      onClose={() => { request.clear(); setPassword(""); }}>
      <h2 id="notes-recovery-heading">Password recovery</h2>
      {request.newCode ? <CodeReceipt code={request.newCode} /> : <>
        <p>Get a backup code in case you forget your password. Generating a new code invalidates the previous one.</p>
        <form onSubmit={generate} aria-busy={request.pending}>
          <div className="bright-field"><label htmlFor="notes-recovery-password">Current password</label>
            <input id="notes-recovery-password" type="password" autoComplete="current-password" value={password}
              onChange={event => setPassword(event.target.value)} required maxLength={72} disabled={request.pending} /></div>
          {request.error && <p role="alert">{request.error}</p>}
          <button type="submit" disabled={request.pending}>{request.pending ? "Generating…" : "Generate recovery code"}</button>
        </form>
      </>}
      <button type="button" disabled={request.pending} onClick={() => dialog.current?.close()}>Close</button>
    </dialog>
  </>;
}

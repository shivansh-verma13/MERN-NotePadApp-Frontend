import {useRef,useState} from "react";
import {useAuth} from "../context/AuthContext";
import MeetingExportConsent from "./MeetingExportConsent";

function PopupSignIn({onSignedIn}) {
  const auth=useAuth();
  const [pending,setPending]=useState(false);
  const [error,setError]=useState("");
  const submitting=useRef(false);
  async function signIn(event) {
    event.preventDefault();
    if (submitting.current) return;
    const form=event.currentTarget;
    const data=new FormData(form);
    const username=String(data.get("username")??"").trim();
    const password=String(data.get("password")??"");
    const accountId=String(data.get("accountId")??"").trim();
    if (!username || !password || (accountId&&!/^[a-f0-9]{24}$/.test(accountId))) {
      setError("Check your Notes account details.");
      return;
    }
    submitting.current=true;
    setPending(true);
    setError("");
    try {
      if (accountId) await auth.login(username,password,accountId);
      else await auth.login(username,password);
      form.reset();
      await onSignedIn();
    } catch {
      setError("Couldn’t sign in to Notes. Check your details and try again.");
    } finally {submitting.current=false;setPending(false);}
  }
  if (auth?.status==="loading") return <p role="status">Checking your Notes session…</p>;
  if (auth?.isLoggedIn) return <button type="button" onClick={onSignedIn}>Retry checking this recap</button>;
  return <form aria-label="Sign in to Notes" aria-busy={pending} onSubmit={signIn}>
    <p>Your Notes sign-in stays in this window.</p>
    <label htmlFor="meeting-export-username">Notes username</label>
    <input id="meeting-export-username" name="username" autoComplete="username" required maxLength={100} disabled={pending}/>
    <label htmlFor="meeting-export-password">Notes password</label>
    <input id="meeting-export-password" name="password" type="password" autoComplete="current-password" required maxLength={72} disabled={pending}/>
    <details><summary>Use a Notes account ID</summary>
      <label htmlFor="meeting-export-account">Account ID (optional)</label>
      <input id="meeting-export-account" name="accountId" maxLength={24} pattern="[a-f0-9]{24}" disabled={pending}/>
    </details>
    {error&&<p role="alert">{error}</p>}
    <button type="submit" disabled={pending}>{pending?"Signing in…":"Sign in to Notes"}</button>
  </form>;
}

export default function MeetingExportPilot(props) {
  return <MeetingExportConsent {...props} renderSignIn={({onSignedIn})=><PopupSignIn onSignedIn={onSignedIn}/>}/>;
}

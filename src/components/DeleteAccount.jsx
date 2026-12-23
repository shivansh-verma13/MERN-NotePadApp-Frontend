import { useState } from "react";
import Dialog from "@mui/material/Dialog";
import DialogActions from "@mui/material/DialogActions";
import DialogContent from "@mui/material/DialogContent";
import DialogTitle from "@mui/material/DialogTitle";
import { useAuth } from "../context/AuthContext";
import { BUSY_MESSAGE, isBusy } from "../helpers/busy";

const failure = error => {
  const status = error?.response?.status;
  if (status === 400 || status === 403) return "That password didn’t match. Your account was not deleted.";
  if (status === 409) return "Your account changed. Sign in again, then retry.";
  if (isBusy(error)) return BUSY_MESSAGE;
  if (status === 429) return "Too many tries. Wait a while, then try again.";
  return "Couldn’t confirm the deletion. Reload and try signing in to check.";
};

export default function DeleteAccount({ disabled }) {
  const auth = useAuth();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [pending, setPending] = useState(false);

  const close = () => {
    if (pending) return;
    setOpen(false);
    setPassword("");
    setError("");
  };

  const submit = async event => {
    event.preventDefault();
    if (pending || !password) return;
    setPending(true);
    setError("");
    try {
      await auth.deleteAccount(password);
    } catch (problem) {
      setError(failure(problem));
      setPending(false);
    }
  };

  return <>
    <button type="button" className="bright-delete-account" disabled={disabled} onClick={event => {
      const menu = event.currentTarget.closest("details");
      if (menu) {
        menu.open = false;
        menu.querySelector("summary")?.focus();
      }
      setOpen(true);
    }}>Delete account</button>
    <Dialog open={open} onClose={close} aria-labelledby="delete-account-title" aria-describedby="delete-account-message"
      PaperProps={{ className: "bright-screen bright-confirmation" }}>
      <form onSubmit={submit}>
        <DialogTitle id="delete-account-title">Delete your account?</DialogTitle>
        <DialogContent>
          <p id="delete-account-message">This permanently deletes your account and every note in it, including anything not saved. It can’t be undone.</p>
          <label className="bright-delete-password">Your password
            <input type="password" autoComplete="current-password" required value={password} disabled={pending}
              onChange={event => setPassword(event.target.value)} />
          </label>
          {error && <p role="alert" className="bright-delete-error">{error}</p>}
        </DialogContent>
        <DialogActions>
          <button type="button" className="bright-secondary" disabled={pending} onClick={close}>Keep my account</button>
          <button type="submit" className="bright-danger" disabled={pending || !password}>{pending ? "Deleting…" : "Delete account"}</button>
        </DialogActions>
      </form>
    </Dialog>
  </>;
}

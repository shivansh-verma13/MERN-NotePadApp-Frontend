import AssignmentIcon from "@mui/icons-material/Assignment";
import { useAuth } from "../context/AuthContext";
import { Link } from "react-router-dom";
import toast from "react-hot-toast";

export default function Heading({ view, onNavigate, researchEnabled }) {
  const auth = useAuth();

  async function handleLogout() {
    try {
      toast.loading("Signing out…", { id: "logout" });
      await auth.logout();
      toast.success("Signed out", { id: "logout" });
    } catch {
      toast.error("Unable to sign out. Try again.", { id: "logout" });
    }
  }

  return (
    <header className="folio-header">
      <Link to="/" className="folio-brand"><AssignmentIcon aria-hidden="true" /> Note.</Link>
      {researchEnabled && <nav aria-label="Workspace">
        <button type="button" aria-current={view === "notes" ? "page" : undefined}
          onClick={() => onNavigate("notes")}>Notes</button>
        <button type="button" aria-current={view === "research" ? "page" : undefined}
          onClick={() => onNavigate("research")}>Research</button>
      </nav>}
      {auth?.isLoggedIn && <button className="folio-logout" type="button" onClick={handleLogout}>LOGOUT</button>}
    </header>
  );
}

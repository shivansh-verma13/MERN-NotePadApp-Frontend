import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { checkAuth, userLogin, userDeleteAccount, userLogout, userSignUp } from "../helpers/api-communicators";
import { setNaturalVoice } from "../helpers/speech";

const AuthContext = createContext(null);
const SESSION_EPOCH_KEY = "notes.session-epoch";

function readEpoch() {
  try {
    return window.localStorage.getItem(SESSION_EPOCH_KEY);
  } catch {
    return null;
  }
}

export const AuthProvider = ({ children }) => {
  const [username, setUsername] = useState("");
  const [emailRecoveryEnabled, setEmailRecoveryEnabled] = useState(false);
  const [status, setStatus] = useState("loading");
  const [isOwner, setIsOwner] = useState(false);
  const generation = useRef(0);
  const epoch = useRef(null);
  const [sessionVersion, setSessionVersion] = useState(0);

  const refreshAuth = useCallback(async () => {
    const attempt = ++generation.current;
    setUsername("");
    setStatus("loading");
    try {
      const data = await checkAuth();
      if (attempt !== generation.current) return;
      setUsername(data.name);
      setEmailRecoveryEnabled(data.emailRecoveryEnabled === true);
      setIsOwner(data.inbox === true);
      setSessionVersion(previous => previous + 1);
      setStatus("authenticated");
    } catch (error) {
      if (attempt !== generation.current) return;
      setStatus(error.response?.status === 401 ? "anonymous" : "error");
    }
  }, []);

  useEffect(() => {
    function syncEpoch(next) {
      if (next === epoch.current) return;
      epoch.current = next;
      refreshAuth();
    }
    function handleStorage(event) {
      if (event.key === SESSION_EPOCH_KEY) syncEpoch(event.newValue);
      if (event.key === null) syncEpoch(readEpoch());
    }
    function checkEpoch() {
      syncEpoch(readEpoch());
    }

    epoch.current = readEpoch();
    refreshAuth();
    window.addEventListener("storage", handleStorage);
    window.addEventListener("focus", checkEpoch);
    window.addEventListener("pageshow", checkEpoch);
    return () => {
      generation.current += 1;
      window.removeEventListener("storage", handleStorage);
      window.removeEventListener("focus", checkEpoch);
      window.removeEventListener("pageshow", checkEpoch);
    };
  }, [refreshAuth]);

  function finishAuth(attempt) {
    try {
      // Only signal that the shared cookie changed. No identity or content is stored.
      const next = window.crypto.randomUUID();
      window.localStorage.setItem(SESSION_EPOCH_KEY, next);
      epoch.current = next;
    } catch {
      // The current tab remains functional if storage is unavailable.
    }
    if (attempt !== generation.current) {
      // A delayed successful response can still have changed the shared cookie.
      refreshAuth();
      throw new Error("Your session changed. Try again.");
    }
  }

  const login = async (username, password, accountId, turnstileToken) => {
    const attempt = ++generation.current;
    const extra = turnstileToken ? [accountId, turnstileToken] : accountId ? [accountId] : [];
    const data = await userLogin(username, password, ...extra);
    finishAuth(attempt);
    // The next person on this browser has not agreed to an online voice.
    setNaturalVoice(false);
    setUsername(data.name);
    setEmailRecoveryEnabled(data.emailRecoveryEnabled === true);
    setIsOwner(data.inbox === true);
    setSessionVersion(previous => previous + 1);
    setStatus("authenticated");
  };

  const register = async (name, username, password, turnstileToken) => {
    const attempt = ++generation.current;
    const data = await userSignUp(name, username, password, ...(turnstileToken ? [turnstileToken] : []));
    finishAuth(attempt);
    // The next person on this browser has not agreed to an online voice.
    setNaturalVoice(false);
    setIsOwner(false);
    setUsername(data.userName);
    setEmailRecoveryEnabled(data.emailRecoveryEnabled === true);
    setSessionVersion(previous => previous + 1);
    setStatus("authenticated");
  };

  const logout = async () => {
    const attempt = ++generation.current;
    await userLogout();
    finishAuth(attempt);
    // The next person on this browser has not agreed to an online voice.
    setNaturalVoice(false);
    setUsername("");
    setStatus("anonymous");
  };

  const deleteAccount = async password => {
    await userDeleteAccount(password);
    finishAuth(++generation.current);
    // The next person on this browser has not agreed to an online voice.
    setNaturalVoice(false);
    setUsername("");
    setStatus("anonymous");
  };

  return <AuthContext.Provider value={{ username, isOwner: isOwner && status === "authenticated", sessionVersion, status, emailRecoveryEnabled, isLoggedIn: status === "authenticated", refreshAuth, login, register, logout, deleteAccount }}>{children}</AuthContext.Provider>;
};
export const useAuth = () => useContext(AuthContext);

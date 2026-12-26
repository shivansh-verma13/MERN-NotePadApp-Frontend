import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { checkAuth, userLogin, userDeleteAccount, userLogout, userSignUp } from "../helpers/api-communicators";
import { setNaturalVoice } from "../helpers/speech";
import { pause } from "../helpers/busy";

const AuthContext = createContext(null);
const SESSION_EPOCH_KEY = "notes.session-epoch";
// A sleeping server can take about a minute to answer.
const WAKE_MS = 75000;
const RETRY_MS = 3000;
// A check this slow is most likely waiting for the server to wake.
const SLOW_MS = 5000;

// No reply at all, or a gateway saying the server is not there yet.
const asleep = error => !error.response || [502, 503, 504].includes(error.response.status);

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
  const [waking, setWaking] = useState(false);
  const checking = useRef(false);
  const generation = useRef(0);
  const epoch = useRef(null);
  const [sessionVersion, setSessionVersion] = useState(0);

  const refreshAuth = useCallback(async () => {
    const attempt = ++generation.current;
    const started = Date.now();
    setUsername("");
    setStatus("loading");
    setWaking(false);
    checking.current = true;
    const slow = setTimeout(() => { if (attempt === generation.current) setWaking(true); }, SLOW_MS);
    try {
      for (;;) {
        try {
          const data = await checkAuth();
          if (attempt !== generation.current) return;
          setUsername(data.name);
          setEmailRecoveryEnabled(data.emailRecoveryEnabled === true);
          setIsOwner(data.inbox === true);
          setSessionVersion(previous => previous + 1);
          setStatus("authenticated");
          return;
        } catch (error) {
          if (attempt !== generation.current) return;
          if (!asleep(error) || Date.now() - started >= WAKE_MS) {
            setStatus(error.response?.status === 401 ? "anonymous" : "error");
            return;
          }
          setWaking(true);
          await pause(RETRY_MS);
          if (attempt !== generation.current) return;
        }
      }
    } finally {
      clearTimeout(slow);
      if (attempt === generation.current) checking.current = false;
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

  // A sign-in attempt that fails must not leave an interrupted session check unfinished.
  const attemptSignIn = async (attempt, request) => {
    try {
      return await request();
    } catch (error) {
      if (attempt === generation.current && checking.current) refreshAuth();
      throw error;
    }
  };

  const login = async (username, password, accountId, turnstileToken) => {
    const attempt = ++generation.current;
    const extra = turnstileToken ? [accountId, turnstileToken] : accountId ? [accountId] : [];
    const data = await attemptSignIn(attempt, () => userLogin(username, password, ...extra));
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
    const data = await attemptSignIn(attempt, () => userSignUp(name, username, password, ...(turnstileToken ? [turnstileToken] : [])));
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

  return <AuthContext.Provider value={{ username, waking: waking && status === "loading", isOwner: isOwner && status === "authenticated", sessionVersion, status, emailRecoveryEnabled, isLoggedIn: status === "authenticated", refreshAuth, login, register, logout, deleteAccount }}>{children}</AuthContext.Provider>;
};
export const useAuth = () => useContext(AuthContext);

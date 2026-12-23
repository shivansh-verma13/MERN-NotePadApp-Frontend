import { useCallback, useEffect, useRef, useState } from "react";
import { getMarginSettings, setMarginFeature } from "./api-communicators";
import { marginFailure } from "./margin";
import { localVoice, recogniser, startLevelMeter, worksOnDevice } from "./speech";

const FEATURES = ["ask", "photo", "tidy"];
const readSettings = data => data?.available === true && FEATURES.every(name => data.features?.[name]) ? data : null;

/** What Margin offers this account. Anything but a clear yes hides it. */
export function useMarginSettings(ready, recheckSession) {
  const [settings, setSettings] = useState(null);

  useEffect(() => {
    if (!ready) return;
    const controller = new AbortController();
    const started = Date.now();
    let timer;
    async function load() {
      try {
        const data = await getMarginSettings(controller.signal);
        if (!controller.signal.aborted) setSettings(readSettings(data));
      } catch (error) {
        if (controller.signal.aborted) return;
        const status = error?.response?.status;
        if (status === 401) recheckSession?.();
        // A sleeping server can take about a minute to answer.
        else if ([502, 503, 504].includes(status) && Date.now() - started < 60000) timer = setTimeout(load, 3000);
      }
    }
    load();
    return () => {
      controller.abort();
      clearTimeout(timer);
    };
  }, [ready, recheckSession]);

  const change = useCallback(async (feature, on) => {
    const data = await setMarginFeature(feature, on, settings.features[feature].version);
    setSettings(readSettings(data));
  }, [settings]);

  const patch = useCallback((feature, values) => setSettings(current => current && {
    ...current, features: { ...current.features, [feature]: { ...current.features[feature], ...values } },
  }), []);

  const fail = useCallback(failure => {
    if (failure.kind === "not-available") setSettings(null);
    if (failure.kind === "signed-out") recheckSession?.();
    if (failure.kind === "old-version" || failure.kind === "consent-needed") {
      getMarginSettings().then(data => setSettings(readSettings(data)), () => {});
    }
  }, [recheckSession]);

  return { available: Boolean(settings), features: settings?.features, resetsAt: settings?.resetsAt, change, patch, fail };
}

/** One request at a time, with a note when the server is slow to wake. */
export function useMarginRequest() {
  const [pending, setPending] = useState(false);
  const [waking, setWaking] = useState(false);
  const current = useRef(null);
  const timer = useRef(null);

  const finish = useCallback(() => {
    current.current = null;
    clearTimeout(timer.current);
    setPending(false);
    setWaking(false);
  }, []);

  const cancel = useCallback(() => {
    current.current?.abort();
    finish();
  }, [finish]);

  useEffect(() => () => {
    current.current?.abort();
    clearTimeout(timer.current);
  }, []);

  /** Resolves to null when another request is running or this one was cancelled. */
  const run = useCallback(async request => {
    if (current.current) return null;
    const controller = new AbortController();
    current.current = controller;
    setPending(true);
    timer.current = setTimeout(() => setWaking(true), 3000);
    try {
      const data = await request(controller.signal);
      return controller.signal.aborted ? null : { data };
    } catch (error) {
      return controller.signal.aborted ? null : { failure: marginFailure(error) };
    } finally {
      if (current.current === controller) finish();
    }
  }, [finish]);

  return { pending, waking, run, cancel };
}

/** A device setting that is on until the person turns it off. */
export function usePreference(key) {
  const [on, setOn] = useState(() => {
    try { return window.localStorage.getItem(key) !== "off"; } catch { return true; }
  });
  const set = useCallback(next => {
    setOn(next);
    try { window.localStorage.setItem(key, next ? "on" : "off"); } catch { /* kept for this visit only */ }
  }, [key]);
  return [on, set];
}

export function useLocalVoice() {
  const [voice, setVoice] = useState(localVoice);
  const [speaking, setSpeaking] = useState(null);
  const turn = useRef(0);

  useEffect(() => {
    const synth = window.speechSynthesis;
    if (!synth) return;
    const update = () => setVoice(localVoice());
    update();
    synth.addEventListener?.("voiceschanged", update);
    return () => synth.removeEventListener?.("voiceschanged", update);
  }, []);

  const stop = useCallback(() => {
    turn.current += 1;
    window.speechSynthesis?.cancel();
    setSpeaking(null);
  }, []);

  const speak = useCallback((id, parts) => {
    const chosen = localVoice();
    if (!chosen || !parts.length) return;
    stop();
    const mine = turn.current;
    const done = () => { if (turn.current === mine) setSpeaking(null); };
    parts.forEach((part, index) => {
      const utterance = new window.SpeechSynthesisUtterance(part);
      utterance.voice = chosen;
      utterance.lang = chosen.lang;
      if (index === parts.length - 1) utterance.onend = done;
      utterance.onerror = done;
      window.speechSynthesis.speak(utterance);
    });
    setSpeaking(id);
  }, [stop]);

  useEffect(() => () => { window.speechSynthesis?.cancel(); }, []);

  return { available: Boolean(voice), speaking, speak, stop };
}

const problems = {
  "not-allowed": "The microphone is blocked. Allow it in your browser’s site settings, then try again.",
  "service-not-allowed": "Speech isn’t allowed in this browser. You can use your keyboard’s microphone instead.",
  "audio-capture": "No microphone was found.",
  network: "Speech needs a connection right now. Check yours and try again.",
};
const silence = "I didn’t hear anything. Try again, a little closer to the microphone.";

/** Listens until told to stop. The words stay in the page. */
export function useDictation(orb) {
  const [listening, setListening] = useState(false);
  const [text, setText] = useState("");
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState("");
  const [ended, setEnded] = useState(false);
  const session = useRef(null);
  const heard = useRef("");
  const level = useCallback(value => orb.current?.style.setProperty("--level", value.toFixed(3)), [orb]);

  const end = useCallback((mine, message = "") => {
    if (session.current !== mine) return;
    session.current = null;
    clearInterval(mine.clock);
    clearTimeout(mine.fallback);
    clearTimeout(mine.bump);
    mine.stopMeter?.();
    setListening(false);
    if (message) setError(message);
    // Set when the browser ended it, not the person.
    if (!mine.stopped) setEnded(true);
    heard.current = mine.words().trim();
    mine.resolve?.(heard.current);
  }, []);

  const cancel = useCallback(() => {
    const mine = session.current;
    if (!mine) return;
    mine.wanted = false;
    mine.stopped = true;
    mine.recognition?.abort();
    end(mine);
  }, [end]);

  useEffect(() => cancel, [cancel]);

  const start = useCallback(() => {
    const Recognition = recogniser();
    if (!Recognition || session.current) return;
    const lang = navigator.language || "en-IN";
    const mine = { wanted: true, kept: "", live: "", silent: 0, words: () => (mine.kept + " " + mine.live).trim() };
    session.current = mine;
    setText("");
    setError("");
    setSeconds(0);
    setEnded(false);
    heard.current = "";
    setListening(true);

    function open(local) {
      if (session.current !== mine) return;
      const recognition = new Recognition();
      mine.recognition = recognition;
      recognition.lang = lang;
      recognition.continuous = true;
      recognition.interimResults = true;
      if (local) recognition.processLocally = true;
      recognition.onresult = event => {
        let final = "";
        let interim = "";
        for (const result of Array.from(event.results)) {
          if (result.isFinal) final += result[0].transcript;
          else interim += result[0].transcript;
        }
        mine.silent = 0;
        mine.final = final;
        mine.live = (final + interim).replace(/\s+/g, " ").trim();
        setText(mine.words());
        level(0.7);
        clearTimeout(mine.bump);
        mine.bump = setTimeout(() => level(0), 250);
      };
      recognition.onerror = event => {
        if (event.error === "no-speech" || event.error === "aborted") return;
        mine.wanted = false;
        end(mine, problems[event.error] ?? "Speech stopped working. Please try again.");
      };
      recognition.onend = () => {
        if (session.current !== mine) return;
        mine.kept = mine.words();
        mine.live = "";
        // Browsers stop on their own after a pause; keep going until asked to stop.
        if (mine.wanted && ++mine.silent < 5) open(local);
        else end(mine, mine.kept ? "" : silence);
      };
      try { recognition.start(); }
      catch { end(mine, "Speech couldn’t start. Please try again."); }
    }

    mine.clock = setInterval(() => setSeconds(value => value + 1), 1000);
    mine.stopMeter = startLevelMeter(level);
    if (typeof Recognition.available === "function") worksOnDevice(Recognition, lang).then(open);
    else open(false);
  }, [end, level]);

  /** Stops listening and resolves with everything heard. */
  const stop = useCallback(() => {
    const mine = session.current;
    // It may have ended on its own; what it heard is still wanted.
    if (!mine) return Promise.resolve(heard.current);
    mine.wanted = false;
    mine.stopped = true;
    return new Promise(resolve => {
      mine.resolve = resolve;
      // Some browsers never report the end; do not leave the person waiting.
      mine.fallback = setTimeout(() => end(mine), 2000);
      if (mine.recognition) mine.recognition.stop();
      else end(mine);
    });
  }, [end]);

  return { listening, ended, text, seconds, error, start, stop, cancel };
}

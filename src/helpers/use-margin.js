import { useCallback, useEffect, useRef, useState } from "react";
import { getMarginSettings, getMarginVoice, setMarginFeature, setMarginVoice } from "./api-communicators";
import { createClipPlayer, createClips } from "./hosted-voice";
import { marginFailure } from "./margin";
import { secondsOf } from "./spoken";
import { localVoice, recogniser, startLevelMeter, worksOnDevice } from "./speech";
import { createTurnListener } from "./turn-listener";

const FEATURES = ["ask", "photo", "tidy"];
const readVoice = data => data?.available === true && typeof data.on === "boolean" ? data : null;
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

  // Asked for separately: a server without the hosted voice leaves everything else as it was.
  const [hostedVoice, setHostedVoice] = useState(null);
  const offered = Boolean(settings);
  useEffect(() => {
    if (!offered) return;
    const controller = new AbortController();
    (async () => {
      try {
        const data = await getMarginVoice(controller.signal);
        if (!controller.signal.aborted) setHostedVoice(readVoice(data));
      } catch { /* the browser's voice is used */ }
    })();
    return () => controller.abort();
  }, [offered]);

  const changeVoice = useCallback(async on => {
    setHostedVoice(readVoice(await setMarginVoice(on, hostedVoice.version)));
  }, [hostedVoice]);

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

  return { available: Boolean(settings), features: settings?.features, resetsAt: settings?.resetsAt, change, patch, fail,
    voice: offered ? hostedVoice : null, changeVoice };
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

/**
 * Says an answer aloud: in the hosted voice when `hosted`, otherwise, and whenever
 * that fails, in the browser's own. One thing is said at a time.
 */
export function useVoice(hosted, phrasesVersion) {
  const [local, setLocal] = useState(localVoice);
  const [speaking, setSpeaking] = useState(null);
  const current = useRef(null);
  const clips = useRef(null);
  const version = useRef(phrasesVersion);
  const player = useRef(null);
  version.current = phrasesVersion;
  clips.current ??= createClips(() => version.current);
  player.current ??= createClipPlayer();

  useEffect(() => {
    const synth = window.speechSynthesis;
    if (!synth) return;
    const update = () => setLocal(localVoice());
    update();
    synth.addEventListener?.("voiceschanged", update);
    return () => synth.removeEventListener?.("voiceschanged", update);
  }, []);

  const halt = useCallback(() => {
    current.current?.controller.abort();
    current.current = null;
    player.current.stop();
    window.speechSynthesis?.cancel();
    setSpeaking(null);
  }, []);

  const stop = useCallback(() => {
    halt();
    clips.current.cancel();
  }, [halt]);

  useEffect(() => {
    const [audio, stored] = [player.current, clips.current];
    return () => {
      current.current?.controller.abort();
      current.current = null;
      stored.clear();
      audio.close();
      window.speechSynthesis?.cancel();
    };
  }, []);

  const primed = useRef(false);

  /** Call from a tap, before anything is waited for, or a phone will not play the reply. */
  const unlock = useCallback(() => {
    if (hosted) player.current.unlock();
    // The browser's voice needs its own first word from a tap, in case it has to take over.
    if (!primed.current && window.speechSynthesis && window.SpeechSynthesisUtterance) {
      primed.current = true;
      window.speechSynthesis.speak(new window.SpeechSynthesisUtterance(""));
    }
  }, [hosted]);

  /** Fetches fixed lines ahead of time, so the first one starts at once. */
  const prepare = useCallback(parts => {
    if (hosted) clips.current.prepare(parts);
  }, [hosted]);

  const finish = useCallback(turn => {
    if (current.current !== turn) return;
    current.current = null;
    setSpeaking(null);
  }, []);

  const sayLocally = useCallback((turn, parts) => {
    const chosen = localVoice();
    if (!chosen) return void finish(turn);
    turn.local = turn.sounding = true;
    parts.forEach((part, index) => {
      const utterance = new window.SpeechSynthesisUtterance(part.text);
      utterance.voice = chosen;
      utterance.lang = chosen.lang;
      if (index === parts.length - 1) {
        turn.last = utterance;
        utterance.onend = () => { if (turn.last === utterance) finish(turn); };
      }
      utterance.onerror = () => finish(turn);
      window.speechSynthesis.speak(utterance);
    });
  }, [finish]);

  // Asks for the parts of a reply in order, each once the one before it has all come. Two at once
  // slow each other down, and the one being heard would break off in the middle of a word.
  const fill = useCallback(turn => {
    if (turn.asking || turn.failed || current.current !== turn || clips.current.usedUp()) return;
    const part = turn.queue.find(item => !turn.clips.has(item));
    if (!part) return;
    const sound = clips.current.get(part);
    turn.clips.set(part, sound);
    turn.asking = true;
    sound.whole.then(() => {
      turn.asking = false;
      fill(turn);
    }, () => {
      // The browser will take over when this part is reached, so ask for no more.
      turn.failed = true;
    });
  }, []);

  const play = useCallback(async turn => {
    turn.playing = true;
    while (turn.queue.length) {
      const [part] = turn.queue;
      try {
        fill(turn);
        const sound = turn.clips.get(part) ?? clips.current.get(part);
        await sound.begun;
        if (current.current !== turn) return;
        await player.current.play(sound, {
          signal: turn.controller.signal, seconds: secondsOf(part), onStart: () => { turn.sounding = true; },
        });
        if (current.current !== turn) return;
        turn.queue.shift();
      } catch (error) {
        if (current.current !== turn) return;
        if (error?.name !== "NotAllowedError") clips.current.forget(part);
        // The rest of this reply is read by the browser, so two voices never talk at once.
        sayLocally(turn, turn.queue.splice(0));
        return;
      }
    }
    turn.playing = false;
    finish(turn);
  }, [fill, finish, sayLocally]);

  /** `after` lets what is already being said finish first. Returns the turn: `sounding` is true once it has been heard. */
  const speak = useCallback((id, parts, { after = false } = {}) => {
    const useHosted = hosted && !clips.current.usedUp();
    if ((!useHosted && !localVoice()) || !parts.length) return null;
    let turn = after ? current.current : null;
    if (!turn) {
      halt();
      turn = { controller: new AbortController(), queue: [], local: !useHosted, playing: false, sounding: false, clips: new Map(), asking: false, failed: false };
      current.current = turn;
      if (useHosted) player.current.unlock();
    }
    setSpeaking(id);
    if (turn.local) sayLocally(turn, parts);
    else {
      turn.queue.push(...parts);
      if (turn.playing) fill(turn);
      else play(turn);
    }
    return turn;
  }, [hosted, halt, fill, play, sayLocally]);

  return { available: hosted || Boolean(local), speaking, speak, stop, unlock, prepare };
}

const problems = {
  "not-allowed": "The microphone is blocked. Allow it in your browser’s site settings, then try again.",
  "service-not-allowed": "Speech isn’t allowed in this browser. You can use your keyboard’s microphone instead.",
  "audio-capture": "No microphone was found.",
  network: "Speech needs a connection right now. Check yours and try again.",
};
const silence = "I didn’t hear anything. Try again, a little closer to the microphone.";

// This long with no new words means the person has finished, when nothing better can tell.
export const QUIET_MS = 1800;
// How long to wait out a pause that was judged to be mid-sentence, so it never listens for ever.
export const CAP_MS = 3000;
// New words after that judgement: the person may still be talking, too softly to be noticed.
export const LATE_MS = 800;
// Judged finished: a moment for the last words to arrive.
const SETTLE_MS = 150;
// How long to wait for a browser that does not report the end of listening. A question already
// heard in full needs little.
const END_MS = 2000;
const END_HEARD_MS = 800;
// Browsers send the same words again with capitals and full stops. That is not more talking.
const sameWords = (a, b) => a === b || bare(a) === bare(b);
const bare = text => text.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim();

/** Listens until told to stop, or, given `onQuiet`, until the person goes quiet. The words stay in the page. */
export function useDictation(orb, { onQuiet } = {}) {
  const [listening, setListening] = useState(false);
  const [text, setText] = useState("");
  const [seconds, setSeconds] = useState(0);
  const [error, setError] = useState("");
  const [ended, setEnded] = useState(false);
  const session = useRef(null);
  const heard = useRef("");
  const quiet = useRef(onQuiet);
  quiet.current = onQuiet;
  const turns = useRef(null);
  const level = useCallback(value => orb.current?.style.setProperty("--level", value.toFixed(3)), [orb]);

  const end = useCallback((mine, message = "") => {
    if (session.current !== mine) return;
    session.current = null;
    clearInterval(mine.clock);
    clearTimeout(mine.fallback);
    clearTimeout(mine.bump);
    clearTimeout(mine.quiet);
    mine.stopMeter?.();
    mine.stopTurns?.();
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
  useEffect(() => () => turns.current?.close(), []);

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

    // `finished` is the latest judgement of the pause the person is in; null when there is none.
    function wait() {
      clearTimeout(mine.quiet);
      if (!quiet.current || mine.stopped || !mine.words()) return;
      const after = mine.finished === true ? (mine.more ? LATE_MS : SETTLE_MS) : mine.finished === false ? CAP_MS : QUIET_MS;
      mine.quiet = setTimeout(() => quiet.current?.(), after);
    }
    const judged = finished => {
      if (session.current !== mine) return;
      mine.finished = finished;
      mine.more = false;
      wait();
    };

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
        const before = mine.live;
        const wordsBefore = mine.words();
        mine.live = (final + interim).replace(/\s+/g, " ").trim();
        const more = !sameWords(mine.words(), wordsBefore);
        if (mine.finished === true && before && more) mine.more = true;
        setText(mine.words());
        if (more) wait();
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
    // Only a question ends by itself, so only then is the model loaded.
    if (quiet.current) {
      turns.current ??= createTurnListener();
      mine.stopTurns = turns.current.listen({ onVerdict: judged, onSpeech: () => judged(null) });
    }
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
    clearTimeout(mine.quiet);
    return new Promise(resolve => {
      mine.resolve = resolve;
      // Some browsers never report the end; do not leave the person waiting.
      mine.fallback = setTimeout(() => end(mine), quiet.current && mine.words() ? END_HEARD_MS : END_MS);
      if (mine.recognition) mine.recognition.stop();
      else end(mine);
    });
  }, [end]);

  return { listening, ended, text, seconds, error, start, stop, cancel };
}

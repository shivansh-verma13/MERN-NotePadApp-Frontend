import { speakMargin } from "./api-communicators";
import { pause } from "./busy";
import { canPlayLive, playLive } from "./live-sound";
import { createPhraseCache } from "./phrase-cache";

// Room for a long answer in short parts, and the fixed lines.
const KEPT = 48;
// How long to wait before asking again when earlier parts are still being made.
export const BUSY_MS = 2000;
// Longer than the server waits, so its answer arrives. Past this the browser's voice takes over.
const FIRST_SOUND_MS = 25000;
const NEXT_SOUND_MS = 10000;

/** A clip that may still be arriving. `begun` resolves with its first sound, `whole` with all of it. */
function createSound() {
  const listeners = new Set();
  const settled = {};
  const promise = name => {
    const made = new Promise((resolve, reject) => { settled[name] = { resolve, reject }; });
    // Not every clip that is asked for is listened to.
    made.catch(() => {});
    return made;
  };
  const tell = () => listeners.forEach(listener => listener());
  const sound = {
    type: "", chunks: [], firstAt: null, lastAt: null, ended: false, blob: null,
    begun: promise("begun"),
    whole: promise("whole"),
    add(chunk) {
      sound.chunks.push(chunk);
      sound.lastAt = performance.now();
      sound.firstAt ??= sound.lastAt;
      settled.begun.resolve();
      tell();
    },
    end(blob = new Blob(sound.chunks, { type: sound.type })) {
      if (!blob.size) return sound.fail(new Error("No sound came back."));
      sound.blob = blob;
      sound.ended = true;
      settled.begun.resolve();
      settled.whole.resolve(blob);
      return tell();
    },
    fail(error) {
      settled.begun.reject(error);
      settled.whole.reject(error);
    },
    follow(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
  return sound;
}

/**
 * Clips of the hosted voice, kept in memory so hearing one again costs nothing. Fixed lines are
 * kept in the browser too, under what `version` returns.
 */
export function createClips(version = () => null) {
  const kept = new Map();
  const phrases = createPhraseCache(version);
  let controller = new AbortController();
  let usedUpUntil = 0;

  async function ask(body, signal) {
    for (let left = 1; ; left--) {
      try {
        return await speakMargin(body, signal);
      } catch (error) {
        const data = error?.response?.status === 429 ? error.response.data : null;
        // Once the allowance is gone, stop asking until it comes back.
        if (data?.status === "used-up") usedUpUntil = Date.parse(data.resetsAt) || 0;
        // A busy refusal costs nothing, and there will be room in a moment.
        if (data?.status !== "busy" || !left) throw error;
        await pause(BUSY_MS);
        signal.throwIfAborted();
      }
    }
  }

  async function receive(sound, body, parent) {
    // One signal for the person stopping it and for a server that goes quiet.
    const request = new AbortController();
    const stop = () => request.abort();
    parent.addEventListener("abort", stop);
    let timer = setTimeout(stop, FIRST_SOUND_MS);
    try {
      parent.throwIfAborted();
      const reply = await ask(body, request.signal);
      sound.type = reply.headers?.get("Content-Type")?.split(";")[0] ?? "";
      const reader = reply.body?.getReader?.();
      if (!reader) return sound.end(await reply.blob());
      for (;;) {
        const { value, done } = await reader.read();
        if (done) return sound.end();
        clearTimeout(timer);
        timer = setTimeout(stop, NEXT_SOUND_MS);
        if (value.length) sound.add(value);
      }
    } finally {
      clearTimeout(timer);
      parent.removeEventListener("abort", stop);
    }
  }

  async function fetchClip(sound, part, signal) {
    const saved = part.phrase ? await phrases.load(part.phrase) : null;
    if (saved?.size) {
      sound.type = saved.type;
      return sound.end(saved);
    }
    if (!part.phrase && !part.ticket) throw new Error("Nothing proves these words may be spoken.");
    await receive(sound, part.phrase ? { phrase: part.phrase } : { text: part.text, ticket: part.ticket }, signal);
    if (part.phrase && sound.blob) phrases.save(part.phrase, sound.blob);
  }

  const keyOf = part => part.phrase ?? part.ticket ?? part.text;

  function get(part) {
    const key = keyOf(part);
    let sound = kept.get(key);
    if (!sound) {
      sound = createSound();
      kept.set(key, sound);
      if (kept.size > KEPT) kept.delete(kept.keys().next().value);
      sound.whole.catch(() => { if (kept.get(key) === sound) kept.delete(key); });
      fetchClip(sound, part, controller.signal).catch(sound.fail);
    }
    return sound;
  }

  function cancel() {
    controller.abort();
    controller = new AbortController();
    for (const [key, sound] of kept) if (!sound.ended) kept.delete(key);
  }

  return {
    get,
    /** Gets fixed lines ready one after another, so they are never in the way of an answer. */
    async prepare(parts) {
      const { signal } = controller;
      for (const part of parts) {
        if (signal.aborted) return;
        try { await get(part).whole; } catch { return; }
      }
    },
    /** For a fixed line that would not play, so that it is fetched again next time. Those are free. */
    forget(part) {
      if (!part.phrase) return;
      kept.delete(part.phrase);
      phrases.drop(part.phrase);
    },
    usedUp: () => Date.now() < usedUpUntil,
    cancel,
    clear() {
      cancel();
      kept.clear();
    },
  };
}

// A tenth of a second of nothing, as a WAV file.
function silence() {
  const samples = 800;
  const view = new DataView(new ArrayBuffer(44 + samples));
  const word = (at, text) => [...text].forEach((letter, index) => view.setUint8(at + index, letter.charCodeAt(0)));
  word(0, "RIFF");
  view.setUint32(4, 36 + samples, true);
  word(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true);
  view.setUint32(28, 8000, true);
  view.setUint16(32, 1, true);
  view.setUint16(34, 8, true);
  word(36, "data");
  view.setUint32(40, samples, true);
  new Uint8Array(view.buffer, 44).fill(128);
  return new Blob([view.buffer], { type: "audio/wav" });
}

/**
 * One audio element for every clip. iPhones let an element play later only if it
 * was first played from a tap, so it is made once and reused.
 */
export function createClipPlayer() {
  let element;
  let release;
  let settle;

  function load(blob) {
    release?.();
    const url = URL.createObjectURL(blob);
    release = () => URL.revokeObjectURL(url);
    element.src = url;
  }

  /** Starts on the first sound where the browser can, and otherwise once all of it is here. */
  async function start(sound, total) {
    const mine = settle;
    if (!sound.ended && canPlayLive(sound.type)) {
      release?.();
      const live = playLive(element, sound, total);
      release = live.close;
      try { return await live.ready; } catch { /* played whole, below */ }
    }
    const blob = await sound.whole;
    if (settle === mine) load(blob);
  }

  function stop() {
    element?.pause();
    settle?.();
  }

  return {
    unlock() {
      if (!window.Audio) return;
      stop();
      element ??= new window.Audio();
      load(silence());
      // Stopped by the first real clip, which is fine.
      element.play()?.catch(() => {});
    },
    /**
     * Resolves when the clip ends or is stopped; rejects if it cannot be played. `seconds` is
     * about how long it is, and `onStart` is called once it is heard.
     */
    play(sound, { signal, seconds, onStart }) {
      return new Promise((resolve, reject) => {
        if (signal.aborted) return resolve();
        stop();
        element ??= new window.Audio();
        const finish = error => {
          if (settle !== end) return;
          settle = undefined;
          element.onended = element.onerror = null;
          if (error) {
            element.pause();
            reject(error);
          } else resolve();
        };
        const end = () => finish();
        settle = end;
        // Lost half way: the rest will not come, so another voice takes over.
        sound.whole.catch(finish);
        start(sound, seconds).then(() => {
          if (settle !== end) return undefined;
          element.onended = end;
          element.onerror = () => finish(new Error("The clip could not be played."));
          return element.play().then(() => { if (settle === end) onStart(); });
        }).catch(finish);
      });
    },
    stop,
    close() {
      stop();
      release?.();
      release = undefined;
    },
  };
}

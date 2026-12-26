import { speakMargin } from "./api-communicators";
import { pause } from "./busy";

// Room for a long answer in short parts, and the fixed lines.
const KEPT = 48;
// How long to wait before asking again when earlier parts are still being made.
export const BUSY_MS = 2000;

const refusal = async error => error?.response?.status === 429
  ? error.response.data?.text?.().then(JSON.parse).catch(() => null)
  : null;

/** Clips of the hosted voice, kept in memory so hearing one again costs nothing. */
export function createClips() {
  const kept = new Map();
  const pending = new Map();
  let controller = new AbortController();
  let usedUpUntil = 0;

  async function ask(body, signal) {
    for (let left = 1; ; left--) {
      try {
        return await speakMargin(body, signal);
      } catch (error) {
        const data = await refusal(error);
        // Once the allowance is gone, stop asking until it comes back.
        if (data?.status === "used-up") usedUpUntil = Date.parse(data.resetsAt) || 0;
        // A busy refusal costs nothing, and there will be room in a moment.
        if (data?.status !== "busy" || !left) throw error;
        await pause(BUSY_MS);
        signal.throwIfAborted();
      }
    }
  }

  async function fetchClip(key, part, signal) {
    const body = part.phrase ? { phrase: part.phrase } : { text: part.text, ticket: part.ticket };
    if (!part.phrase && !part.ticket) throw new Error("Nothing proves these words may be spoken.");
    const audio = await ask(body, signal);
    if (!audio?.size) throw new Error("No sound came back.");
    signal.throwIfAborted();
    kept.set(key, audio);
    if (kept.size > KEPT) kept.delete(kept.keys().next().value);
    return audio;
  }

  function cancel() {
    controller.abort();
    controller = new AbortController();
    pending.clear();
  }

  return {
    get(part) {
      const key = part.phrase ?? part.ticket ?? part.text;
      if (kept.has(key)) return Promise.resolve(kept.get(key));
      let request = pending.get(key);
      if (!request) {
        request = fetchClip(key, part, controller.signal);
        pending.set(key, request);
        const done = () => { if (pending.get(key) === request) pending.delete(key); };
        request.then(done, done);
      }
      return request;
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
  let url;
  let settle;

  function load(blob) {
    element ??= new window.Audio();
    if (url) URL.revokeObjectURL(url);
    url = URL.createObjectURL(blob);
    element.src = url;
  }

  function stop() {
    element?.pause();
    settle?.();
  }

  return {
    unlock() {
      if (!window.Audio) return;
      stop();
      load(silence());
      // Stopped by the first real clip, which is fine.
      element.play()?.catch(() => {});
    },
    /** Resolves when the clip ends or is stopped; rejects if it cannot be played. */
    play(blob, signal) {
      return new Promise((resolve, reject) => {
        if (signal.aborted) return resolve();
        stop();
        load(blob);
        const finish = error => {
          settle = undefined;
          element.onended = element.onerror = null;
          if (error) reject(error);
          else resolve();
        };
        settle = () => finish();
        element.onended = () => finish();
        element.onerror = () => finish(new Error("The clip could not be played."));
        element.play().catch(error => { if (settle) finish(error); });
      });
    },
    stop,
    close() {
      stop();
      if (url) URL.revokeObjectURL(url);
      url = undefined;
    },
  };
}

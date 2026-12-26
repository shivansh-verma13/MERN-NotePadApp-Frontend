// Listens beside speech recognition and judges, at each pause, whether the person has finished.
// Everything stays on the device. If any part of it is missing or fails, nothing is reported,
// and the caller's own timer decides.
import { sharesMicrophone } from "./recorder";

export const PAUSE_MS = 250;
const VOICE_MS = 90;
const KEPT_SECONDS = 8;

/** Finds pauses by loudness, measured against the quietest the room has recently been. */
export function createPauseDetector() {
  let floor = 0.003;
  let loud = 0;
  let quiet = 0;
  let talking = false;
  /** Returns "speech" when talking starts, "pause" once it has stopped, otherwise null. */
  return (block, ms) => {
    let sum = 0;
    for (const sample of block) sum += sample * sample;
    const level = Math.sqrt(sum / block.length);
    floor = Math.min(Math.max(level, 0.001), floor * Math.exp(ms / 3000));
    if (level > Math.max(floor * 3, 0.008)) {
      loud += ms;
      quiet = 0;
      if (talking || loud < VOICE_MS) return null;
      talking = true;
      return "speech";
    }
    loud = 0;
    quiet += ms;
    if (!talking || quiet < PAUSE_MS) return null;
    talking = false;
    return "pause";
  };
}

const canListen = () => Boolean(window.Worker && window.WebAssembly && window.AudioContext && window.AudioWorkletNode
  && navigator.mediaDevices?.getUserMedia && !navigator.connection?.saveData) && sharesMicrophone();

export function createTurnListener() {
  let worker = null;
  let ready = false;
  let broken = false;
  let asked = 0;
  let answer = null;

  function drop() {
    worker?.terminate();
    worker = null;
    ready = false;
    answer = null;
  }

  function fail() {
    broken = true;
    drop();
  }

  function load() {
    if (worker || broken) return;
    try {
      worker = new Worker(new URL("./turn.worker.js", import.meta.url), { type: "module" });
    } catch {
      return fail();
    }
    worker.onerror = fail;
    worker.onmessage = ({ data }) => {
      if (data.type === "ready") ready = true;
      else if (data.type === "failed") fail();
      else if (data.id === asked) answer?.(data.probability > 0.5);
    };
  }

  /**
   * `onVerdict(true)` means the person has finished, `false` that they are mid-sentence.
   * `onSpeech` means they are talking again. Returns a function that releases the microphone.
   */
  function listen({ onVerdict, onSpeech }) {
    if (!canListen()) return () => {};
    load();
    if (broken) return () => {};

    let stopped = false;
    let stream;
    let context;
    const release = () => {
      stream?.getTracks().forEach(track => track.stop());
      context?.close?.()?.catch?.(() => {});
      stream = context = null;
    };

    (async () => {
      const granted = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (stopped) return granted.getTracks().forEach(track => track.stop());
      stream = granted;
      context = new window.AudioContext();
      context.resume?.()?.catch?.(() => {});
      await context.audioWorklet.addModule("/turn/capture.js");
      if (stopped) return;
      const node = new window.AudioWorkletNode(context, "turn-capture");
      const rate = context.sampleRate;
      const detect = createPauseDetector();
      const blocks = [];
      let length = 0;
      node.port.onmessage = ({ data: block }) => {
        if (stopped) return;
        blocks.push(block);
        length += block.length;
        while (length - blocks[0].length >= KEPT_SECONDS * rate) length -= blocks.shift().length;
        const event = detect(block, block.length / rate * 1000);
        if (event === "speech") {
          // Anything still being judged is out of date.
          asked++;
          onSpeech();
        } else if (event === "pause" && ready) {
          const samples = new Float32Array(length);
          let at = 0;
          for (const part of blocks) {
            samples.set(part, at);
            at += part.length;
          }
          answer = onVerdict;
          worker.postMessage({ id: ++asked, samples, rate }, [samples.buffer]);
        }
      };
      context.createMediaStreamSource(stream).connect(node);
      // It makes no sound; some browsers only run a node that leads to the output.
      node.connect(context.destination);
    })().catch(release);

    return () => {
      stopped = true;
      asked++;
      answer = null;
      release();
    };
  }

  return { listen, close: drop };
}

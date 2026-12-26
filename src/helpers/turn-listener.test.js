import { vi } from "vitest";
import { createPauseDetector, createTurnListener, PAUSE_MS } from "./turn-listener";

const BLOCK = 1024;
const RATE = 16000;
const MS = BLOCK / RATE * 1000;
const loud = () => new Float32Array(BLOCK).fill(0.2);
const hush = () => new Float32Array(BLOCK);

const run = (detect, block, ms) => {
  const events = [];
  for (let at = 0; at < ms; at += MS) events.push(detect(block(), MS));
  return events.filter(Boolean);
};

test("a pause is reported once, only after talking", () => {
  const detect = createPauseDetector();
  expect(run(detect, hush, 1000)).toEqual([]);
  expect(run(detect, loud, 500)).toEqual(["speech"]);
  expect(run(detect, hush, PAUSE_MS - MS * 2)).toEqual([]);
  expect(run(detect, hush, 1000)).toEqual(["pause"]);
  expect(run(detect, loud, 500)).toEqual(["speech"]);
});

test("a steady background noise is learnt, and pauses are still found over it", () => {
  const detect = createPauseDetector();
  const noise = () => new Float32Array(BLOCK).fill(0.02);
  run(detect, noise, 10000);
  expect(run(detect, loud, 800)).toEqual(["speech"]);
  expect(run(detect, noise, 800)).toEqual(["pause"]);
});

let worker;
let node;
let tracks;
let closed;
beforeEach(() => {
  closed = vi.fn().mockResolvedValue();
  tracks = [{ stop: vi.fn() }];
  vi.stubGlobal("Worker", class {
    constructor() {
      worker = this;
      this.postMessage = vi.fn();
      this.terminate = vi.fn();
    }
  });
  vi.stubGlobal("AudioContext", class {
    sampleRate = RATE;
    destination = {};
    audioWorklet = { addModule: vi.fn().mockResolvedValue() };
    createMediaStreamSource() { return { connect: vi.fn() }; }
    close = closed;
  });
  vi.stubGlobal("AudioWorkletNode", class {
    constructor() {
      node = this;
      this.port = {};
      this.connect = vi.fn();
    }
  });
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: vi.fn().mockResolvedValue({ getTracks: () => tracks }) } });
  worker = node = undefined;
});
afterEach(() => {
  vi.unstubAllGlobals();
  delete navigator.mediaDevices;
});

const feed = (block, ms) => { for (let at = 0; at < ms; at += MS) node.port.onmessage({ data: block() }); };
const reply = data => worker.onmessage({ data });
async function start() {
  const listener = createTurnListener();
  const heard = { onVerdict: vi.fn(), onSpeech: vi.fn() };
  const stop = listener.listen(heard);
  await vi.waitFor(() => expect(node?.port.onmessage).toBeTypeOf("function"));
  return { listener, stop, ...heard };
}
const sentence = () => { feed(loud, 600); feed(hush, 400); };

test("each pause sends the last seconds to the model and reports its verdict", async () => {
  const { onVerdict } = await start();
  sentence();
  // Not loaded yet: nothing is asked, so the caller's timer decides.
  expect(worker.postMessage).not.toHaveBeenCalled();
  reply({ type: "ready" });
  feed(loud, 20000);
  feed(hush, 400);
  const [{ id, samples, rate }] = worker.postMessage.mock.calls[0];
  expect(rate).toBe(RATE);
  expect(samples.length).toBeGreaterThanOrEqual(8 * RATE);
  expect(samples.length).toBeLessThan(8 * RATE + BLOCK);
  reply({ type: "verdict", id, probability: 0.2 });
  sentence();
  reply({ type: "verdict", id: worker.postMessage.mock.calls[1][0].id, probability: 0.9 });
  expect(onVerdict.mock.calls).toEqual([[false], [true]]);
});

test("a verdict that arrives after they start talking again is dropped", async () => {
  const { onVerdict, onSpeech } = await start();
  reply({ type: "ready" });
  sentence();
  const [{ id }] = worker.postMessage.mock.calls[0];
  feed(loud, 200);
  reply({ type: "verdict", id, probability: 0.9 });
  expect(onSpeech).toHaveBeenCalledTimes(2);
  expect(onVerdict).not.toHaveBeenCalled();
});

test("stopping releases the microphone, and closing ends the worker", async () => {
  const { listener, stop } = await start();
  stop();
  expect(tracks[0].stop).toHaveBeenCalled();
  expect(closed).toHaveBeenCalled();
  listener.close();
  expect(worker.terminate).toHaveBeenCalled();
});

test("a model that fails to load is not tried again", async () => {
  const { listener, stop } = await start();
  const first = worker;
  reply({ type: "failed" });
  expect(first.terminate).toHaveBeenCalled();
  stop();
  listener.listen({ onVerdict: vi.fn(), onSpeech: vi.fn() });
  expect(worker).toBe(first);
});

test("phones are left to the timer: no microphone, no model", () => {
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 26_0 like Mac OS X)");
  createTurnListener().listen({ onVerdict: vi.fn(), onSpeech: vi.fn() })();
  expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
  expect(worker).toBeUndefined();
});

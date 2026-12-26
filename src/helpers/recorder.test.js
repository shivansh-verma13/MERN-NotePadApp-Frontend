import { vi } from "vitest";
import { encodeWav, SAMPLE_RATE, sharesMicrophone, splitSamples, startRecording } from "./recorder";

const bytes = blob => new Promise(resolve => {
  const reader = new FileReader();
  reader.onload = () => resolve(new DataView(reader.result));
  reader.readAsArrayBuffer(blob);
});

test("sound is written as 16 kHz one-channel WAV, clipped to what fits", async () => {
  const blob = encodeWav(new Float32Array([0, 1, -1, 2]));
  const view = await bytes(blob);
  expect([blob.type, blob.size]).toEqual(["audio/wav", 52]);
  expect([view.getUint32(4, true), view.getUint16(22, true), view.getUint32(24, true), view.getUint32(40, true)]).toEqual([44, 1, SAMPLE_RATE, 8]);
  expect([0, 1, 2, 3].map(index => view.getInt16(44 + index * 2, true))).toEqual([0, 32767, -32767, 32767]);
});

test("a long recording is split at a quiet moment into pieces of at most 30 seconds", () => {
  const samples = new Float32Array(70 * SAMPLE_RATE).fill(0.5);
  const pause = 28 * SAMPLE_RATE;
  samples.fill(0, pause, pause + SAMPLE_RATE / 10);
  const pieces = splitSamples(samples);
  expect(pieces[0].length).toBe(pause + SAMPLE_RATE / 20);
  expect(pieces.every(piece => piece.length <= 30 * SAMPLE_RATE)).toBe(true);
  expect(pieces.reduce((sum, piece) => sum + piece.length, 0)).toBe(samples.length);
  expect(splitSamples(new Float32Array(100))).toEqual([]);
});

test("phones are not asked to share the microphone", () => {
  const agent = vi.spyOn(navigator, "userAgent", "get");
  agent.mockReturnValue("Mozilla/5.0 (Linux; Android 15) Chrome/140");
  expect(sharesMicrophone()).toBe(false);
  agent.mockReturnValue("Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)");
  expect(sharesMicrophone()).toBe(false);
  agent.mockReturnValue("Mozilla/5.0 (Windows NT 10.0) Chrome/140");
  expect(sharesMicrophone()).toBe(true);
  agent.mockRestore();
});

test("cancelling before the microphone is granted still lets it go", async () => {
  const track = { stop: vi.fn() };
  let grant;
  Object.defineProperty(navigator, "mediaDevices", { configurable: true, value: { getUserMedia: () => new Promise(resolve => { grant = resolve; }) } });
  const take = startRecording();
  take.cancel();
  grant({ getTracks: () => [track] });
  await take.started;
  expect(track.stop).toHaveBeenCalled();
  expect(await take.stop()).toBeNull();
  delete navigator.mediaDevices;
});

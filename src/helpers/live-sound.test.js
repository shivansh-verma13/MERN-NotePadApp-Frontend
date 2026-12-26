import { vi } from "vitest";
import { canPlayLive, enoughToStart, OPEN_MS, playLive } from "./live-sound";

afterEach(() => {
  delete window.MediaSource;
  delete window.ManagedMediaSource;
  vi.useRealTimers();
});

test("a clip starts once what is here will outlast what is still coming", () => {
  const clip = { buffered: 0.7, first: 0.2, since: 0.4, total: 6 };
  expect(enoughToStart(clip)).toBe(true);
  // Too little to be sure of the first word.
  expect(enoughToStart({ ...clip, buffered: 0.5 })).toBe(false);
  // Coming at half the speed it is said: half of it must be here first.
  expect(enoughToStart({ ...clip, since: 1 })).toBe(false);
  expect(enoughToStart({ buffered: 3.7, first: 0.2, since: 7, total: 6 })).toBe(true);
  // One piece says nothing about speed, unless it is a large one.
  expect(enoughToStart({ buffered: 0.7, first: 0.7, since: 0, total: 6 })).toBe(false);
  expect(enoughToStart({ buffered: 1, first: 1, since: 0, total: 6 })).toBe(true);
});

test("a browser that cannot do it, or never opens the clip, is found out", async () => {
  expect(canPlayLive("audio/mpeg")).toBe(false);
  window.ManagedMediaSource = class {
    static isTypeSupported(type) { return type === "audio/mpeg"; }
    addEventListener() {}
  };
  URL.createObjectURL = () => "blob:1";
  URL.revokeObjectURL = () => {};
  expect(canPlayLive("audio/mpeg")).toBe(true);
  expect(canPlayLive("audio/wav")).toBe(false);
  expect(canPlayLive("")).toBe(false);
  vi.useFakeTimers();
  const element = {};
  const failed = expect(playLive(element, {}, 3).ready).rejects.toThrow("did not open");
  await vi.advanceTimersByTimeAsync(OPEN_MS);
  await failed;
  expect(element).toEqual({ disableRemotePlayback: true, src: "blob:1" });
});

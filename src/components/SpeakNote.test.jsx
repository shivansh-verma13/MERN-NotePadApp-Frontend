import { vi } from "vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import MarginSettings from "./MarginSettings";
import SpeakNote from "./SpeakNote";
import { tidyWords, transcribeAudio } from "../helpers/api-communicators";
import { canRecord, sharesMicrophone, startRecording, toPieces } from "../helpers/recorder";

vi.mock("../helpers/api-communicators", () => ({ tidyWords: vi.fn(), transcribeAudio: vi.fn() }));
vi.mock("../helpers/recorder", () => ({
  MAX_NOTE_SECONDS: 180, canRecord: vi.fn(), sharesMicrophone: vi.fn(), startRecording: vi.fn(), toPieces: vi.fn(),
}));

let recognitions;
class Recognition {
  constructor() { recognitions.push(this); }
  start() {}
  stop() { this.onend(); }
  abort() {}
  say(words) { act(() => this.onresult({ results: [Object.assign([{ transcript: words }], { isFinal: true })] })); }
}

let take;
beforeEach(() => {
  recognitions = [];
  window.SpeechRecognition = Recognition;
  window.localStorage.clear();
  take = { started: Promise.resolve(), stop: vi.fn().mockResolvedValue(new Blob(["sound"])), cancel: vi.fn() };
  canRecord.mockReturnValue(true);
  sharesMicrophone.mockReturnValue(true);
  startRecording.mockReturnValue(take);
  toPieces.mockResolvedValue(["one", "two"]);
});
afterEach(() => {
  vi.useRealTimers();
  delete window.SpeechRecognition;
  vi.resetAllMocks();
});

function show({ on = true, used = 0, dictate = true, ...props } = {}) {
  const margin = {
    features: { tidy: { on: false }, ...(dictate && { dictate: { on, used, limit: 20 } }) },
    change: vi.fn().mockResolvedValue(), patch: vi.fn(), fail: vi.fn(),
  };
  const view = render(<SpeakNote margin={margin} active onSave={vi.fn()} onClose={vi.fn()} onDirtyChange={vi.fn()} {...props} />);
  return { margin, view };
}
const click = name => act(async () => fireEvent.click(screen.getByRole("button", { name })));
const content = () => screen.getByRole("textbox", { name: "Content" });
const heard = (text, count) => ({ status: "heard", text, used: count, limit: 20 });
async function keepWords() {
  await click("Keep my exact words");
  return content();
}

test("the recording is written out piece by piece and replaces the browser's words", async () => {
  transcribeAudio.mockResolvedValueOnce(heard("Call the movers", 1)).mockResolvedValueOnce(heard("on Friday.", 2));
  const { margin } = show();
  await click("Start speaking");
  recognitions[0].say("call the movies");
  await click("Stop and tidy");
  expect(transcribeAudio.mock.calls.map(call => call[0])).toEqual(["one", "two"]);
  expect(await keepWords()).toHaveValue("Call the movers on Friday.");
  expect(margin.patch).toHaveBeenCalledWith("dictate", { used: 2 });
});

test("when writing out fails the browser's words are used and the person is told", async () => {
  transcribeAudio.mockRejectedValue({ response: { status: 503, data: { status: "unavailable" } } });
  show();
  await click("Start speaking");
  recognitions[0].say("call the movers");
  await click("Stop and tidy");
  expect(screen.getByText(/these are your browser’s words/)).toBeVisible();
  expect(await keepWords()).toHaveValue("call the movers");
});

test("on a phone only the recording is used, and a failure keeps it for another try", async () => {
  sharesMicrophone.mockReturnValue(false);
  transcribeAudio.mockResolvedValueOnce(heard("First half", 1)).mockRejectedValueOnce({})
    .mockResolvedValueOnce(heard("second half.", 2));
  show();
  await click("Start speaking");
  expect(recognitions).toHaveLength(0);
  expect(screen.getByText("Your words appear when you stop.")).toBeVisible();
  await click("Stop and tidy");
  expect(screen.getByRole("alert")).toHaveTextContent("Margin couldn’t write that out");
  await click("Try again");
  // The piece already written out is not sent again.
  expect(transcribeAudio.mock.calls.map(call => call[0])).toEqual(["one", "two", "two"]);
  expect(await keepWords()).toHaveValue("First half second half.");
});

test("recording stops by itself after three minutes", async () => {
  transcribeAudio.mockResolvedValue(heard("words", 1));
  show();
  vi.useFakeTimers();
  await click("Start speaking");
  expect(screen.getByText(/of 3:00/)).toBeVisible();
  await act(async () => vi.advanceTimersByTimeAsync(181000));
  expect(take.stop).toHaveBeenCalledTimes(1);
});

test("a microphone the recorder cannot open leaves the browser writing", async () => {
  take.started = Promise.reject(new Error("no"));
  sharesMicrophone.mockReturnValue(false);
  show();
  await click("Start speaking");
  recognitions[0].say("buy dal");
  await click("Stop and tidy");
  expect(transcribeAudio).not.toHaveBeenCalled();
  expect(await keepWords()).toHaveValue("buy dal");
});

test("cancelling releases the microphone and sends nothing", async () => {
  const onClose = vi.fn();
  show({ onClose });
  await click("Start speaking");
  await click("Cancel");
  expect(take.cancel).toHaveBeenCalled();
  expect(transcribeAudio).not.toHaveBeenCalled();
  expect(onClose).toHaveBeenCalled();
});

test("it is offered, off until turned on, and can be declined", async () => {
  const { margin } = show({ on: false });
  await click("Use better dictation");
  expect(margin.change).toHaveBeenCalledWith("dictate", true);
  await click("Not now");
  expect(screen.queryByRole("button", { name: "Use better dictation" })).toBeNull();
  await click("Start speaking");
  expect(startRecording).not.toHaveBeenCalled();
});

test.each([
  ["the server does not offer it", { dictate: false }],
  ["today's share is used up", { used: 20 }],
])("nothing is recorded when %s", async (_name, options) => {
  show(options);
  await click("Start speaking");
  recognitions[0].say("buy dal");
  await click("Stop and tidy");
  expect(startRecording).not.toHaveBeenCalled();
  expect(await keepWords()).toHaveValue("buy dal");
  expect(tidyWords).not.toHaveBeenCalled();
});

test("Margin settings has its switch and includes it when turning everything off", async () => {
  const off = { on: false, used: 0, limit: 20 };
  const margin = { features: { ask: off, tidy: off, photo: off, dictate: { ...off, on: true } }, change: vi.fn().mockResolvedValue(), fail: vi.fn() };
  render(<MarginSettings margin={margin} readAloud={false} setReadAloud={vi.fn()} remind={false} setRemind={vi.fn()} />);
  expect(screen.getByRole("switch", { name: "Better dictation" })).toBeChecked();
  await click("Turn everything off");
  expect(margin.change.mock.calls).toEqual([["dictate", false]]);
  expect(document.body).not.toHaveTextContent(/cloudflare|whisper/i);
});

test("when a long recording cannot be finished, the written part can be kept", async () => {
  sharesMicrophone.mockReturnValue(false);
  transcribeAudio.mockResolvedValueOnce(heard("First half", 1)).mockRejectedValue({});
  show();
  await click("Start speaking");
  await click("Stop and tidy");
  await click("Keep what was written");
  expect(screen.getByText(/Only the first part/)).toBeVisible();
  expect(await keepWords()).toHaveValue("First half");
});

test("nothing is sent once the screen is gone", async () => {
  let release;
  take.stop.mockReturnValue(new Promise(resolve => { release = resolve; }));
  sharesMicrophone.mockReturnValue(false);
  const { view } = show();
  await click("Start speaking");
  await click("Stop and tidy");
  view.unmount();
  await act(async () => release(new Blob(["sound"])));
  expect(toPieces).not.toHaveBeenCalled();
  expect(transcribeAudio).not.toHaveBeenCalled();
});

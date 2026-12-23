import { act, fireEvent, render, screen, within } from "@testing-library/react";
import { vi } from "vitest";
import "@testing-library/jest-dom/vitest";
import ResearchFolio from "./ResearchFolio";
import { api } from "../helpers/api-client";

vi.mock("../helpers/api-client", () => ({ api: { get: vi.fn(), post: vi.fn() } }));

const question = "What about the pilot?";
const quote = "The pilot starts in June.";
const noteId = "a".repeat(24);
const notes = [{ _id: noteId, title: "Pilot plan", content: quote, revision: 2 }];
const selection = { noteId, revision: 2, start: 0, end: quote.length };
const previewId = "a".repeat(43);
const preview = {
  status: "preview",
  synthetic: true,
  previewId,
  display: {
    question,
    destination: "Local synthetic fixture",
    privacyTerms: "Fictional passages processed in memory by the test adapter. No external transfer.",
    excerpts: [{ ...selection, quote, alias: "source-1" }],
  },
};

function openFolio(props = {}) {
  return render(<ResearchFolio notes={notes} active recheckSession={vi.fn()} pauseResearch={vi.fn()} {...props} />);
}

async function selectPassage(label = "Try a demo answer") {
  const disclosure = await screen.findByText(label);
  expect(disclosure.closest("details")).not.toHaveAttribute("open");
  fireEvent.click(screen.getByText("0 selected notes"));
  fireEvent.click(screen.getByRole("checkbox", { name: "Pilot plan" }));
  fireEvent.change(screen.getByLabelText("Words to find"), { target: { value: question } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  fireEvent.click(screen.getByRole("button", { name: "Pin quote" }));
  fireEvent.click(disclosure);
  const choices = screen.getByRole("group", { name: "Passages to include" });
  fireEvent.click(within(choices).getByRole("checkbox"));
  fireEvent.click(screen.getByRole("button", { name: "Review passages" }));
}

beforeEach(() => {
  vi.resetAllMocks();
  api.get.mockResolvedValue({ data: { available: true, synthetic: true } });
});

test("a disabled or missing synthetic capability leaves local keyword evidence usable without a research POST", async () => {
  api.get.mockRejectedValueOnce({ response: { status: 503, data: { status: "disabled" } } });
  openFolio();
  expect(screen.getByText(/Search matches words in your browser/)).toBeVisible();
  fireEvent.click(screen.getByText("0 selected notes"));
  fireEvent.click(screen.getByRole("checkbox", { name: "Pilot plan" }));
  fireEvent.change(screen.getByLabelText("Words to find"), { target: { value: question } });
  fireEvent.click(screen.getByRole("button", { name: "Search" }));
  await screen.findByRole("button", { name: "Pin quote" });
  expect(api.get).toHaveBeenCalledWith("/research/capabilities", { signal: expect.any(AbortSignal) });
  expect(api.post).not.toHaveBeenCalled();
  expect(screen.queryByRole("button", { name: "Review passages" })).toBeNull();
});

test("an exact preview exposes destination and terms and requires explicit consent before sending only its ID", async () => {
  api.post.mockResolvedValueOnce({ data: preview }).mockResolvedValueOnce({
    data: { status: "answered", synthetic: true, omitted: 1, items: [
      { kind: "claim", support: "supported", accounts: [{ text: "June is planned.", citations: [{ ...selection, quote }] }] },
    ] },
  });
  openFolio();
  await selectPassage();
  const heading = await screen.findByRole("heading", { name: "Review question and passages" });
  expect(heading).toHaveFocus();
  expect(screen.getByText(preview.display.destination)).toBeVisible();
  expect(screen.getByText(preview.display.privacyTerms)).toBeVisible();
  expect(api.post).toHaveBeenCalledTimes(1);
  expect(api.post).toHaveBeenNthCalledWith(1, "/research/preview", { question, selections: [selection] }, { signal: expect.any(AbortSignal) });
  const confirm = screen.getByRole("button", { name: "Run demo" });
  expect(confirm).toBeDisabled();
  fireEvent.click(confirm);
  expect(api.post).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("checkbox", { name: /Allow this demo/ }));
  fireEvent.click(confirm);
  expect(await screen.findByRole("heading", { name: "Demo answer" })).toHaveFocus();
  expect(screen.getByText("June is planned.")).toBeVisible();
  expect(api.post).toHaveBeenNthCalledWith(2, "/research/confirm", { previewId, explicitConsent: true }, { signal: expect.any(AbortSignal) });
  fireEvent.click(screen.getByRole("button", { name: "Clear answer" }));
  expect(screen.getByRole("button", { name: "Review passages" })).toHaveFocus();
});

test("a mismatched exact quote blocks confirmation even when the response has the right ID and revision", async () => {
  api.post.mockResolvedValueOnce({ data: { ...preview, display: { ...preview.display, excerpts: [
    { ...selection, quote: "The pilot starts in July." },
  ] } } });
  openFolio();
  await selectPassage();
  expect(await screen.findByRole("alert")).toHaveTextContent("did not match your question and selected passages");
  expect(screen.queryByRole("button", { name: "Run demo" })).toBeNull();
  expect(api.post).toHaveBeenCalledTimes(1);
});

test("a question edit aborts a pending preview and suppresses its late response", async () => {
  let resolve;
  api.post.mockReturnValueOnce(new Promise(done => { resolve = done; }));
  openFolio();
  await selectPassage();
  const signal = api.post.mock.calls[0][2].signal;
  fireEvent.change(screen.getByLabelText("Words to find"), { target: { value: "New question?" } });
  expect(signal.aborted).toBe(true);
  await act(async () => resolve({ data: preview }));
  expect(screen.queryByRole("button", { name: "Run demo" })).toBeNull();
});

test("leaving the Folio aborts confirmation and never restores the preview or result", async () => {
  let resolve;
  api.post.mockResolvedValueOnce({ data: preview })
    .mockReturnValueOnce(new Promise(done => { resolve = done; }));
  const recheckSession = vi.fn();
  const pauseResearch = vi.fn();
  const props = { notes, recheckSession, pauseResearch };
  const { rerender } = render(<ResearchFolio {...props} active />);
  await selectPassage();
  fireEvent.click(await screen.findByRole("checkbox", { name: /Allow this demo/ }));
  fireEvent.click(screen.getByRole("button", { name: "Run demo" }));
  const signal = api.post.mock.calls[1][2].signal;
  rerender(<ResearchFolio {...props} active={false} />);
  expect(signal.aborted).toBe(true);
  await act(async () => resolve({ data: { status: "abstained", synthetic: true, items: [], omitted: 0 } }));
  rerender(<ResearchFolio {...props} active />);
  await screen.findByText("Try a demo answer");
  expect(screen.queryByRole("heading", { name: "Demo answer" })).toBeNull();
  expect(screen.queryByRole("button", { name: "Run demo" })).toBeNull();
});

test("live research names no provider and sends only after consent", async () => {
  api.get.mockResolvedValue({ data: { available: true, synthetic: false } });
  api.post.mockResolvedValueOnce({ data: {
    ...preview, synthetic: false,
    display: { ...preview.display, destination: "Secure processing", privacyTerms: "Cloudflare reads only the preview." },
  } }).mockResolvedValueOnce({ data: {
    synthetic: false, status: "answered", omitted: 0,
    items: [{ kind: "claim", support: "qualified", accounts: [{ text: quote, citations: [{ ...selection, quote }] }] }],
  } });
  openFolio();
  await selectPassage("Ask Margin about these notes");
  const heading = await screen.findByRole("heading", { name: "Review question and passages" });
  expect(heading).toHaveFocus();
  expect(document.body).not.toHaveTextContent(/cloudflare/i);
  expect(screen.getByText(/sent securely, and only when you press Send/)).toBeVisible();
  const send = screen.getByRole("button", { name: "Send" });
  expect(send).toBeDisabled();
  expect(api.post).toHaveBeenCalledTimes(1);
  fireEvent.click(screen.getByRole("checkbox", { name: /Allow this question/ }));
  fireEvent.click(send);
  expect(await screen.findByRole("heading", { name: "Lines Margin picked from your notes" })).toHaveFocus();
  expect(api.post).toHaveBeenNthCalledWith(2, "/research/confirm", { previewId, explicitConsent: true }, { signal: expect.any(AbortSignal) });
});

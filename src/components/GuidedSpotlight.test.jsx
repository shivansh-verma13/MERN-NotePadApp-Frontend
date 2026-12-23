import "@testing-library/jest-dom/vitest";
import { useRef } from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import GuidedSpotlight, { GuidedSpotlightInvitation, useGuidedSpotlight } from "./GuidedSpotlight";

afterEach(() => {
  window.localStorage.clear();
  vi.restoreAllMocks();
});

function Fixture({ onRealNewNote }) {
  const workspace = useRef(null);
  const tour = useGuidedSpotlight();
  return <main className="bright-screen" ref={workspace}>
    <button type="button" className="bright-new" onClick={onRealNewNote}>New note</button>
    <button type="button" onClick={tour.start}>Replay Notes tutorial</button>
    {tour.invitation && !tour.open && <GuidedSpotlightInvitation onStart={tour.start} onSkip={tour.dismiss} />}
    {tour.open && <GuidedSpotlight workspace={workspace} onDismiss={tour.dismiss} />}
  </main>;
}

test("the invitation doesn't hijack focus and sample actions never change a real note", () => {
  const onRealNewNote = vi.fn();
  const { unmount } = render(<Fixture onRealNewNote={onRealNewNote} />);
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(window.localStorage.getItem("notes.guided-spotlight.v1")).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Start walkthrough" }));
  const tour = within(screen.getByRole("dialog"));
  expect(tour.getByRole("heading", { name: "Start with a blank note" })).toHaveFocus();
  expect(tour.getByText(/no changes to your notes/)).toBeVisible();

  for (const [action, nextTitle] of [
    ["New note", "Open Add from a PDF"],
    ["Add from a PDF", "Bring in the pages you need"],
    ["Add selected text", "Save the draft"],
  ]) {
    fireEvent.click(tour.getByRole("button", { name: "Practice: " + action }));
    expect(tour.getByRole("heading", { name: nextTitle })).toHaveFocus();
  }
  expect(window.localStorage.getItem("notes.guided-spotlight.v1")).toBeNull();
  fireEvent.click(tour.getByRole("button", { name: "Practice: Save note" }));
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(window.localStorage.getItem("notes.guided-spotlight.v1")).toBe("seen");
  expect(onRealNewNote).not.toHaveBeenCalled();

  unmount();
  render(<Fixture onRealNewNote={onRealNewNote} />);
  expect(screen.queryByRole("button", { name: "Start walkthrough" })).not.toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Replay Notes tutorial" }));
  const replay = screen.getByRole("dialog");
  expect(within(replay).getByRole("heading", { name: "Start with a blank note" })).toHaveFocus();
  fireEvent.keyDown(replay, { key: "Escape" });
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

test("a practice tour has a labelled modal and supports keyboard focus and skip", () => {
  const workspace = { current: document.createElement("div") };
  const onDismiss = vi.fn();
  render(<GuidedSpotlight workspace={workspace} onDismiss={onDismiss} />);
  const dialog = screen.getByRole("dialog", { name: "Start with a blank note" });
  const t = within(dialog);
  expect(dialog).toHaveAttribute("aria-modal", "true");
  const next = t.getByRole("button", { name: "Next step" });
  next.focus();
  fireEvent.keyDown(next, { key: "Tab" });
  expect(t.getByRole("button", { name: "Practice: New note" })).toHaveFocus();
  fireEvent.click(next);
  fireEvent.click(t.getByRole("button", { name: "Back" }));
  expect(t.getByRole("heading", { name: "Start with a blank note" })).toHaveFocus();
  fireEvent.click(t.getByRole("button", { name: "Skip tour" }));
  expect(onDismiss).toHaveBeenCalledOnce();
});

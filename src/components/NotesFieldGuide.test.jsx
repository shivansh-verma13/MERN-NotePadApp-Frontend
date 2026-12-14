import { fireEvent, render, screen, within } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { MemoryRouter } from "react-router-dom";
import { vi } from "vitest";
import LandingPage from "./LandingPage";
import NotesFieldGuide from "./NotesFieldGuide";
import SignUp from "./SignUp";

vi.mock("../context/AuthContext", () => ({ useAuth: () => ({ isLoggedIn: false }) }));

test("all four sample chapters, Previous, Replay and Done work without account data", () => {
  render(<NotesFieldGuide />);
  const launch = screen.getByRole("button", { name: "Open field guide" });
  expect(launch).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByRole("heading", { name: "Create a note" })).not.toBeInTheDocument();
  fireEvent.click(launch);
  expect(launch).toHaveAttribute("aria-expanded", "true");
  expect(screen.getByRole("heading", { name: "Create a note" })).toHaveFocus();
  fireEvent.keyDown(document.activeElement, { key: "ArrowRight" });
  expect(screen.getByRole("heading", { name: "Open PDF sources" })).toHaveFocus();
  fireEvent.click(screen.getByRole("button", { name: "Previous" }));
  expect(screen.getByText("Chapter 1 of 4")).toBeVisible();
  for (const title of ["Open PDF sources", "Choose pages and add text", "Save the note"]) {
    fireEvent.click(screen.getByRole("button", { name: "Next" }));
    expect(screen.getByRole("heading", { name: title })).toHaveFocus();
  }
  fireEvent.click(screen.getByRole("button", { name: "Replay" }));
  expect(screen.getByRole("heading", { name: "Create a note" })).toHaveFocus();
  for (let index = 0; index < 3; index += 1) fireEvent.keyDown(document.activeElement, { key: "ArrowRight" });
  fireEvent.click(screen.getByRole("button", { name: "Done" }));
  expect(launch).toHaveFocus();
  expect(launch).toHaveAttribute("aria-expanded", "false");
});

test("the public homepage offers an optional guide without interrupting its primary action", () => {
  render(<MemoryRouter><LandingPage /></MemoryRouter>);
  expect(screen.getAllByRole("link", { name: /Start writing/ })).not.toHaveLength(0);
  const guide = screen.getByRole("region", { name: "Try it with a sample PDF" });
  const launch = within(guide).getByRole("button", { name: "Open field guide" });
  fireEvent.click(launch);
  expect(within(guide).getByText("Chapter 1 of 4")).toBeVisible();
  fireEvent.keyDown(document.activeElement, { key: "Escape" });
  expect(launch).toHaveFocus();
  expect(within(guide).queryByText("Chapter 1 of 4")).not.toBeInTheDocument();
});

test.each(["/auth", "/auth?mode=login"])("the guide does not submit or clear the account form on %s", path => {
  render(<MemoryRouter initialEntries={[path]}><SignUp /></MemoryRouter>);
  const form = screen.getByRole("form");
  const username = within(form).getByLabelText("Username");
  fireEvent.change(username, { target: { value: "sample-reader" } });
  fireEvent.click(screen.getByRole("button", { name: "Open field guide" }));
  fireEvent.click(screen.getByRole("button", { name: "Close guide" }));
  expect(username).toHaveValue("sample-reader");
  expect(screen.getByRole("button", { name: "Open field guide" })).toHaveFocus();
});

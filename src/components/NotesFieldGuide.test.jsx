import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
  expect(screen.getByRole("heading", { name: "Open Add from a PDF" })).toHaveFocus();
  fireEvent.click(screen.getByRole("button", { name: "Previous" }));
  expect(screen.getByText("Chapter 1 of 4")).toBeVisible();
  for (const title of ["Open Add from a PDF", "Choose pages and add text", "Save the note"]) {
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

test.each(["/auth", "/auth?mode=login"])("opens the auth-header guide in a dialog without clearing the form on %s", async path => {
  render(<MemoryRouter initialEntries={[path]}><SignUp /></MemoryRouter>);
  const form = screen.getByRole("form");
  const username = within(form).getByLabelText("Username");
  fireEvent.change(username, { target: { value: "sample-reader" } });
  const launch = within(screen.getByRole("banner")).getByRole("button", { name: "Field Guide" });
  expect(launch).toHaveAttribute("aria-haspopup", "dialog");
  expect(launch).toHaveAttribute("aria-expanded", "false");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.queryByText("Four short chapters. No account or file upload needed.")).not.toBeInTheDocument();

  fireEvent.click(launch);
  const dialog = screen.getByRole("dialog", { name: "Try it with a sample PDF" });
  expect(launch).toHaveAttribute("aria-expanded", "true");
  expect(dialog).toHaveAttribute("aria-modal", "true");
  await waitFor(() => expect(within(dialog).getByRole("heading", { name: "Create a note" })).toHaveFocus());
  fireEvent.keyDown(document.activeElement, { key: "ArrowRight" });
  expect(within(dialog).getByRole("heading", { name: "Open Add from a PDF" })).toHaveFocus();
  fireEvent.keyDown(document.activeElement, { key: "Escape" });

  await waitFor(() => expect(screen.queryByRole("dialog")).not.toBeInTheDocument());
  expect(username).toHaveValue("sample-reader");
  expect(launch).toHaveFocus();
});

test("the password-reset screen keeps its own workflow without a guide prompt", () => {
  render(<MemoryRouter initialEntries={["/auth?mode=reset"]}><SignUp /></MemoryRouter>);
  expect(screen.queryByRole("button", { name: "Field Guide" })).not.toBeInTheDocument();
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
});

import "@testing-library/jest-dom/vitest";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { BrowserRouter, MemoryRouter } from "react-router-dom";
import EmailRecoveryPage, { EmailResetOption, RecoveryEmailSetup } from "./EmailRecovery";
import {
  getEmailRecoveryCapability, getEmailRecoverySettings, enrollRecoveryEmail,
  requestEmailReset, verifyRecoveryEmail, confirmEmailReset,
} from "../helpers/api-communicators";

vi.mock("../helpers/api-communicators", () => ({
  getEmailRecoveryCapability: vi.fn(), getEmailRecoverySettings: vi.fn(), enrollRecoveryEmail: vi.fn(),
  requestEmailReset: vi.fn(), verifyRecoveryEmail: vi.fn(), confirmEmailReset: vi.fn(),
}));

const token = "a".repeat(24) + "." + "b".repeat(43);

beforeEach(() => {
  vi.resetAllMocks();
  window.history.replaceState(null, "", "/");
});

test("offers email links only when the backend enables them", async () => {
  getEmailRecoveryCapability.mockResolvedValue({ enabled: true });
  render(<MemoryRouter><EmailResetOption /></MemoryRouter>);
  expect(await screen.findByRole("link", { name: "Use a verified email instead" })).toHaveAttribute("href", "/account/recovery?action=request");
});

test("sends a signed-out request and shows only a generic result", async () => {
  requestEmailReset.mockResolvedValue({ message: "accepted" });
  render(<MemoryRouter initialEntries={["/account/recovery?action=request"]}><EmailRecoveryPage /></MemoryRouter>);
  fireEvent.change(screen.getByLabelText("Username"), { target: { value: "notes-reader" } });
  fireEvent.change(screen.getByLabelText("Verified recovery email"), { target: { value: "owner@example.test" } });
  fireEvent.click(screen.getByRole("button", { name: "Send reset link" }));
  expect(await screen.findByRole("status")).toHaveTextContent("If those details match");
  expect(requestEmailReset).toHaveBeenCalledWith("notes-reader", "owner@example.test", undefined);
});

test("does not consume verification links on open and removes the token from browser history", async () => {
  verifyRecoveryEmail.mockResolvedValue({ verified: true });
  window.history.replaceState(null, "", "/account/recovery?action=verify#token=" + token);
  render(<BrowserRouter><EmailRecoveryPage /></BrowserRouter>);
  expect(window.location.hash).toBe("");
  expect(verifyRecoveryEmail).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Verify email" }));
  expect(await screen.findByRole("status")).toHaveTextContent("verified");
  expect(verifyRecoveryEmail).toHaveBeenCalledWith(token);
});

test("requires matching new passwords and never puts the token into the form action", async () => {
  confirmEmailReset.mockResolvedValue({ reset: true });
  const entry = "/account/recovery?action=reset#token=" + token;
  const password = "a long synthetic password";
  render(<MemoryRouter initialEntries={[entry]}><EmailRecoveryPage /></MemoryRouter>);
  expect(screen.getByRole("form", { name: "Set a new password" })).not.toHaveAttribute("action");
  fireEvent.change(screen.getByLabelText("New password"), { target: { value: password } });
  fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: "different synthetic password" } });
  fireEvent.click(screen.getByRole("button", { name: "Change password" }));
  expect(screen.getByRole("alert")).toHaveTextContent("don’t match");
  expect(confirmEmailReset).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("Confirm new password"), { target: { value: password } });
  fireEvent.click(screen.getByRole("button", { name: "Change password" }));
  expect(await screen.findByRole("status")).toHaveTextContent("Your password has been changed");
  expect(confirmEmailReset).toHaveBeenCalledWith(token, password);
});

test("prompts an existing signed-in user to enroll without forcing them to do so", async () => {
  getEmailRecoverySettings.mockResolvedValue({ enabled: true, email: null });
  enrollRecoveryEmail.mockResolvedValue({ message: "Check inbox" });
  render(<RecoveryEmailSetup />);
  expect(await screen.findByText(/Add a verified email/)).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Not now" }));
  expect(screen.queryByText(/Add a verified email/)).not.toBeInTheDocument();
  const dialog = document.querySelector("dialog");
  dialog.showModal = () => dialog.setAttribute("open", "");
  fireEvent.click(screen.getByRole("button", { name: "Set up recovery email" }));
  fireEvent.change(screen.getByLabelText("Email address"), { target: { value: "owner@example.test" } });
  fireEvent.change(screen.getByLabelText("Current password"), { target: { value: "synthetic password" } });
  await act(async () => fireEvent.click(screen.getByRole("button", { name: "Send verification link" })));
  expect(enrollRecoveryEmail).toHaveBeenCalledWith("owner@example.test", "synthetic password");
  expect(await screen.findByRole("status")).toHaveTextContent("Check your inbox");
});

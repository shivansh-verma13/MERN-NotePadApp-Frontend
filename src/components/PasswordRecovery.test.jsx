import { render, screen, fireEvent } from "@testing-library/react";
import { expect, it, vi } from "vitest";
import { PasswordReset } from "./PasswordRecovery.jsx";
import { resetAccountPassword } from "../helpers/api-communicators";

vi.mock("../helpers/api-communicators", () => ({ createRecoveryCode: vi.fn(), resetAccountPassword: vi.fn() }));
it("validates confirmation and shows a replacement code after a successful reset", async () => {
  const replacement = "a".repeat(24) + "." + "z".repeat(43);
  resetAccountPassword.mockResolvedValue({ code: replacement });
  const onBack = vi.fn();
  render(<PasswordReset onBack={onBack} />);
  const fill = (label, value) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
  fill(/^Recovery code$/, "saved code");
  fill(/^New password$/, "a good passphrase");
  fill(/^Confirm new password$/, "something other");
  fireEvent.click(screen.getByRole("button", {name:"Reset password"}));
  expect(screen.getByRole("alert").textContent).toContain("Passwords don’t match");
  expect(resetAccountPassword).not.toHaveBeenCalled();
  fill(/^Confirm new password$/, "a good passphrase");
  fireEvent.click(screen.getByRole("button", {name:"Reset password"}));
  expect(await screen.findByText(replacement)).toBeTruthy();
  expect(resetAccountPassword).toHaveBeenCalledWith("saved code", "a good passphrase");
  fireEvent.click(screen.getByRole("button", {name:"Back to log in"}));
  expect(onBack).toHaveBeenCalledOnce();
});

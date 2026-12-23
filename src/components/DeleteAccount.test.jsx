import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { useAuth } from "../context/AuthContext";
import DeleteAccount from "./DeleteAccount";

vi.mock("../context/AuthContext", () => ({ useAuth: vi.fn() }));
afterEach(cleanup);

const open = deleteAccount => {
  useAuth.mockReturnValue({ deleteAccount });
  render(<DeleteAccount />);
  fireEvent.click(screen.getByRole("button", { name: "Delete account" }));
};
const confirm = () => screen.getByRole("button", { name: "Delete account" });

describe("Delete account", () => {
  it("needs a password before it sends anything", () => {
    const deleteAccount = vi.fn();
    open(deleteAccount);
    expect(confirm().disabled).toBe(true);
    fireEvent.click(screen.getByRole("button", { name: "Keep my account" }));
    expect(deleteAccount).not.toHaveBeenCalled();
  });

  it("sends the password once", async () => {
    const deleteAccount = vi.fn(() => new Promise(() => {}));
    open(deleteAccount);
    fireEvent.change(screen.getByLabelText("Your password"), { target: { value: "made-up password" } });
    fireEvent.submit(screen.getByLabelText("Your password").closest("form"));
    fireEvent.submit(screen.getByLabelText("Your password").closest("form"));
    await waitFor(() => expect(deleteAccount).toHaveBeenCalledTimes(1));
    expect(deleteAccount).toHaveBeenCalledWith("made-up password");
  });

  it("says the account was kept when the password is wrong", async () => {
    open(vi.fn().mockRejectedValue({ response: { status: 403 } }));
    fireEvent.change(screen.getByLabelText("Your password"), { target: { value: "wrong password" } });
    fireEvent.click(confirm());
    expect((await screen.findByRole("alert")).textContent).toContain("was not deleted");
    expect(confirm().disabled).toBe(false);
  });
});

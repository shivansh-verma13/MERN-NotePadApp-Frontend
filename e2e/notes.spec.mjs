import { expect, openNotes, test } from "./support/app.mjs";

test("signed out, the notes address leads to the log-in screen", async ({ page, api }) => {
  api.signedIn = false;
  await page.goto("/notes");
  await expect(page).toHaveURL(/\/auth/);
  await expect(page.getByLabel("Password")).toBeVisible();
  expect(api.calls).not.toContain("GET /notes/all-notes");
});

test("notes are listed, created, edited and deleted", async ({ page, api }) => {
  await openNotes(page);
  const list = page.getByRole("list", { name: "Your notes" });
  await expect(list.getByRole("listitem")).toHaveCount(2);

  await page.getByRole("button", { name: "New note" }).click();
  await page.getByRole("textbox", { name: "Title" }).fill("Trip");
  await page.getByRole("textbox", { name: "Content" }).fill("Pack the charger.");
  await page.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByRole("status", { name: "Save status" })).toHaveText("Saved");
  await expect(list.getByRole("listitem")).toHaveCount(3);

  await page.getByRole("textbox", { name: "Content" }).fill("Pack the charger and the passport.");
  await page.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByRole("status", { name: "Save status" })).toHaveText("Saved");
  await expect(list).toContainText("passport");
  expect(api.notes.at(-1).content).toBe("Pack the charger and the passport.");

  await page.getByLabel("More note actions").click();
  await page.getByRole("button", { name: "Delete note" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete note" }).click();
  await expect(list.getByRole("listitem")).toHaveCount(2);
  expect(api.notes.map(note => note.title)).toEqual(["Flat visit", "Groceries"]);
});

test("search narrows the list and can be cleared", async ({ page }) => {
  await openNotes(page);
  const rows = page.getByRole("list", { name: "Your notes" }).getByRole("listitem");
  const box = page.getByRole("searchbox", { name: "Search notes" });
  await box.fill("dal");
  await expect(rows).toHaveCount(1);
  await expect(rows).toContainText("Groceries");
  await box.fill("nothing like this");
  await expect(page.getByText("No notes match. Try a different word.")).toBeVisible();
  await page.getByRole("button", { name: "Clear search" }).click();
  await expect(rows).toHaveCount(2);
});

test("a sleeping server is waited for, with a friendly message", async ({ page, api }) => {
  api.authFailures = [502, 504];
  await page.goto("/notes");
  await expect(page.getByRole("status").filter({ hasText: "Waking things up" })).toBeVisible();
  await expect(page.getByRole("searchbox", { name: "Search notes" })).toBeVisible({ timeout: 20000 });
  await expect(page.getByRole("button", { name: "Retry session check" })).toHaveCount(0);
  expect(api.calls.filter(call => call === "GET /user/auth").length).toBeGreaterThanOrEqual(3);
});

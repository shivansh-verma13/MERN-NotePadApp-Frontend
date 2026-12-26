import { expect, openAsk, openNotes, test } from "./support/app.mjs";

test.use({ viewport: { width: 375, height: 812 }, hasTouch: true, isMobile: true });

const overflow = page => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const offCentre = async locator => {
  const box = await locator.boundingBox();
  return Math.abs(box.x + box.width / 2 - 375 / 2);
};

test("on a phone nothing scrolls sideways and Ask out loud is centred", async ({ page }) => {
  await openNotes(page);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await openAsk(page);
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "Speak your question" }).click();
  await expect(page.getByRole("heading", { name: "Ask out loud" })).toBeVisible();
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  expect(await offCentre(page.locator(".margin-orb"))).toBeLessThanOrEqual(2);
  await expect(page.getByRole("button", { name: "Ask another" })).toBeVisible({ timeout: 20000 });
  expect(await overflow(page)).toBeLessThanOrEqual(0);
  expect(await offCentre(page.locator(".margin-orb"))).toBeLessThanOrEqual(2);
});

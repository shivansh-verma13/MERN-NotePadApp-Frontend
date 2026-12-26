import { ANSWER, CLOSING, expect, FACT, openAsk, openNotes, played, said, test } from "./support/app.mjs";

const askOutLoud = page => page.getByRole("button", { name: "Speak your question" }).click();
// Nothing is pressed: going quiet sends the question.
const answered = page => expect(page.getByRole("button", { name: "Ask another" })).toBeVisible({ timeout: 20000 });
const lead = expect.stringMatching(/^lead-/);
const searching = expect.stringMatching(/^searching-/);

test("Ask by text shows the answer with the lines it came from", async ({ page, api }) => {
  await openAsk(page);
  await page.getByRole("textbox", { name: "Ask Margin about your notes" }).fill("How long is the lock-in?");
  await page.getByRole("button", { name: "Ask", exact: true }).last().click();
  await expect(page.getByRole("log", { name: "Conversation" })).toContainText(FACT);
  await expect(page.getByRole("list", { name: "Lines from your notes" })).toContainText("Lock-in is 11 months.");
  expect(api.question).toBe("How long is the lock-in?");
  expect(api.spoken).toEqual([]);

  await page.getByRole("button", { name: "Listen" }).click();
  await expect.poll(() => played(page)).toBe(3);
  expect(api.spoken).toEqual([lead, FACT, CLOSING]);
});

test("Ask out loud sends the question when the speaker stops and answers in the hosted voice", async ({ page, api }) => {
  await openAsk(page);
  await askOutLoud(page);
  await answered(page);
  expect(api.question).toBe("how long is the lock-in");
  await expect.poll(() => played(page), { timeout: 15000 }).toBe(4);
  expect(api.spoken).toEqual([searching, lead, FACT, CLOSING]);
  expect(await said(page)).toEqual([]);
});

test("when the hosted voice fails, the browser's voice reads the answer", async ({ page, api }) => {
  api.speak = body => ({ status: body.text === FACT ? 503 : 200 });
  await openAsk(page);
  await askOutLoud(page);
  await answered(page);
  await expect.poll(() => said(page), { timeout: 15000 }).toEqual([FACT, CLOSING]);
});

test("a speak reply that takes seven seconds still uses the hosted voice", async ({ page, api }) => {
  api.speak = body => ({ status: 200, delay: body.text === FACT ? 7000 : 0 });
  await openAsk(page);
  await askOutLoud(page);
  await answered(page);
  await expect.poll(() => played(page), { timeout: 25000 }).toBe(4);
  expect(await said(page)).toEqual([]);
});

test("the parts of a long answer are asked for before they are needed, two at a time", async ({ page, api }) => {
  const parts = ["Part one.", "Part two.", "Part three.", "Part four."];
  api.answer = { ...ANSWER, speech: parts.map((text, index) => ({ text, ticket: "made-up-" + index })) };
  let open = 0;
  let most = 0;
  api.speak = body => {
    if (body.text) {
      most = Math.max(most, ++open);
      setTimeout(() => open--, 500);
    }
    return { status: 200, delay: body.text ? 500 : 0 };
  };
  await openAsk(page);
  await page.getByRole("textbox", { name: "Ask Margin about your notes" }).fill("How long?");
  await page.getByRole("button", { name: "Ask", exact: true }).last().click();
  await page.getByRole("button", { name: "Listen" }).click();
  await expect.poll(() => played(page), { timeout: 15000 }).toBe(5);
  expect(api.spoken).toEqual([lead, ...parts]);
  expect(most).toBe(2);
});

test("Speak a note tidies the browser's words and saves them", async ({ page, api }) => {
  await openNotes(page);
  await page.getByRole("button", { name: "Speak", exact: true }).click();
  await page.getByRole("button", { name: "Start speaking" }).click();
  await expect(page.getByText("how long is the lock-in")).toBeVisible();
  await page.getByRole("button", { name: "Stop and tidy" }).click();
  const paper = page.getByRole("form", { name: "Check and save" });
  await expect(paper.getByRole("textbox", { name: "Content" })).toHaveValue("Buy milk and bread.");
  await paper.getByRole("button", { name: "Save note" }).click();
  await expect(page.getByRole("list", { name: "Your notes" })).toContainText("Shopping");
  expect(api.notes.at(-1)).toMatchObject({ title: "Shopping", content: "Buy milk and bread." });
});

test("Speak a note with better dictation records the microphone and sends a WAV", async ({ page, api }) => {
  api.features.dictate = { on: true, version: 1, used: 0, limit: 20 };
  await openNotes(page);
  await page.getByRole("button", { name: "Speak", exact: true }).click();
  await page.getByRole("button", { name: "Start speaking" }).click();
  // Long enough for the fake microphone to give the recorder some sound.
  await page.waitForTimeout(2500);
  await page.getByRole("button", { name: "Stop and tidy" }).click();
  await expect(page.getByRole("form", { name: "Check and save" })).toBeVisible({ timeout: 15000 });
  expect(api.recording.subarray(0, 4).toString()).toBe("RIFF");
  expect(api.recording.length).toBeGreaterThan(16000);
  expect(api.calls).toContain("POST /ai/tidy");
});

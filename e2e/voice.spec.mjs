import { ANSWER, SECOND, expect, FACT, openAsk, openNotes, played, said, test } from "./support/app.mjs";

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
  expect(api.spoken).toEqual([lead, FACT, SECOND]);
});

test("Ask out loud sends the question when the speaker stops and answers in the hosted voice", async ({ page, api }) => {
  // Time for the line said while looking to be heard. One not heard before the answer is dropped.
  api.askTakes = 800;
  await openAsk(page);
  await askOutLoud(page);
  await answered(page);
  expect(api.question).toBe("how long is the lock-in");
  await expect(page.getByText(/from your note|From “/i)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Open note" })).toBeVisible();
  await expect.poll(() => played(page), { timeout: 15000 }).toBe(3);
  // The other fixed lines are fetched only once the answer has been said.
  expect(api.spoken.slice(0, 3)).toEqual([searching, FACT, SECOND]);
  expect(await said(page)).toEqual([]);
});

test("when the hosted voice fails, the browser's voice reads the answer", async ({ page, api }) => {
  api.speak = body => ({ status: body.text === FACT ? 503 : 200 });
  await openAsk(page);
  await askOutLoud(page);
  await answered(page);
  await expect.poll(() => said(page), { timeout: 15000 }).toEqual([FACT, SECOND]);
});

test("a speak reply that takes seven seconds still uses the hosted voice", async ({ page, api }) => {
  api.askTakes = 800;
  api.speak = body => ({ status: 200, delay: body.text === FACT ? 7000 : 0 });
  await openAsk(page);
  await askOutLoud(page);
  await answered(page);
  await expect.poll(() => played(page), { timeout: 25000 }).toBe(3);
  expect(await said(page)).toEqual([]);
});

// Sound that arrives a little faster than it is said, as from the real server.
const slowly = seconds => ({ status: 200, slowly: { seconds, every: 200 } });

test("the question is sent at once and the answer is heard before all of its sound has come", async ({ page, api }) => {
  // The first fixed line takes far longer than the question.
  api.speak = body => body.text ? slowly(3) : { status: 200, slowly: { seconds: 4, every: 1500 } };
  api.askTakes = 500;
  await openAsk(page);
  await askOutLoud(page);
  await answered(page);
  await expect.poll(() => played(page), { timeout: 20000 }).toBe(2);
  const { heard, wordsAt } = await page.evaluate(() => ({ heard: window.__heard, wordsAt: window.__wordsAt }));
  // The quiet that ends a question is 1.8 seconds at most.
  expect(api.askedAt - wordsAt).toBeLessThan(2600);
  const factDone = api.slowSound.finished.find(({ said }) => said === FACT).at;
  expect(factDone - heard[0]).toBeGreaterThan(800);
  // From the answer to its first sound.
  expect(heard[0] - api.askedAt - api.askTakes).toBeLessThan(1800);
  // The next part of the three-second one follows soon after it.
  expect(heard[1] - heard[0]).toBeLessThan(4200);
  expect(await said(page)).toEqual([]);
});

test("a browser that cannot play sound as it arrives still says the answer in the hosted voice", async ({ page, api }) => {
  await page.addInitScript(() => {
    window.MediaSource.prototype.addSourceBuffer = () => { throw new DOMException("No", "NotSupportedError"); };
  });
  api.askTakes = 800;
  api.speak = body => body.text ? slowly(1) : { status: 200, delay: 0 };
  await openAsk(page);
  await askOutLoud(page);
  await answered(page);
  await expect.poll(() => played(page), { timeout: 20000 }).toBe(3);
  expect(await said(page)).toEqual([]);
});

test("a fixed line heard once is ready on the next visit without asking for it", async ({ page, api }) => {
  api.askTakes = 800;
  await openAsk(page);
  await askOutLoud(page);
  await answered(page);
  await expect.poll(() => api.spoken.filter(line => /^(searching|not-found)-/.test(line)).length, { timeout: 15000 }).toBe(5);
  await expect.poll(() => page.evaluate(async () => (await (await caches.open("margin-voice-test-lines")).keys()).length)).toBe(5);
  // Only the fixed lines: nothing that came from a note.
  expect(await page.evaluate(() => caches.keys())).toEqual(["margin-voice-test-lines"]);
  api.spoken.length = 0;
  await openAsk(page);
  await askOutLoud(page);
  await answered(page);
  await expect.poll(() => played(page), { timeout: 15000 }).toBe(3);
  expect(api.spoken).toEqual([FACT, SECOND]);
});

test("the parts of a long answer are asked for before they are needed, one at a time", async ({ page, api }) => {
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
  expect(most).toBe(1);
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

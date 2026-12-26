import test from "node:test";
import assert from "node:assert/strict";
import { randomBytes, createHmac } from "node:crypto";
import { createProxy } from "../netlify/functions/notes-proxy.mjs";

test("proxy signs the platform IP, preserves API cookies and never trusts client proxy headers", async () => {
  const secret = randomBytes(32).toString("hex");
  const now = 1792644000000;
  let forwarded;
  const proxy = createProxy({ secret, now: () => now, fetchImpl: async (url, options) => {
    forwarded = { url, ...options };
    return new Response('{"ok":true}', { headers: { "Set-Cookie": "synthetic=session; HttpOnly; Secure; Path=/", "Content-Type": "application/json" } });
  } });
  const response = await proxy(new Request("https://notes.example.test/notepad/user/login?mode=test", {
    method: "POST", body: "{}", headers: { Origin: "https://notes.example.test", "X-Notes-Request": "1", Cookie: "synthetic=old",
      "X-Notes-Client-IP": "198.51.100.99", "X-Forwarded-For": "198.51.100.99", "X-Notes-Proxy-Signature": "forged" }
  }), { ip: "192.0.2.5" });
  assert.equal(forwarded.url, "https://notepadapp.onrender.com/notepad/user/login?mode=test");
  assert.equal(forwarded.headers.get("X-Notes-Client-IP"), "192.0.2.5");
  assert.equal(forwarded.headers.get("X-Forwarded-For"), null);
  assert.equal(forwarded.headers.get("Cookie"), "synthetic=old");
  assert.equal(forwarded.body.toString("utf8"), "{}");
  assert.equal(forwarded.headers.get("X-Notes-Proxy-Signature"), createHmac("sha256", secret)
    .update(JSON.stringify([String(now), "192.0.2.5", "POST", "/notepad/user/login?mode=test"])).digest("hex"));
  assert.match(response.headers.get("Set-Cookie"), /HttpOnly/);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.equal(response.headers.get("X-Content-Type-Options"), "nosniff");
  assert.match(response.headers.get("Content-Security-Policy"), /default-src 'none'/);
  assert.equal(forwarded.redirect, "manual");
});

test("proxy fails closed on configuration, oversize bodies, redirects and transport errors", async () => {
  const req = () => new Request("https://notes.example.test/notepad/user/login");
  assert.equal((await createProxy()(req(), { ip: "192.0.2.1" })).status, 503);
  const secret = randomBytes(32).toString("hex");
  let calls = 0;
  const proxy = createProxy({ secret, fetchImpl: async () => { calls++; return new Response(null, { status: 302, headers: { Location: "https://evil.test" } }); } });
  assert.equal((await proxy(req(), { ip: "not-an-IP" })).status, 503);
  assert.equal((await proxy(new Request("https://notes.example.test/notepad/notes/newNote", { method: "POST", body: "x".repeat(256 * 1024 + 1) }), { ip: "192.0.2.1" })).status, 413);
  assert.equal(calls, 0);
  assert.equal((await proxy(req(), { ip: "192.0.2.1" })).status, 502);
  const unavailable = createProxy({ secret, fetchImpl: async () => { throw new Error("private transport detail"); } });
  const failed = await unavailable(req(), { ip: "192.0.2.1" });
  assert.equal(failed.status, 502);
  assert.doesNotMatch(await failed.text(), /private transport/);
});

test("proxy rejects an interrupted upload without forwarding its partial body", async () => {
  let reads = 0;
  const body = new ReadableStream({
    pull(controller) {
      if (++reads === 1) controller.enqueue(new TextEncoder().encode('{"title":'));
      else controller.error(new Error("private upload detail"));
    },
  });
  let calls = 0;
  const proxy = createProxy({
    secret: randomBytes(32).toString("hex"),
    fetchImpl: async () => { calls++; return new Response(); },
  });
  const response = await proxy(new Request("https://notes.example.test/notepad/notes/newNote", {
    method: "POST", body, duplex: "half",
  }), { ip: "192.0.2.1" });
  assert.equal(response.status, 400);
  assert.equal(response.headers.get("Cache-Control"), "no-store");
  assert.deepEqual(await response.json(), { message: "Unable to read request body. Please retry." });
  assert.equal(calls, 0);
});

test("only note writes can forward formatting payloads above the default limit", async () => {
  const secret = randomBytes(32).toString("hex");
  const body = JSON.stringify({ content: "x".repeat(150 * 1024) });
  const proxy = createProxy({ secret, fetchImpl: async (_url, options) => {
    assert.equal(options.body.length, Buffer.byteLength(body));
    return new Response(null, { status: 204 });
  } });
  const request = (path, method) => new Request("https://notes.example.test/notepad/" + path, { method, body });
  const context = { ip: "192.0.2.1" };
  assert.equal((await proxy(request("notes/newNote", "POST"), context)).status, 204);
  assert.equal((await proxy(request("notes/updateNote", "PATCH"), context)).status, 204);
  assert.equal((await proxy(request("research/preview", "POST"), context)).status, 413);
});

test("recovery actions preserve provenance and responses are never cacheable", async () => {
  const proxy = createProxy({
    secret: randomBytes(32).toString("hex"),
    fetchImpl: async (url, { headers, body }) => {
      assert.match(url, /^https:\/\/notepadapp\.onrender\.com\/notepad\/user\/(recovery-code|password-reset|email-recovery\/(enroll|verify|request-reset|confirm-reset))$/);
      assert.equal(headers.get("X-Notes-Request"), "1");
      assert.equal(headers.get("Origin"), "https://notes.example.test");
      assert.ok(headers.get("X-Notes-Proxy-Signature"));
      assert.equal(body.toString("utf8"), "{}");
      return new Response("synthetic-response", { headers: { "Cache-Control": "public, max-age=3600" } });
    },
  });
  for (const action of ["recovery-code", "password-reset", "email-recovery/enroll", "email-recovery/verify", "email-recovery/request-reset", "email-recovery/confirm-reset"]) {
    const response = await proxy(new Request("https://notes.example.test/notepad/user/" + action, {
      method:"POST", body:"{}", headers: { Origin: "https://notes.example.test", "X-Notes-Request": "1" },
    }), { ip:"192.0.2.5" });
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("Cache-Control"), "no-store");
  }
});

test("only the photo route forwards a large body, and only as JPEG", async () => {
  const secret = randomBytes(32).toString("hex");
  const sent = [];
  const proxy = createProxy({ secret, fetchImpl: async (url, options) => {
    sent.push({ url, size: options.body.length, type: options.headers.get("Content-Type"), bytes: options.body });
    return new Response(null, { status: 204 });
  } });
  const post = (path, type, size) => proxy(new Request("https://notes.example.test/notepad/" + path, {
    method: "POST", body: new Uint8Array(size).fill(0xff), headers: { "Content-Type": type },
  }), { ip: "192.0.2.1" });
  assert.equal((await post("ai/photo", "image/jpeg", 600 * 1024)).status, 204);
  assert.equal(sent[0].size, 600 * 1024);
  assert.equal(sent[0].type, "image/jpeg");
  assert.equal(sent[0].bytes[0], 0xff);
  assert.equal((await post("ai/photo", "image/jpeg", 600 * 1024 + 1)).status, 413);
  assert.equal((await post("ai/photo", "image/png", 10)).status, 415);
  assert.equal((await post("ai/photo", "application/json", 10)).status, 415);
  for (const path of ["ai/ask", "ai/tidy", "ai/photo/extra", "research/preview"]) {
    assert.equal((await post(path, "image/jpeg", 200 * 1024)).status, 413, path);
  }
  assert.equal(sent.length, 1);
});

test("Margin routes wait 50 seconds for the API and other routes 20", async t => {
  const timeout = t.mock.method(AbortSignal, "timeout");
  const proxy = createProxy({ secret: randomBytes(32).toString("hex"), fetchImpl: async () => new Response("{}") });
  const get = path => proxy(new Request("https://notes.example.test/notepad/" + path), { ip: "192.0.2.1" });
  await get("ai/settings");
  await get("notes/all-notes");
  assert.deepEqual(timeout.mock.calls.map(call => call.arguments[0]), [50000, 20000]);
});

test("proxy passes spoken audio through byte for byte", async () => {
  const sound = Uint8Array.from([0x49, 0x44, 0x33, 0xff, 0xfb, 0x00, 0x80]);
  const proxy = createProxy({ secret: randomBytes(32).toString("hex"),
    fetchImpl: async () => new Response(sound, { headers: { "Content-Type": "audio/mpeg" } }) });
  const response = await proxy(new Request("https://notes.example.test/notepad/ai/voice/speak", { method: "POST", body: "{}" }), { ip: "192.0.2.1" });
  assert.equal(response.headers.get("Content-Type"), "audio/mpeg");
  assert.deepEqual(new Uint8Array(await response.arrayBuffer()), sound);
});

test("proxy passes sound on while the rest is still being made", async () => {
  let maker;
  const body = new ReadableStream({ start(controller) { maker = controller; } });
  const proxy = createProxy({ secret: randomBytes(32).toString("hex"),
    fetchImpl: async () => new Response(body, { headers: { "Content-Type": "audio/mpeg" } }) });
  maker.enqueue(Uint8Array.of(1));
  const response = await proxy(new Request("https://notes.example.test/notepad/ai/voice/speak", { method: "POST", body: "{}" }), { ip: "192.0.2.1" });
  const reader = response.body.getReader();
  assert.deepEqual((await reader.read()).value, Uint8Array.of(1));
  maker.enqueue(Uint8Array.of(2));
  maker.close();
  assert.deepEqual((await reader.read()).value, Uint8Array.of(2));
});

test("spoken pieces pass through byte for byte, only as WAV and only up to thirty seconds", async () => {
  const sent = [];
  const proxy = createProxy({ secret: randomBytes(32).toString("hex"), fetchImpl: async (url, { body }) => {
    sent.push(body);
    return new Response(null, { status: 204 });
  } });
  const post = (type, size, path = "ai/dictate") => proxy(new Request("https://notes.example.test/notepad/" + path, {
    method: "POST", body: new Uint8Array(size).fill(0x80), headers: { "Content-Type": type },
  }), { ip: "192.0.2.1" });
  assert.equal((await post("audio/wav", 960044)).status, 204);
  assert.deepEqual([sent[0].length, sent[0][960043]], [960044, 0x80]);
  assert.equal((await post("audio/wav", 960045)).status, 413);
  assert.equal((await post("audio/webm", 10)).status, 415);
  assert.equal((await post("audio/wav", 200 * 1024, "ai/tidy")).status, 413);
  assert.equal(sent.length, 1);
});

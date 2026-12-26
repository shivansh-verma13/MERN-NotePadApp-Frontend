import { createHmac } from "node:crypto";
import { isIP } from "node:net";

const API = "https://notepadapp.onrender.com";
const MAX_BODY = 128 * 1024;
const MAX_NOTE_WRITE_BODY = 256 * 1024;
const MAX_PHOTO_BODY = 600 * 1024;
// Thirty seconds of 16 kHz one-channel WAV and its header.
const MAX_AUDIO_BODY = 30 * 32000 + 44;
// Margin replies take longer than note calls, and may follow a server wake-up.
const TIMEOUT = 20000;
const MARGIN_TIMEOUT = 50000;
// public/_headers covers files only, so replies from this function carry their own.
const REPLY_HEADERS = {
  "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff", "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
};
const jsonError = (message, status) => Response.json({ message }, { status, headers: REPLY_HEADERS });

export function createProxy({ secret, fetchImpl = fetch, now = Date.now } = {}) {
  return async (request, context) => {
    if (typeof secret !== "string" || secret.length < 32 || !isIP(context?.ip || "")) {
      return jsonError("API proxy is not configured", 503);
    }
    const incoming = new URL(request.url);
    if (!incoming.pathname.startsWith("/notepad/") || !["GET", "HEAD", "POST", "PATCH", "DELETE", "OPTIONS"].includes(request.method)) {
      return jsonError("Unknown API route", 404);
    }
    const noteWrite = (request.method === "POST" && incoming.pathname === "/notepad/notes/newNote") ||
      (request.method === "PATCH" && incoming.pathname === "/notepad/notes/updateNote");
    const photo = request.method === "POST" && incoming.pathname === "/notepad/ai/photo";
    if (photo && request.headers.get("Content-Type")?.trim().toLowerCase() !== "image/jpeg") {
      return jsonError("Send a JPEG photo.", 415);
    }
    const speech = request.method === "POST" && incoming.pathname === "/notepad/ai/dictate";
    if (speech && request.headers.get("Content-Type")?.trim().toLowerCase() !== "audio/wav") {
      return jsonError("Send a WAV recording.", 415);
    }
    let maxBody = noteWrite ? MAX_NOTE_WRITE_BODY : MAX_BODY;
    if (photo) maxBody = MAX_PHOTO_BODY;
    if (speech) maxBody = MAX_AUDIO_BODY;
    let body;
    if (request.body) {
      try {
        const reader = request.body.getReader();
        const chunks = [];
        let size = 0;
        try {
          while (true) {
            const { value, done } = await reader.read();
            if (done) break;
            size += value.length;
            if (size > maxBody) {
              void reader.cancel().catch(() => {});
              return jsonError("Invalid request body", 413);
            }
            chunks.push(value);
          }
        } finally {
          reader.releaseLock();
        }
        body = Buffer.concat(chunks);
      } catch {
        return jsonError("Unable to read request body. Please retry.", 400);
      }
    }
    const headers = new Headers();
    for (const name of ["Accept", "Content-Type", "Cookie", "Origin", "X-Notes-Request", "Access-Control-Request-Method", "Access-Control-Request-Headers"]) {
      if (request.headers.has(name)) headers.set(name, request.headers.get(name));
    }
    const time = String(now());
    const path = incoming.pathname + incoming.search;
    headers.set("X-Notes-Client-IP", context.ip);
    headers.set("X-Notes-Proxy-Time", time);
    headers.set("X-Notes-Proxy-Signature", createHmac("sha256", secret)
      .update(JSON.stringify([time, context.ip, request.method, path])).digest("hex"));
    try {
      const upstream = await fetchImpl(API + path, { method: request.method, headers, body,
        redirect: "manual", signal: AbortSignal.timeout(incoming.pathname.startsWith("/notepad/ai/") ? MARGIN_TIMEOUT : TIMEOUT) });
      // Never forward proxy credentials to a redirect destination.
      if (upstream.status >= 300 && upstream.status < 400) return jsonError("Unexpected API redirect", 502);
      const responseHeaders = new Headers(upstream.headers);
      for (const name of ["Content-Length", "Content-Encoding", "Transfer-Encoding", "Connection"]) responseHeaders.delete(name);
      for (const [name, value] of Object.entries(REPLY_HEADERS)) responseHeaders.set(name, value);
      return new Response(upstream.body, { status: upstream.status, headers: responseHeaders });
    } catch {
      return jsonError("API temporarily unavailable. Please retry.", 502);
    }
  };
}

export default (request, context) => createProxy({ secret: process.env.NOTES_PROXY_SECRET })(request, context);
export const config = { path: "/notepad/*" };

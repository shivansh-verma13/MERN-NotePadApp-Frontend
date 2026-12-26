import { createServer } from "node:http";

// One frame of silent MP3: 24 kHz, one channel, 48 kbit/s, 24 ms.
const FRAME = Buffer.alloc(144);
FRAME.set([0xff, 0xf3, 0x64, 0xc0]);
const FRAME_SECONDS = 0.024;

/**
 * Speaks like the real server: an MP3 that arrives in pieces while it is being made. Tests send
 * a page's request here, because an answer given by the test itself always arrives all at once.
 */
export async function startSlowSound() {
  const finished = [];
  const server = createServer(async (request, response) => {
    const { searchParams } = new URL(request.url, "http://127.0.0.1");
    const [seconds, every] = [Number(searchParams.get("seconds")), Number(searchParams.get("every"))];
    response.writeHead(200, { "Content-Type": "audio/mpeg", "Cache-Control": "no-store" });
    // A quarter of a second of sound at a time.
    for (let left = Math.round(seconds / FRAME_SECONDS); left > 0 && !response.destroyed; left -= 10) {
      response.write(Buffer.concat(Array(Math.min(10, left)).fill(FRAME)));
      await new Promise(resolve => setTimeout(resolve, every));
    }
    if (response.destroyed) return;
    response.end();
    finished.push({ said: searchParams.get("said"), at: Date.now() });
  });
  await new Promise(resolve => server.listen(0, "127.0.0.1", resolve));
  return {
    finished,
    address: (said, { seconds, every }) => `http://127.0.0.1:${server.address().port}/?${new URLSearchParams({ said, seconds, every })}`,
    async close() {
      server.closeAllConnections();
      await new Promise(resolve => server.close(resolve));
    },
  };
}

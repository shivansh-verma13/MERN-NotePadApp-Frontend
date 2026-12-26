// Plays a clip while the rest of it is still arriving, in browsers that can.
// iPhones only have the managed kind.
const Source = () => window.MediaSource ?? window.ManagedMediaSource;

export function canPlayLive(type) {
  try { return Boolean(type && Source()?.isTypeSupported(type)); } catch { return false; }
}

// Sound to have in hand throughout, so an uneven connection does not break up a word.
const HEAD_START = 0.6;
// A first piece this long shows that the sound comes faster than it is said.
const LARGE_PIECE = 1;
// A browser that has not opened the clip by then will not.
export const OPEN_MS = 1500;

/**
 * True when what has come, and the rest at the speed it is coming, will last to the end.
 * `total` is a guess at the length of the clip; all three are in seconds.
 */
export function enoughToStart({ buffered, first, since, total }) {
  if (buffered <= first) return buffered >= LARGE_PIECE;
  const speed = since > 0 ? (buffered - first) / since : Infinity;
  return buffered >= HEAD_START + Math.max(0, total * (1 - speed));
}

/**
 * Feeds a sound into an audio element as it arrives. `ready` resolves when it can start and
 * rejects when this browser cannot do it, in which case the whole clip can still be played.
 */
export function playLive(element, sound, total) {
  const media = new (Source())();
  const url = URL.createObjectURL(media);
  let unfollow = () => {};
  let timer;
  const close = () => {
    clearTimeout(timer);
    unfollow();
    URL.revokeObjectURL(url);
  };
  const ready = new Promise((resolve, reject) => {
    timer = setTimeout(() => reject(new Error("The clip did not open.")), OPEN_MS);
    media.addEventListener("sourceopen", () => {
      clearTimeout(timer);
      let buffer;
      let at = 0;
      function feed() {
        try {
          if (buffer.updating || media.readyState !== "open") return;
          const { chunks } = sound;
          if (at < chunks.length) return void buffer.appendBuffer(chunks[at++]);
          const ranges = buffer.buffered;
          const buffered = ranges.length ? ranges.end(ranges.length - 1) : 0;
          if (sound.ended) {
            media.endOfStream();
            if (buffered) resolve();
            else reject(new Error("The clip held no sound."));
            return;
          }
          if (!at) return;
          // Speed is taken from when the pieces arrived. Several may have come before this began.
          const first = buffered * chunks[0].length / chunks.reduce((sum, chunk) => sum + chunk.length, 0);
          if (enoughToStart({ buffered, first, since: (sound.lastAt - sound.firstAt) / 1000, total })) resolve();
        } catch (error) { reject(error); }
      }
      try {
        buffer = media.addSourceBuffer(sound.type);
        buffer.addEventListener("updateend", feed);
        buffer.addEventListener("error", () => reject(new Error("The clip could not be read.")));
        unfollow = sound.follow(feed);
        feed();
      } catch (error) { reject(error); }
    }, { once: true });
  });
  // An iPhone will not open a managed clip that could also play on a television.
  if (!window.MediaSource) element.disableRemotePlayback = true;
  element.src = url;
  return { ready, close };
}

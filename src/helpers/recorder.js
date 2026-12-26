// Records a spoken note and turns it into the one kind of sound the server accepts:
// 16 kHz one-channel WAV, in pieces of at most 30 seconds.
export const SAMPLE_RATE = 16000;
export const PIECE_SECONDS = 30;
export const MAX_NOTE_SECONDS = 180;
const TYPES = ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg;codecs=opus"];

export const canRecord = () => Boolean(window.MediaRecorder && window.OfflineAudioContext && navigator.mediaDevices?.getUserMedia);

/** Phones cannot give the microphone to speech recognition and a recorder at once. */
export function sharesMicrophone() {
  const { userAgent, maxTouchPoints } = navigator;
  // An iPad calls itself a Mac.
  return !/android|iphone|ipad|ipod/i.test(userAgent) && !(/macintosh/i.test(userAgent) && maxTouchPoints > 1);
}

/** Asks for the microphone at once, so call it from a tap. */
export function startRecording() {
  const chunks = [];
  let stream;
  let recorder;
  let cancelled = false;
  const release = () => stream?.getTracks().forEach(track => track.stop());
  const started = navigator.mediaDevices.getUserMedia({ audio: true }).then(granted => {
    stream = granted;
    if (cancelled) return release();
    const mimeType = TYPES.find(type => window.MediaRecorder.isTypeSupported?.(type));
    recorder = new window.MediaRecorder(stream, mimeType ? { mimeType } : {});
    recorder.ondataavailable = event => { if (event.data.size) chunks.push(event.data); };
    recorder.start(1000);
  }).catch(error => {
    release();
    throw error;
  });

  return {
    started,
    /** Resolves with everything recorded, or null if there is nothing. */
    async stop() {
      try { await started; } catch { return null; }
      if (recorder && recorder.state !== "inactive") {
        await new Promise(resolve => {
          recorder.onstop = resolve;
          recorder.stop();
          // Some browsers never report the end; do not leave the person waiting.
          setTimeout(resolve, 2000);
        });
      }
      release();
      return chunks.length ? new Blob(chunks, { type: recorder.mimeType }) : null;
    },
    cancel() {
      cancelled = true;
      if (recorder && recorder.state !== "inactive") recorder.stop();
      release();
    },
  };
}

const PIECE = PIECE_SECONDS * SAMPLE_RATE;
const BLOCK = SAMPLE_RATE / 10;
const SEARCH = 3 * SAMPLE_RATE;

/** Splits where it is quietest near the end of each piece, so words are not cut in half. */
export function splitSamples(samples) {
  const pieces = [];
  let from = 0;
  while (samples.length - from > PIECE) {
    let cut = from + PIECE;
    let quietest = Infinity;
    for (let at = from + PIECE - SEARCH; at + BLOCK <= from + PIECE; at += BLOCK) {
      let energy = 0;
      for (let index = at; index < at + BLOCK; index++) energy += samples[index] * samples[index];
      if (energy < quietest) {
        quietest = energy;
        cut = at + BLOCK / 2;
      }
    }
    pieces.push(samples.subarray(from, cut));
    from = cut;
  }
  // Under a fifth of a second holds no word.
  if (samples.length - from >= SAMPLE_RATE / 5) pieces.push(samples.subarray(from));
  return pieces;
}

export function encodeWav(samples) {
  const view = new DataView(new ArrayBuffer(44 + samples.length * 2));
  const tag = (at, value) => [...value].forEach((letter, index) => view.setUint8(at + index, letter.charCodeAt(0)));
  tag(0, "RIFF");
  view.setUint32(4, 36 + samples.length * 2, true);
  tag(8, "WAVE");
  tag(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, SAMPLE_RATE, true);
  view.setUint32(28, SAMPLE_RATE * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  tag(36, "data");
  view.setUint32(40, samples.length * 2, true);
  samples.forEach((sample, index) => view.setInt16(44 + index * 2, Math.max(-1, Math.min(1, sample)) * 0x7fff, true));
  return new Blob([view.buffer], { type: "audio/wav" });
}

/** A recording in whatever form the browser made it, as WAV pieces ready to send. */
export async function toPieces(recording) {
  // Decoding in a 16 kHz context also resamples.
  const context = new window.OfflineAudioContext(1, 1, SAMPLE_RATE);
  const audio = await context.decodeAudioData(await recording.arrayBuffer());
  const samples = audio.getChannelData(0).subarray(0, MAX_NOTE_SECONDS * SAMPLE_RATE);
  return splitSamples(samples).map(encodeWav);
}

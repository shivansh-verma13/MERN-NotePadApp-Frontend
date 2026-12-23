export const recogniser = () => window.SpeechRecognition ?? window.webkitSpeechRecognition ?? null;

/** True only when the browser says it can turn speech into text on this device. */
export async function worksOnDevice(Recognition, lang) {
  try {
    return await Recognition.available({ langs: [lang], processLocally: true }) === "available";
  } catch {
    return false;
  }
}

export const reducedMotion = () => Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);

/** Reports the live input level (0 to 1). Returns a function that releases the microphone. */
export function startLevelMeter(onLevel) {
  const AudioContext = window.AudioContext ?? window.webkitAudioContext;
  // Android cannot share the microphone with the recogniser; there the orb follows recognised words instead.
  if (!AudioContext || !navigator.mediaDevices?.getUserMedia || /android/i.test(navigator.userAgent) || reducedMotion()) return () => {};
  let stopped = false;
  let release = () => {};
  navigator.mediaDevices.getUserMedia({ audio: true }).then(stream => {
    const stopTracks = () => stream.getTracks().forEach(track => track.stop());
    if (stopped) return stopTracks();
    release = stopTracks;
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 512;
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    let frame;
    const measure = () => {
      analyser.getByteTimeDomainData(samples);
      let sum = 0;
      for (const sample of samples) sum += ((sample - 128) / 128) ** 2;
      onLevel(Math.min(1, Math.sqrt(sum / samples.length) * 5));
      frame = requestAnimationFrame(measure);
    };
    measure();
    release = () => {
      cancelAnimationFrame(frame);
      stopTracks();
      context.close?.();
    };
  }).catch(() => {});
  return () => {
    stopped = true;
    release();
    onLevel(0);
  };
}

const NATURAL_KEY = "notes-natural-voice";

export function naturalVoiceOn() {
  try { return window.localStorage.getItem(NATURAL_KEY) === "on"; } catch { return false; }
}

export function setNaturalVoice(on) {
  try { window.localStorage.setItem(NATURAL_KEY, on ? "on" : "off"); } catch { /* storage is blocked */ }
}

const quality = voice => /natural|neural/i.test(voice.name) ? 3
  : /premium|enhanced|siri/i.test(voice.name) ? 2 : /google/i.test(voice.name) ? 1 : 0;

// Liked by ear; taken first when online voices are allowed.
const preferred = voice => voice.name === "Google UK English Male" ? 1 : 0;

// Online voices send the text away to be spoken, so they are used only after the person says yes.
function bestVoice(online) {
  const voices = window.speechSynthesis?.getVoices()
    .filter(voice => voice.localService === true || (online && quality(voice) > 0)) ?? [];
  const language = (navigator.language || "en").toLowerCase();
  const fit = voice => (voice.lang?.toLowerCase() === language ? 2 : 0) + (voice.default ? 1 : 0);
  const same = voices.filter(voice => voice.lang?.slice(0, 2).toLowerCase() === language.slice(0, 2));
  return same.sort((a, b) => preferred(b) - preferred(a) || quality(b) - quality(a) || fit(b) - fit(a))[0]
    ?? voices.find(voice => voice.default) ?? voices[0] ?? null;
}

export const localVoice = () => bestVoice(naturalVoiceOn());

/** True when saying yes to online voices would give a better one. */
export function betterVoiceAvailable() {
  const online = bestVoice(true);
  return !naturalVoiceOn() && Boolean(online) && online.localService === false;
}

/** True when this browser has a natural voice that works only online. */
export const hasOnlineVoice = () => bestVoice(true)?.localService === false;

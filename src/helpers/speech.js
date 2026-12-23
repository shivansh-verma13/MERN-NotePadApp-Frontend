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

// Only voices built into this device, so answer text is never sent elsewhere to be spoken.
export function localVoice() {
  const voices = window.speechSynthesis?.getVoices().filter(voice => voice.localService === true) ?? [];
  const language = (navigator.language || "en").toLowerCase();
  return voices.find(voice => voice.lang?.toLowerCase() === language)
    ?? voices.find(voice => voice.lang?.slice(0, 2).toLowerCase() === language.slice(0, 2))
    ?? voices.find(voice => voice.default) ?? voices[0] ?? null;
}

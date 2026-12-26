// Turns microphone samples into what the end-of-turn model expects. It follows the model's
// reference code: the last 8 seconds at 16 kHz, silence added at the front, the whole window
// scaled to zero mean and unit variance, then Whisper's 80-band log-mel spectrogram.
export const MODEL_RATE = 16000;
export const WINDOW_SAMPLES = 8 * MODEL_RATE;
export const MEL_BANDS = 80;
export const FRAMES = 800;

const FFT = 400;
const HOP = 160;
const BINS = FFT / 2 + 1;

/** Brings a recording to 16 kHz: a windowed-sinc low-pass, then picking the samples. */
export function resample(samples, rate) {
  if (rate === MODEL_RATE) return samples;
  const step = rate / MODEL_RATE;
  const cutoff = Math.min(1, 1 / step);
  const reach = 16 / cutoff;
  const out = new Float32Array(Math.floor(samples.length / step));
  for (let index = 0; index < out.length; index++) {
    const centre = index * step;
    let sum = 0;
    let weight = 0;
    for (let at = Math.max(0, Math.ceil(centre - reach)); at <= Math.min(samples.length - 1, centre + reach); at++) {
      const x = (at - centre) * cutoff;
      const gain = (x ? Math.sin(Math.PI * x) / (Math.PI * x) : 1) * (0.5 + 0.5 * Math.cos(Math.PI * (at - centre) / reach));
      sum += samples[at] * gain;
      weight += gain;
    }
    out[index] = sum / weight;
  }
  return out;
}

export function lastWindow(samples) {
  const out = new Float32Array(WINDOW_SAMPLES);
  const kept = samples.subarray(Math.max(0, samples.length - WINDOW_SAMPLES));
  out.set(kept, WINDOW_SAMPLES - kept.length);
  return out;
}

export function normalise(samples) {
  let mean = 0;
  for (const sample of samples) mean += sample;
  mean /= samples.length;
  let variance = 0;
  for (const sample of samples) variance += (sample - mean) ** 2;
  const scale = 1 / Math.sqrt(variance / samples.length + 1e-7);
  return samples.map(sample => (sample - mean) * scale);
}

// The Slaney mel scale: straight up to 1 kHz, logarithmic above it.
const LOG_STEP = Math.log(6.4) / 27;
export const hzToMel = hz => hz < 1000 ? hz * 3 / 200 : 15 + Math.log(hz / 1000) / LOG_STEP;
export const melToHz = mel => mel < 15 ? mel * 200 / 3 : 1000 * Math.exp((mel - 15) * LOG_STEP);

/** Triangles from 0 to 8 kHz, each scaled to the same area. */
export function melFilters() {
  const top = hzToMel(MODEL_RATE / 2);
  const edges = Array.from({ length: MEL_BANDS + 2 }, (_, index) => melToHz(top * index / (MEL_BANDS + 1)));
  return Array.from({ length: MEL_BANDS }, (_, band) => {
    const [low, peak, high] = edges.slice(band, band + 3);
    return Float64Array.from({ length: BINS }, (_, bin) => {
      const hz = bin * MODEL_RATE / FFT;
      return Math.max(0, Math.min((hz - low) / (peak - low), (high - hz) / (high - peak))) * 2 / (high - low);
    });
  });
}

const cos = Float64Array.from({ length: FFT }, (_, n) => Math.cos(2 * Math.PI * n / FFT));
const sin = Float64Array.from({ length: FFT }, (_, n) => -Math.sin(2 * Math.PI * n / FFT));
const hann = cos.map(value => 0.5 - 0.5 * value);

/** A Fourier transform of length 400: halved down to 25, then summed directly. */
export function fft(input) {
  const size = input.length;
  const re = new Float64Array(size);
  const im = new Float64Array(size);
  const turn = FFT / size;
  if (size % 2) {
    for (let k = 0; k < size; k++) {
      for (let n = 0; n < size; n++) {
        const angle = (k * n % size) * turn;
        re[k] += input[n] * cos[angle];
        im[k] += input[n] * sin[angle];
      }
    }
    return [re, im];
  }
  const half = size / 2;
  const even = new Float64Array(half);
  const odd = new Float64Array(half);
  for (let n = 0; n < half; n++) {
    even[n] = input[2 * n];
    odd[n] = input[2 * n + 1];
  }
  const [evenRe, evenIm] = fft(even);
  const [oddRe, oddIm] = fft(odd);
  for (let k = 0; k < half; k++) {
    const real = oddRe[k] * cos[k * turn] - oddIm[k] * sin[k * turn];
    const imaginary = oddRe[k] * sin[k * turn] + oddIm[k] * cos[k * turn];
    re[k] = evenRe[k] + real;
    im[k] = evenIm[k] + imaginary;
    re[k + half] = evenRe[k] - real;
    im[k + half] = evenIm[k] - imaginary;
  }
  return [re, im];
}

const filters = melFilters().map(weights => {
  const from = weights.findIndex(weight => weight > 0);
  let to = weights.length;
  while (!weights[to - 1]) to--;
  return { from, weights: weights.subarray(from, to) };
});

/** 80 bands by 800 frames, one band after another, from exactly 8 seconds of samples. */
export function logMel(samples) {
  const length = samples.length;
  const out = new Float32Array(MEL_BANDS * FRAMES);
  const frame = new Float64Array(FFT);
  const power = new Float64Array(BINS);
  let loudest = -Infinity;
  for (let at = 0; at < FRAMES; at++) {
    for (let n = 0; n < FFT; n++) {
      // Frames are centred, with the ends mirrored.
      let index = at * HOP - FFT / 2 + n;
      if (index < 0) index = -index;
      else if (index >= length) index = 2 * (length - 1) - index;
      frame[n] = samples[index] * hann[n];
    }
    const [re, im] = fft(frame);
    for (let bin = 0; bin < BINS; bin++) power[bin] = re[bin] * re[bin] + im[bin] * im[bin];
    for (let band = 0; band < MEL_BANDS; band++) {
      const { from, weights } = filters[band];
      let sum = 0;
      for (let bin = 0; bin < weights.length; bin++) sum += weights[bin] * power[from + bin];
      const value = Math.log10(Math.max(sum, 1e-10));
      out[band * FRAMES + at] = value;
      if (value > loudest) loudest = value;
    }
  }
  for (let index = 0; index < out.length; index++) out[index] = (Math.max(out[index], loudest - 8) + 4) / 4;
  return out;
}

/** Everything above, from a recording at any rate. */
export const turnFeatures = (samples, rate) => logMel(normalise(lastWindow(resample(samples, rate))));

import { fft, FRAMES, hzToMel, lastWindow, logMel, MEL_BANDS, melFilters, melToHz, normalise, resample, turnFeatures, WINDOW_SAMPLES } from "./turn-features";

const tone = (hz, rate, seconds, size = 0.5) =>
  Float32Array.from({ length: rate * seconds }, (_, n) => size * Math.sin(2 * Math.PI * hz * n / rate));

test("the transform matches the sum it stands for", () => {
  const input = Float64Array.from({ length: 400 }, (_, n) => Math.sin(n * 0.7) + Math.cos(n * n * 0.01));
  const [re, im] = fft(input);
  for (const k of [0, 1, 7, 25, 199, 200, 399]) {
    let real = 0;
    let imaginary = 0;
    input.forEach((value, n) => {
      real += value * Math.cos(2 * Math.PI * k * n / 400);
      imaginary -= value * Math.sin(2 * Math.PI * k * n / 400);
    });
    expect(re[k]).toBeCloseTo(real, 8);
    expect(im[k]).toBeCloseTo(imaginary, 8);
  }
});

test("the mel scale is Slaney's, and every filter covers the same area", () => {
  expect(hzToMel(1000)).toBeCloseTo(15, 10);
  expect(hzToMel(6400)).toBeCloseTo(42, 10);
  for (const hz of [60, 999, 1001, 7999]) expect(melToHz(hzToMel(hz))).toBeCloseTo(hz, 8);
  const filters = melFilters();
  expect(filters).toHaveLength(MEL_BANDS);
  // Area in hertz is 1; the narrow low ones are coarse at 40 Hz a bin.
  for (const weights of filters.slice(40)) expect(Math.abs(weights.reduce((sum, weight) => sum + weight * 40, 0) - 1)).toBeLessThan(0.1);
});

test("the window keeps the last 8 seconds, with silence added in front", () => {
  const short = lastWindow(new Float32Array([1, 2]));
  expect(short).toHaveLength(WINDOW_SAMPLES);
  expect([short[0], short.at(-2), short.at(-1)]).toEqual([0, 1, 2]);
  const long = lastWindow(Float32Array.from({ length: WINDOW_SAMPLES + 3 }, (_, n) => n));
  expect([long[0], long.at(-1)]).toEqual([3, WINDOW_SAMPLES + 2]);
});

test("normalising gives zero mean and unit variance, and leaves silence silent", () => {
  const out = normalise(tone(200, 16000, 1, 0.1).map(value => value + 0.3));
  const mean = out.reduce((sum, value) => sum + value, 0) / out.length;
  expect(mean).toBeCloseTo(0, 4);
  expect(out.reduce((sum, value) => sum + value * value, 0) / out.length).toBeCloseTo(1, 3);
  expect(normalise(new Float32Array(100)).every(value => value === 0)).toBe(true);
});

test("resampling keeps what can be heard at 16 kHz and removes what cannot", () => {
  const kept = resample(tone(440, 48000, 0.5), 48000);
  expect(kept).toHaveLength(8000);
  const wanted = tone(440, 16000, 0.5);
  for (let n = 100; n < 7900; n += 97) expect(kept[n]).toBeCloseTo(wanted[n], 2);
  const removed = resample(tone(12000, 48000, 0.5), 48000).subarray(100, 7900);
  expect(Math.max(...removed)).toBeLessThan(0.01);
  expect(resample(wanted, 16000)).toBe(wanted);
});

test("the spectrogram has Whisper's shape and scale, with a tone in the right band", () => {
  const out = logMel(lastWindow(tone(1000, 16000, 8)));
  expect(out).toHaveLength(MEL_BANDS * FRAMES);
  const column = Array.from({ length: MEL_BANDS }, (_, band) => out[band * FRAMES + 400]);
  const loudest = column.indexOf(Math.max(...column));
  const centre = melToHz(hzToMel(8000) * (loudest + 1) / (MEL_BANDS + 1));
  expect(Math.abs(centre - 1000)).toBeLessThan(40);
  // Nothing is more than 8 powers of ten below the loudest, which is 2 after scaling.
  const [low, high] = out.reduce(([a, b], value) => [Math.min(a, value), Math.max(b, value)], [Infinity, -Infinity]);
  expect(high - low).toBeCloseTo(2, 4);
  expect(logMel(new Float32Array(WINDOW_SAMPLES)).every(value => value === -1.5)).toBe(true);
});

test("a recording at any rate comes out the same size", () => {
  expect(turnFeatures(tone(300, 44100, 1), 44100)).toHaveLength(MEL_BANDS * FRAMES);
});

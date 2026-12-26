// Runs the end-of-turn model on this device, off the main thread.
import * as ort from "onnxruntime-web/wasm";
import { FRAMES, MEL_BANDS, turnFeatures } from "./turn-features";

ort.env.wasm.numThreads = 1;

// Large, so it gives way to the question and the voice.
const loading = fetch("/turn/smart-turn-v3.2-cpu.onnx", { priority: "low" }).then(async response => {
  if (!response.ok) throw new Error("The model could not be fetched");
  return ort.InferenceSession.create(new Uint8Array(await response.arrayBuffer()), { executionProviders: ["wasm"] });
});
loading.then(() => self.postMessage({ type: "ready" }), () => self.postMessage({ type: "failed" }));

self.onmessage = async ({ data: { id, samples, rate } }) => {
  try {
    const session = await loading;
    const input = new ort.Tensor("float32", turnFeatures(samples, rate), [1, MEL_BANDS, FRAMES]);
    const output = await session.run({ input_features: input });
    // Already a probability, despite the name the model gives it.
    self.postMessage({ type: "verdict", id, probability: output[session.outputNames[0]].data[0] });
  } catch {
    self.postMessage({ type: "failed" });
  }
};

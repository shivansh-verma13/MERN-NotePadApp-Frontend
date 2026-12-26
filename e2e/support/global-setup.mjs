import { execFileSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { toneWav } from "./wav.mjs";

const file = fileURLToPath(new URL("../.generated/question.wav", import.meta.url));

// What the fake microphone "hears": a spoken question made with the Windows
// voice, or a tone where there is none. Made on each run and not committed.
export default function setup() {
  mkdirSync(fileURLToPath(new URL("../.generated/", import.meta.url)), { recursive: true });
  try {
    if (process.platform !== "win32") throw new Error("No Windows speech here.");
    execFileSync("powershell.exe", ["-NoProfile", "-NonInteractive", "-Command",
      "Add-Type -AssemblyName System.Speech; $voice = New-Object System.Speech.Synthesis.SpeechSynthesizer; "
      + "$voice.SetOutputToWaveFile($env:E2E_WAV); $voice.Speak('How long is the lock in period for the flat?'); $voice.Dispose()"],
    { env: { ...process.env, E2E_WAV: file }, stdio: "ignore", timeout: 30000 });
  } catch {
    writeFileSync(file, toneWav(2));
  }
}

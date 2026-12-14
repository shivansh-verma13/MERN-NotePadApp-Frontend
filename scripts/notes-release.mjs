import { writeFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { setTimeout as delay } from "node:timers/promises";

const owner = "shivansh-verma13";
const frontendRepo = "MERN-NotePadApp-Frontend";
const backendRepo = "NotepadAppBackend";
const backendUrl = "https://notepadapp.onrender.com";
const siteUrl = "https://nottepaddapp.netlify.app";
// Bump this to the merged backend commit whenever the frontend requires a newer API.
const requiredBackend = "733c7a995390e568814454ab3b39884e8507be61";
const isSha = value => typeof value === "string" && /^[0-9a-f]{40}$/.test(value);

async function get(url) {
  return fetch(url, {
    cache: "no-store",
    signal: AbortSignal.timeout(12000),
    headers: { "User-Agent": "notes-release-check" },
  });
}

async function getJson(url) {
  const response = await get(url);
  if (!response.ok) throw new Error(`HTTP ${response.status} from ${new URL(url).hostname}`);
  return response.json();
}

async function githubCI(repo, sha, json) {
  const url = `https://api.github.com/repos/${owner}/${repo}/actions/workflows/checks.yml/runs` +
    `?branch=master&event=push&head_sha=${sha}&per_page=1`;
  const { workflow_runs: runs } = await json(url);
  const run = runs?.[0];
  if (run?.head_sha !== sha || run.status !== "completed") return false;
  return run.conclusion === "success";
}

export async function backendReady(json = getJson) {
  const health = await json(backendUrl + "/health");
  if (health.status !== "ready" || !isSha(health.commit)) return false;
  const url = `https://api.github.com/repos/${owner}/${backendRepo}/compare/${requiredBackend}...${health.commit}?per_page=1`;
  if (health.commit !== requiredBackend) {
    const comparison = await json(url);
    if (comparison.status !== "ahead") return false;
  }
  return githubCI(backendRepo, health.commit, json);
}

async function untilReady(label, predicate, seconds = 300) {
  const deadline = Date.now() + seconds * 1000;
  let lastError;
  while (Date.now() < deadline) {
    try {
      if (await predicate()) return;
    } catch (error) {
      lastError = error;
    }
    await delay(Math.min(20000, Math.max(0, deadline - Date.now())));
  }
  throw new Error(`${label} did not pass in ${seconds}s${lastError ? ": " + lastError.message : ""}`);
}

async function main(command, sha) {
  if (!isSha(sha)) throw new Error("A full Git commit SHA is required");
  if (command === "gate") {
    await untilReady("Frontend master CI for " + sha, () => githubCI(frontendRepo, sha, getJson));
    await untilReady("Compatible Render backend and its master CI", () => backendReady());
    console.log("Release gate passed for " + sha);
  } else if (command === "stamp") {
    await writeFile("build/release.json", JSON.stringify({ commit: sha }) + "\n");
  } else if (command === "smoke") {
    await untilReady("Live frontend version " + sha, async () => {
      const release = await getJson(`${siteUrl}/release.json?expected=${sha}`);
      return release.commit === sha;
    }, 420);
    const [homepage, signedOut, backend] = await Promise.all([
      get(siteUrl + "/"),
      get(siteUrl + "/notepad/user/auth"),
      getJson(backendUrl + "/health"),
    ]);
    if (!homepage.ok || signedOut.status !== 401 || backend.status !== "ready") {
      throw new Error("Production smoke failed: expected the homepage, a signed-out 401, and a ready API");
    }
    console.log("Production smoke passed for " + sha);
  } else {
    throw new Error("Expected gate, stamp, or smoke");
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  await main(process.argv[2], process.argv[3] ?? process.env.COMMIT_REF);
}

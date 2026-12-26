import { api } from "./api-client";
import { whenFree } from "./busy";

export const userLogin = async (username, password, accountId, turnstileToken) => {
  const res = await api.post("/user/login", { username, password, ...(accountId ? { accountId } : {}), ...(turnstileToken ? { turnstileToken } : {}) });
  if (res.status !== 200) {
    throw new Error("Could Not Log In");
  }
  const data = await res.data;
  return data;
};

export const userSignUp = async (name, username, password, turnstileToken) => {
  const res = await api.post("/user/register", { name, username, password, ...(turnstileToken ? { turnstileToken } : {}) });
  if (res.status !== 201) {
    throw new Error("Unable to Register User");
  }
  const data = await res.data;
  return data;
};

export const userLogout = async () => {
  const res = await api.post("/user/logout");
  if (res.status !== 200) {
    throw new Error("User Logout Failed");
  }
  const data = await res.data;
  return data;
};

export const userDeleteAccount = async password => {
  await whenFree(() => api.post("/user/delete-account", { password, confirmDelete: true }));
};

export const checkAuth = async () => {
  const res = await api.get("/user/auth");
  if (res.status !== 200) {
    throw new Error("User Is not Authenticated");
  }
  const data = await res.data;
  return data;
};

export const createNote = async (title, content, createKey, formatting) => {
  const res = await api.post("/notes/newNote", { title, content, createKey, formatting, reply: "note" });
  if (res.status !== 201) {
    throw new Error("Note Creation Failed");
  }
  const data = await res.data;
  return data;
};

export const getAllUserNotes = async (signal) => {
  const res = await api.get("/notes/all-notes", { signal });
  if (res.status !== 200) {
    throw new Error("No Notes Available");
  }
  const data = await res.data;
  return data;
};

export const deleteUserNote = async (noteID, expectedRevision) => {
  const res = await api.delete(`/notes/deleteNote/${noteID}`, { data: { expectedRevision, reply: "note" } });
  if (res.status !== 200) {
    throw new Error("Unable to Delete Note");
  }
  const data = await res.data;
  return data;
};

export const updateUserNote = async (content, noteID, expectedRevision, formatting) => {
  const res = await api.patch("/notes/updateNote", { content, noteID, expectedRevision, formatting, reply: "note" });
  if (res.status !== 200) {
    throw new Error("Unable to Update Note");
  }
  const data = await res.data;
  return data;
};

export const getLooseEndsDone = async signal => (await api.get("/loose-ends/done", { signal })).data;
export const setLooseEndDone = async (noteId, key, done) => (await api.patch("/loose-ends/done", { noteId, key, done })).data;

export const getResearchCapability = async signal =>
  (await api.get("/research/capabilities", { signal })).data;

export const previewResearch = async (selection, signal) =>
  (await api.post("/research/preview", selection, { signal })).data;

export const confirmResearch = async (previewId, signal) =>
  (await api.post("/research/confirm", { previewId, explicitConsent: true }, { signal })).data;

export const createRecoveryCode = async password => (await whenFree(() => api.post("/user/recovery-code", { password }))).data;
export const resetAccountPassword = async (code, newPassword) => (await whenFree(() => api.post("/user/password-reset", { code, newPassword }))).data;

const recoveryEmailBase = "/user/email-recovery";
export const getEmailRecoveryCapability = async signal => (await api.get(recoveryEmailBase + "/capability", { signal })).data;
export const getEmailRecoverySettings = async signal => (await api.get(recoveryEmailBase + "/settings", { signal })).data;
export const enrollRecoveryEmail = async (email, password) => (await whenFree(() => api.post(recoveryEmailBase + "/enroll", { email, password }))).data;
export const requestEmailReset = async (username, email, accountId) => (await api.post(recoveryEmailBase + "/request-reset", { username, email, accountId })).data;
export const verifyRecoveryEmail = async token => (await api.post(recoveryEmailBase + "/verify", { token })).data;
export const confirmEmailReset = async (token, newPassword) => (await whenFree(() => api.post(recoveryEmailBase + "/confirm-reset", { token, newPassword }))).data;

// Margin replies can follow a server wake-up, so these wait longer than other calls.
const MARGIN_TIMEOUT = 55000;
export const getMarginSettings = async signal => (await api.get("/ai/settings", { signal, timeout: MARGIN_TIMEOUT })).data;
export const setMarginFeature = async (feature, on, version) => (await api.patch("/ai/settings", { feature, on, version }, { timeout: MARGIN_TIMEOUT })).data;
export const askMargin = async (body, signal) => (await api.post("/ai/ask", body, { signal, timeout: MARGIN_TIMEOUT })).data;
export const getMarginVoice = async signal => (await api.get("/ai/voice", { signal, timeout: MARGIN_TIMEOUT })).data;
export const setMarginVoice = async (on, version) => (await api.patch("/ai/voice", { on, version }, { timeout: MARGIN_TIMEOUT })).data;
/** Resolves as soon as the reply begins, so its sound can be played while it arrives. */
export async function speakMargin(body, signal) {
  const response = await fetch(api.defaults.baseURL + "/ai/voice/speak", {
    method: "POST", credentials: "include", signal, body: JSON.stringify(body),
    headers: { "Content-Type": "application/json", "X-Notes-Request": "1" },
  });
  if (response.ok) return response;
  const data = await response.json().catch(() => null);
  throw Object.assign(new Error("Unable to Speak"), { response: { status: response.status, data } });
}
export const tidyWords = async (text, signal) => (await api.post("/ai/tidy", { text }, { signal, timeout: MARGIN_TIMEOUT })).data;
export const transcribeAudio = async (piece, signal) =>
  (await api.post("/ai/dictate", piece, { signal, timeout: MARGIN_TIMEOUT, headers: { "Content-Type": "audio/wav" } })).data;
export const readNotePhoto = async (photo, signal) =>
  (await api.post("/ai/photo", photo, { signal, timeout: MARGIN_TIMEOUT, headers: { "Content-Type": "image/jpeg" } })).data;

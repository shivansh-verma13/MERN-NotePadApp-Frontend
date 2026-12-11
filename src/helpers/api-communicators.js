import { api } from "./api-client";

export const userLogin = async (username, password) => {
  const res = await api.post("/user/login", { username, password });
  if (res.status !== 200) {
    throw new Error("Could Not Log In");
  }
  const data = await res.data;
  return data;
};

export const userSignUp = async (name, username, password) => {
  const res = await api.post("/user/register", { name, username, password });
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

export const checkAuth = async () => {
  const res = await api.get("/user/auth");
  if (res.status !== 200) {
    throw new Error("User Is not Authenticated");
  }
  const data = await res.data;
  return data;
};

export const createNote = async (title, content, createKey) => {
  const res = await api.post("/notes/newNote", { title, content, ...(createKey ? { createKey } : {}) });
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
  const res = await api.delete(`/notes/deleteNote/${noteID}`, { data: { expectedRevision } });
  if (res.status !== 200) {
    throw new Error("Unable to Delete Note");
  }
  const data = await res.data;
  return data;
};

export const updateUserNote = async (content, noteID, expectedRevision) => {
  const res = await api.patch("/notes/updateNote", { content, noteID, expectedRevision });
  if (res.status !== 200) {
    throw new Error("Unable to Update Note");
  }
  const data = await res.data;
  return data;
};

export const getResearchCapability = async signal =>
  (await api.get("/research/capabilities", { signal })).data;

export const previewResearch = async ({ question, selections }, signal) =>
  (await api.post("/research/preview", { question, selections }, { signal })).data;

export const confirmResearch = async (previewId, signal) =>
  (await api.post("/research/confirm", { previewId, explicitConsent: true }, { signal })).data;

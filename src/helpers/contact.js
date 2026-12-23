import { api } from "./api-client";

export const sendMessage = async (message, reply) => { await api.post("/contact", { message, reply }); };
export const getMessages = async signal => (await api.get("/contact/messages", { signal })).data;
export const deleteMessage = async id => { await api.delete("/contact/messages/" + id); };

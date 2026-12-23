const messages = {
  "invalid-input": "Margin couldn’t use that. Check it and try again.",
  "old-version": "The terms changed. Read them again to carry on.",
  "consent-needed": "Turn this on to carry on.",
  "too-large": "That is too large to send.",
  "wrong-type": "That picture couldn’t be sent. Try another one.",
  "used-up": "Today’s free use has run out.",
  busy: "Margin is still working on your last request.",
  overloaded: "Margin is busy right now. Try again in a few seconds.",
  "too-many": "Too many requests. Wait a minute, then try again.",
  unusable: "Margin couldn’t read the reply. Please try again.",
  off: "Margin is switched off right now.",
  unavailable: "Margin is unavailable right now. Please try again.",
  timeout: "Margin took too long. Please try again.",
};

// Whose limit was reached. Without one of these, the general sentence above is used.
const usedUpBy = {
  you: "You’ve used today’s free allowance.",
  share: "You’ve used a lot today, and what is left is kept for other people.",
  "new-accounts": "Newer accounts have used up what they share today.",
  everyone: "Today’s free use has run out for everyone.",
};

/** Turns a failed Margin request into a fixed kind and our own wording. */
export function marginFailure(error) {
  const code = error?.response?.status;
  const status = error?.response?.data?.status;
  let kind = Object.hasOwn(messages, status) || status === "not-available" ? status : "unavailable";
  if (code === 401) kind = "signed-out";
  else if (code === 404) kind = "not-available";
  else if (error?.code === "ECONNABORTED") kind = "timeout";
  const scope = error?.response?.data?.scope;
  const reason = kind === "used-up" && Object.hasOwn(usedUpBy, scope) ? usedUpBy[scope] : undefined;
  return { kind, message: reason ?? messages[kind] ?? messages.unavailable, resetsAt: error?.response?.data?.resetsAt, reason };
}

export function resetTime(resetsAt) {
  const date = new Date(resetsAt ?? "");
  return Number.isNaN(date.getTime()) ? "tomorrow" : "at " + date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" });
}

/** Where a quoted line is now: its saved place, or wherever it moved to. */
export function findQuote(content, { start, end, quote }) {
  if (content.slice(start, end) === quote) return { start, end };
  const at = quote ? content.indexOf(quote) : -1;
  return at < 0 ? null : { start: at, end: at + quote.length };
}

export function titleFromWords(text) {
  return text.trim().split(/\s+/).slice(0, 6).join(" ").slice(0, 120);
}

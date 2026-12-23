/** The server had no room to check a password in time. It changed nothing and counted nothing. */
export const isBusy = error => error?.response?.status === 429 && error.response.data?.status === "busy";

export const BUSY_MESSAGE = "Notes is busy right now. Nothing was changed. Try again in a few seconds.";

/** Up to the time the server names, but not all at the same moment. */
export function busyDelay(error) {
  const seconds = Number(error?.response?.headers?.["retry-after"]);
  const most = Number.isFinite(seconds) && seconds > 0 ? Math.min(seconds, 10) : 10;
  return most * 1000 * (0.5 + Math.random() / 2);
}

export const pause = ms => new Promise(resolve => { setTimeout(resolve, ms); });

/** Tries again a little later, twice, before saying that the server is busy. */
export async function whenFree(request) {
  for (let left = 2; ; left--) {
    try {
      return await request();
    } catch (error) {
      if (!isBusy(error) || !left) throw error;
      await pause(busyDelay(error));
    }
  }
}

import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { busyDelay, isBusy, whenFree } from "./busy";

const busy = { response: { status: 429, headers: { "retry-after": "10" }, data: { status: "busy" } } };
beforeEach(() => { vi.useFakeTimers(); });
afterEach(() => { vi.useRealTimers(); });

test("only the busy reply counts as busy, and the wait is between half and all of what was named", () => {
  expect(isBusy(busy)).toBe(true);
  expect(isBusy({ response: { status: 429, data: { message: "Too many account attempts." } } })).toBe(false);
  expect(isBusy(new Error("offline"))).toBe(false);
  for (let i = 0; i < 20; i++) {
    expect(busyDelay(busy)).toBeGreaterThanOrEqual(5000);
    expect(busyDelay({ response: { headers: { "retry-after": "900" } } })).toBeLessThanOrEqual(10000);
  }
});

test("a busy request is sent again twice at most, and any other failure is passed on at once", async () => {
  const works = vi.fn().mockRejectedValueOnce(busy).mockResolvedValue("done");
  const result = whenFree(works);
  await vi.advanceTimersByTimeAsync(10000);
  expect(await result).toBe("done");
  const full = vi.fn().mockRejectedValue(busy);
  const refused = expect(whenFree(full)).rejects.toBe(busy);
  await vi.advanceTimersByTimeAsync(20000);
  await refused;
  expect(full).toHaveBeenCalledTimes(3);
  const wrong = vi.fn().mockRejectedValue({ response: { status: 403 } });
  await expect(whenFree(wrong)).rejects.toMatchObject({ response: { status: 403 } });
  expect(wrong).toHaveBeenCalledTimes(1);
});

import { afterEach, expect, it, vi } from "vitest";
import { cachedRead } from "./cache.ts";

afterEach(() => vi.useRealTimers());
it("shares simultaneous reads and refreshes after the freshness window", async () => {
  vi.useFakeTimers();
  const load = vi.fn(async () => 7);
  const cache = cachedRead(load, 100);
  const first = cache.read();
  expect(cache.read()).toBe(first);
  await first;
  vi.advanceTimersByTime(99);
  expect(cache.read()).toBe(first);
  vi.advanceTimersByTime(1);
  expect(cache.read()).not.toBe(first);
  expect(load).toHaveBeenCalledTimes(2);
});
it("retries a failed read and protects a fresh entry from an older failure", async () => {
  let rejectOld!: (error: Error) => void;
  const old = new Promise<number>((_, reject) => {
    rejectOld = reject;
  });
  const load = vi
    .fn<() => Promise<number>>()
    .mockRejectedValueOnce(new Error("offline"))
    .mockReturnValueOnce(old)
    .mockResolvedValue(2);
  const cache = cachedRead(load, 1000);
  await expect(cache.read()).rejects.toThrow("offline");
  const pending = cache.read();
  cache.clear();
  const fresh = cache.read();
  rejectOld(new Error("stale"));
  await expect(pending).rejects.toThrow("stale");
  expect(cache.read()).toBe(fresh);
  expect(await fresh).toBe(2);
});

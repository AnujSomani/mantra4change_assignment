/** Share one in-flight read and keep only successful results for the freshness window. */
export function cachedRead<T>(load: () => Promise<T>, ttlMs: number) {
  let entry: { promise: Promise<T>; expires: number } | undefined;
  return {
    read() {
      if (entry && Date.now() < entry.expires) return entry.promise;
      const current = { promise: load(), expires: Infinity };
      entry = current;
      current.promise.then(
        () => {
          current.expires = Date.now() + ttlMs;
        },
        () => {
          if (entry === current) entry = undefined;
        },
      );
      return current.promise;
    },
    clear() {
      entry = undefined;
    },
  };
}

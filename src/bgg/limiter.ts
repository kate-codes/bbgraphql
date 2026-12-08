/** Caps concurrent upstream requests to BGG as a politeness measure. */
export function createLimiter(maxConcurrent: number) {
  let active = 0;
  const queue: Array<() => void> = [];

  const releaseNext = () => {
    if (active >= maxConcurrent || queue.length === 0) return;
    active++;
    const run = queue.shift()!;
    run();
  };

  return async function withLimit<T>(fn: () => Promise<T>): Promise<T> {
    await new Promise<void>((resolve) => {
      queue.push(resolve);
      releaseNext();
    });
    try {
      return await fn();
    } finally {
      active--;
      releaseNext();
    }
  };
}

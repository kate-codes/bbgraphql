/**
 * Shared politeness layer for every outgoing call to BGG (login, logout,
 * session probe, and the XML API). Two concerns, both aimed at not looking
 * like a script hammering the site:
 *
 * 1. Pacing - paced() serializes requests and spaces them out with a
 *    randomized human-browsing-ish interval, instead of firing bursts in
 *    parallel. createParallelPacer()/pacedParallel() are an optional
 *    alternative for when looking human doesn't matter and throughput does:
 *    real parallelism (up to a configurable concurrency) with a flat,
 *    non-randomized delay instead of the human-offset timing.
 * 2. Backoff - on transient failures (429/5xx/network errors), callers
 *    retry through backoffDelayMs() with jittered exponential delay rather
 *    than hammering again immediately. Shared by both pacing paths above.
 */

// Base delay window: every single paced() call draws its own fresh random
// value from this 1-3s range (see paced()'s `base` calculation) - this is
// the first of the two stacked random draws, re-rolled every call.
const BASE_MIN_MS = 1000;
const BASE_MAX_MS = 3000;

// Jitter spread window: the second stacked random draw. Rather than being
// re-rolled alongside the base delay on every call, the spread VALUE itself
// (how wide the +/- swing is) is only re-rolled on its own timer - see
// currentJitterSpread(). So the base delay moves on a fast, per-call clock,
// while the jitter magnitude applied on top of it moves on a slower,
// independent clock. The two draws are stacked (jitter is applied to the
// already-randomized base), not combined into a single roll.
const JITTER_MIN_SPREAD = 0.3;
const JITTER_MAX_SPREAD = 0.6;
// How often (ms) the jitter spread's own clock ticks and re-rolls - i.e. the
// "different offset" the jitter draw happens at, separate from the base
// delay's per-call timing.
const JITTER_REROLL_INTERVAL_MS = 15_000;

export const MAX_BACKOFF_ATTEMPTS = 5;
const BACKOFF_BASE_MS = 1000;
const BACKOFF_MAX_MS = 20_000;

const RETRYABLE_STATUSES = new Set([429, 500, 502, 503, 504]);

export function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function rollJitterSpread(): number {
  return JITTER_MIN_SPREAD + Math.random() * (JITTER_MAX_SPREAD - JITTER_MIN_SPREAD);
}

let jitterSpread = rollJitterSpread();
let jitterRolledAt = Date.now();

/** The current jitter magnitude, re-rolled only every JITTER_REROLL_INTERVAL_MS. */
function currentJitterSpread(): number {
  if (Date.now() - jitterRolledAt > JITTER_REROLL_INTERVAL_MS) {
    jitterSpread = rollJitterSpread();
    jitterRolledAt = Date.now();
  }
  return jitterSpread;
}

/** Applies the (separately-timed) current jitter spread around ms. */
function withJitter(ms: number): number {
  const spread = currentJitterSpread();
  return ms * (1 - spread + Math.random() * spread * 2);
}

let lastDispatchAt = 0;
let chain: Promise<unknown> = Promise.resolve();

/** Runs fn() serialized behind every other paced() call, after a randomized human-ish delay. */
export function paced<T>(fn: () => Promise<T>): Promise<T> {
  const result = chain.then(async () => {
    const base = BASE_MIN_MS + Math.random() * (BASE_MAX_MS - BASE_MIN_MS); // fresh draw every call
    const target = withJitter(base); // jitter drawn on its own slower cadence, stacked on top
    const remaining = target - (Date.now() - lastDispatchAt);
    if (remaining > 0) await sleep(remaining);
    lastDispatchAt = Date.now();
    return fn();
  });
  // Don't let one failure jam the queue for callers after it.
  chain = result.catch(() => undefined);
  return result;
}

export function isRetryableStatus(status: number): boolean {
  return RETRYABLE_STATUSES.has(status);
}

/** Jittered exponential backoff delay in ms for the given (zero-based) attempt. */
export function backoffDelayMs(attempt: number): number {
  return withJitter(Math.min(BACKOFF_MAX_MS, BACKOFF_BASE_MS * 2 ** attempt));
}

// Optional non-sequential path: flat (non-randomized) spacing between
// dispatch starts, used instead of the human-offset base+jitter above.
const PARALLEL_DISPATCH_DELAY_MS = 200;
// Default concurrency for createParallelPacer() when the caller doesn't
// specify one - how many calls may be in flight at once in this session.
const DEFAULT_MAX_CONCURRENT = 3;

/**
 * Optional alternative to paced(): calls may run in parallel (up to
 * maxConcurrent in flight at once, default 3) instead of strictly one at a
 * time, and dispatch starts are spaced by a flat PARALLEL_DISPATCH_DELAY_MS
 * (200ms) instead of paced()'s randomized human-offset timing. Exponential
 * backoff for retries is unchanged - callers use backoffDelayMs()/
 * isRetryableStatus() exactly as they would with paced().
 *
 * Returns a pacedParallel-style function bound to its own concurrency
 * counter and dispatch queue, so each createParallelPacer() call starts an
 * independent "session" with its own limit.
 */
export function createParallelPacer(maxConcurrent: number = DEFAULT_MAX_CONCURRENT) {
  let active = 0;
  const waiting: Array<() => void> = [];
  let dispatchChain: Promise<void> = Promise.resolve();

  function acquireSlot(): Promise<void> {
    if (active < maxConcurrent) {
      active++;
      return Promise.resolve();
    }
    return new Promise<void>((resolve) => {
      waiting.push(() => {
        active++;
        resolve();
      });
    });
  }

  function releaseSlot(): void {
    active--;
    const next = waiting.shift();
    if (next) next();
  }

  return function pacedParallel<T>(fn: () => Promise<T>): Promise<T> {
    // Dispatch *starts* are still spaced out (flat 200ms, not randomized),
    // independent of how many calls are already in flight; the actual
    // fn() calls then run concurrently, up to maxConcurrent at once.
    const myTurn = dispatchChain.then(() => sleep(PARALLEL_DISPATCH_DELAY_MS));
    dispatchChain = myTurn.catch(() => undefined);

    return myTurn.then(async () => {
      await acquireSlot();
      try {
        return await fn();
      } finally {
        releaseSlot();
      }
    });
  };
}

/** Ready-to-use parallel pacer at the default concurrency (3). */
export const pacedParallel = createParallelPacer();

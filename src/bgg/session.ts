import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import prompts from "prompts";
import { paced, sleep, isRetryableStatus, backoffDelayMs, MAX_BACKOFF_ATTEMPTS } from "./pacing.js";

const SESSION_FILE = path.join(process.cwd(), ".bgg-session.json");
const USER_AGENT = process.env.BGG_USER_AGENT ?? "bgg-graphql/0.1";

export interface BggSession {
  cookie: string;
  username: string;
  savedAt: number;
}

function loadCachedSession(): BggSession | null {
  if (!existsSync(SESSION_FILE)) return null;
  try {
    return JSON.parse(readFileSync(SESSION_FILE, "utf-8")) as BggSession;
  } catch {
    return null;
  }
}

function saveSession(session: BggSession): void {
  writeFileSync(SESSION_FILE, JSON.stringify(session, null, 2), "utf-8");
}

function clearSessionFile(): void {
  if (existsSync(SESSION_FILE)) unlinkSync(SESSION_FILE);
}

async function promptCredentials(): Promise<{ username: string; password: string }> {
  const response = await prompts([
    { type: "text", name: "username", message: "BGG username" },
    { type: "password", name: "password", message: "BGG password" },
  ]);

  if (!response.username || !response.password) {
    throw new Error("BGG username and password are required to continue.");
  }

  return { username: response.username, password: response.password };
}

/**
 * BGG's XML API now requires an authenticated session even for public data.
 * This logs in through BGG's web login endpoint and reuses the resulting
 * cookie. Best-effort: BGG's login flow is undocumented for this purpose and
 * may differ from what's implemented here - if login fails outright, that's
 * the first thing to re-check against the live site.
 */
async function login(username: string, password: string): Promise<BggSession> {
  let response: Response;
  let backoffAttempt = 0;

  while (true) {
    try {
      response = await paced(() =>
        fetch("https://boardgamegeek.com/login/api/v1", {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "User-Agent": USER_AGENT,
          },
          body: JSON.stringify({ credentials: { username, password } }),
        })
      );
    } catch (err) {
      if (backoffAttempt >= MAX_BACKOFF_ATTEMPTS) {
        throw new Error(`BGG login failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      await sleep(backoffDelayMs(backoffAttempt++));
      continue;
    }

    // Only back off on transient failures - a bad password retried later is
    // still a bad password, and hammering login with wrong creds is exactly
    // the kind of thing that gets an account rate-limited.
    if (isRetryableStatus(response.status) && backoffAttempt < MAX_BACKOFF_ATTEMPTS) {
      await sleep(backoffDelayMs(backoffAttempt++));
      continue;
    }

    break;
  }

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(
      `BGG login failed with status ${response.status}. Check your username/password; ` +
        `if they're correct, BGG's login flow may have changed since this was implemented. Body: ${body}`
    );
  }

  const setCookies = response.headers.getSetCookie();
  if (setCookies.length === 0) {
    throw new Error("BGG login succeeded but returned no session cookie - BGG's login flow may have changed.");
  }
  // BGG sends some cookie names twice: the real host-scoped value, plus a
  // Max-Age=0 deletion of an old wider domain-scoped cookie of the same name
  // (migration cleanup). Skip deletions, and keep the first real value seen.
  const cookieJar = new Map<string, string>();
  for (const setCookie of setCookies) {
    const [nameValue, ...attrs] = setCookie.split(";");
    const isDeleted = attrs.some((a) => a.trim().toLowerCase() === "max-age=0");
    if (isDeleted) continue;

    const eq = nameValue.indexOf("=");
    if (eq === -1) continue;
    const name = nameValue.slice(0, eq).trim();
    if (!cookieJar.has(name)) {
      cookieJar.set(name, nameValue.slice(eq + 1).trim());
    }
  }

  return {
    cookie: [...cookieJar.entries()].map(([name, value]) => `${name}=${value}`).join("; "),
    username,
    savedAt: Date.now(),
  };
}

let sessionPromise: Promise<BggSession> | null = null;
// True only when THIS process performed a fresh login. A cached session we
// merely reused (because it was still valid) was not "ours" to log out of -
// leaving it alone lets the next run reuse it too, instead of every test
// cycle costing BGG a login+logout round trip.
let sessionWasFreshlyCreated = false;

/** Cheap probe: does this cookie still authenticate against the XML API? */
async function isSessionStillValid(session: BggSession): Promise<boolean> {
  try {
    const response = await paced(() =>
      fetch("https://boardgamegeek.com/xmlapi2/thing?id=1", {
        headers: { "User-Agent": USER_AGENT, Cookie: session.cookie },
      })
    );
    return response.status !== 401;
  } catch {
    return false;
  }
}

async function resolveCredentials(): Promise<{ username: string; password: string }> {
  const envUsername = process.env.BGG_USERNAME;
  const envPassword = process.env.BGG_PASSWORD;
  if (envUsername && envPassword) {
    return { username: envUsername, password: envPassword };
  }

  console.log("\nBGG requires a logged-in session to use its API - please sign in.");
  return promptCredentials();
}

async function resolveSession(): Promise<BggSession> {
  const cached = loadCachedSession();
  if (cached && (await isSessionStillValid(cached))) {
    sessionWasFreshlyCreated = false;
    return cached;
  }
  if (cached) clearSessionFile(); // stale - don't leave a dead cookie on disk

  const { username, password } = await resolveCredentials();
  const session = await login(username, password);
  saveSession(session);
  sessionWasFreshlyCreated = true;
  console.log(`Logged in to BGG as ${session.username}.\n`);
  return session;
}

/**
 * Returns a working session. Reuses a still-valid cached one without any
 * network auth call; only logs in (and only then prompts/reads env) when
 * there's no cached session or it no longer authenticates.
 */
export function ensureSession(): Promise<BggSession> {
  if (!sessionPromise) {
    sessionPromise = resolveSession().catch((err) => {
      sessionPromise = null;
      throw err;
    });
  }
  return sessionPromise;
}

/** Forces the next ensureSession() call to re-authenticate from scratch. */
export function invalidateSession(): void {
  sessionPromise = null;
  sessionWasFreshlyCreated = false;
  clearSessionFile();
}

/**
 * Best-effort counterpart to login(): tells BGG to end the session, then
 * clears local state - but only if this process actually logged in. A
 * session we reused because it was still valid is left untouched so the
 * next run can reuse it too. Mirrors login()'s endpoint/method guess and is
 * equally unverified against the live site - the DELETE verb and URL are
 * the first thing to re-check if this doesn't actually end the session
 * server-side.
 */
export async function logout(): Promise<void> {
  if (!sessionWasFreshlyCreated) return;

  const session = sessionPromise ? await sessionPromise.catch(() => null) : null;

  sessionPromise = null;
  sessionWasFreshlyCreated = false;
  clearSessionFile();

  if (!session) return;

  try {
    await paced(() =>
      fetch("https://boardgamegeek.com/login/api/v1", {
        method: "DELETE",
        headers: {
          "User-Agent": USER_AGENT,
          Cookie: session.cookie,
        },
      })
    );
  } catch {
    // Local session is already cleared either way; remote logout is best-effort.
  }
}

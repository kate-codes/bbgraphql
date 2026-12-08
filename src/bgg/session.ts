import { existsSync, readFileSync, unlinkSync, writeFileSync } from "node:fs";
import path from "node:path";
import prompts from "prompts";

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
  const response = await fetch("https://boardgamegeek.com/login/api/v1", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": USER_AGENT,
    },
    body: JSON.stringify({ credentials: { username, password } }),
  });

  if (!response.ok) {
    throw new Error(
      `BGG login failed with status ${response.status}. Check your username/password; ` +
        "if they're correct, BGG's login flow may have changed since this was implemented."
    );
  }

  const setCookies = response.headers.getSetCookie();
  if (setCookies.length === 0) {
    throw new Error("BGG login succeeded but returned no session cookie - BGG's login flow may have changed.");
  }

  return {
    cookie: setCookies.map((c) => c.split(";")[0]).join("; "),
    username,
    savedAt: Date.now(),
  };
}

let sessionPromise: Promise<BggSession> | null = null;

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
  if (cached) return cached;

  const { username, password } = await resolveCredentials();
  const session = await login(username, password);
  saveSession(session);
  console.log(`Logged in to BGG as ${session.username}.\n`);
  return session;
}

/** Returns the cached session, logging in (and prompting) only if needed. */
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
  clearSessionFile();
}

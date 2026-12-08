import { XMLParser } from "fast-xml-parser";
import { GraphQLError } from "graphql";
import { bggCache } from "../cache.js";
import { createLimiter } from "./limiter.js";
import { ensureSession, invalidateSession } from "./session.js";

const BASE_URL = "https://boardgamegeek.com/xmlapi2";
const USER_AGENT = process.env.BGG_USER_AGENT ?? "bgg-graphql/0.1";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  parseAttributeValue: true,
  trimValues: true,
});

// Be a polite upstream client: cap concurrent requests to BGG.
const withLimit = createLimiter(4);

export class BggError extends GraphQLError {
  constructor(message: string) {
    super(message, { extensions: { code: "BGG_ERROR" } });
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

interface FetchOptions {
  ttlMs?: number;
  /** /collection can return 202 while BGG builds the export; poll when set. */
  pollFor202?: boolean;
}

type ParsedXml = Record<string, any>;

export async function bggRequest(
  path: string,
  params: Record<string, string | number | boolean | undefined>,
  options: FetchOptions = {}
): Promise<ParsedXml> {
  const query = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined) continue;
    query.set(key, String(value));
  }
  const url = `${BASE_URL}${path}?${query.toString()}`;

  const cached = bggCache.get<ParsedXml>(url);
  if (cached) return cached;

  const xml = await withLimit(() => fetchWithRetry(url, options.pollFor202 ?? false));
  const parsed: ParsedXml = parser.parse(xml);
  assertNoErrors(parsed);

  bggCache.set(url, parsed, options.ttlMs ?? 5 * 60 * 1000);
  return parsed;
}

async function fetchWithRetry(url: string, pollFor202: boolean): Promise<string> {
  const maxPolls = pollFor202 ? 6 : 1;
  let pollAttempt = 0;

  while (true) {
    const session = await ensureSession();
    const response = await fetch(url, {
      headers: { "User-Agent": USER_AGENT, Cookie: session.cookie },
    });

    if (response.status === 401) {
      // Don't auto-retry with a fresh login here: if the cookie itself
      // doesn't satisfy this endpoint, retrying would just hit BGG's login
      // again on every request. Invalidate so the *next* request gets a
      // fresh session, but surface this failure immediately.
      invalidateSession();
      const body = await response.text().catch(() => "");
      throw new BggError(`BGG request failed with status 401 (session rejected). Body: ${body}`);
    }

    if (response.status === 202) {
      pollAttempt++;
      if (pollAttempt < maxPolls) {
        await sleep(1500 * pollAttempt);
        continue;
      }
      throw new BggError("BGG collection export did not become ready in time; try again shortly");
    }

    if (!response.ok) {
      throw new BggError(`BGG request failed with status ${response.status}`);
    }

    return await response.text();
  }
}

function assertNoErrors(parsed: ParsedXml): void {
  const errors = parsed?.errors?.error;
  if (!errors) return;
  const list = toArray(errors);
  const message =
    list
      .map((e) => e?.message)
      .filter(Boolean)
      .join("; ") || "Unknown BGG error";
  throw new BggError(message);
}

/** Normalizes fast-xml-parser's single-vs-array ambiguity for repeatable elements. */
export function toArray<T>(value: T | T[] | undefined | null): T[] {
  if (value === undefined || value === null) return [];
  return Array.isArray(value) ? value : [value];
}

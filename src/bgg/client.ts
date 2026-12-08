import { XMLParser } from "fast-xml-parser";
import { GraphQLError } from "graphql";
import { bggCache } from "../cache.js";
import { paced, pacedParallel, sleep, isRetryableStatus, backoffDelayMs, MAX_BACKOFF_ATTEMPTS } from "./pacing.js";
import { ensureSession, invalidateSession } from "./session.js";

/** Which pacing path a call uses - see pacing.ts for what each one does. */
export type FetchMode = "sequential" | "parallel";

const BASE_URL = "https://boardgamegeek.com/xmlapi2";
const USER_AGENT = process.env.BGG_USER_AGENT ?? "bgg-graphql/0.1";

const parser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: "@_",
  parseAttributeValue: true,
  trimValues: true,
});

export class BggError extends GraphQLError {
  constructor(message: string) {
    super(message, { extensions: { code: "BGG_ERROR" } });
  }
}

interface FetchOptions {
  ttlMs?: number;
  /** /collection can return 202 while BGG builds the export; poll when set. */
  pollFor202?: boolean;
  /** Which pacing path to dispatch the actual fetch through. Default: "sequential". */
  mode?: FetchMode;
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

  const xml = await fetchWithRetry(url, options.pollFor202 ?? false, options.mode ?? "sequential");
  const parsed: ParsedXml = parser.parse(xml);
  assertNoErrors(parsed);

  bggCache.set(url, parsed, options.ttlMs ?? 5 * 60 * 1000);
  return parsed;
}

async function fetchWithRetry(url: string, pollFor202: boolean, mode: FetchMode): Promise<string> {
  const dispatch = mode === "parallel" ? pacedParallel : paced;
  const maxPolls = pollFor202 ? 6 : 1;
  let pollAttempt = 0;
  let backoffAttempt = 0;

  while (true) {
    const session = await ensureSession();

    let response: Response;
    try {
      response = await dispatch(() =>
        fetch(url, { headers: { "User-Agent": USER_AGENT, Cookie: session.cookie } })
      );
    } catch (err) {
      // Network-level failure (DNS, reset, timeout) - treat like a
      // retryable status and back off rather than failing immediately.
      if (backoffAttempt >= MAX_BACKOFF_ATTEMPTS) {
        throw new BggError(`BGG request failed: ${err instanceof Error ? err.message : String(err)}`);
      }
      await sleep(backoffDelayMs(backoffAttempt++));
      continue;
    }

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

    if (isRetryableStatus(response.status)) {
      if (backoffAttempt >= MAX_BACKOFF_ATTEMPTS) {
        throw new BggError(`BGG request failed with status ${response.status} after ${backoffAttempt} retries`);
      }
      await sleep(backoffDelayMs(backoffAttempt++));
      continue;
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

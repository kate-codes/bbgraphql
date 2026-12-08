import type { IncomingMessage } from "node:http";
import type { FetchMode } from "./bgg/client.js";

export interface GraphQLContext {
  fetchMode: FetchMode;
}

const FETCH_MODE_HEADER = "x-bgg-fetch-mode";

/**
 * Lets any caller pick which pacing path the whole request's resolvers use
 * for their BGG calls: the default human-offset sequential path, or the
 * flat-delay parallel path (?mode=parallel / X-BGG-Fetch-Mode: parallel).
 * A header (rather than a per-field GraphQL argument) keeps this choice
 * uniform across every query without touching the schema.
 */
export async function createContext({ req }: { req: IncomingMessage }): Promise<GraphQLContext> {
  const header = req.headers[FETCH_MODE_HEADER];
  const value = Array.isArray(header) ? header[0] : header;
  return { fetchMode: value === "parallel" ? "parallel" : "sequential" };
}

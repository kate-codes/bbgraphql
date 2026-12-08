import { bggRequest } from "../bgg/client.js";
import { mapSearchResults } from "../bgg/mappers/search.js";

const TYPE_PARAM: Record<string, string> = {
  BOARDGAME: "boardgame",
  BOARDGAME_EXPANSION: "boardgameexpansion",
  BOARDGAME_ACCESSORY: "boardgameaccessory",
};

export const searchResolvers = {
  Query: {
    search: async (_: unknown, args: { query: string; type?: string; exact?: boolean }) => {
      const raw = await bggRequest(
        "/search",
        {
          query: args.query,
          type: args.type ? TYPE_PARAM[args.type] : undefined,
          exact: args.exact ? 1 : undefined,
        },
        { ttlMs: 30 * 60 * 1000 }
      );
      return mapSearchResults(raw);
    },
  },
};

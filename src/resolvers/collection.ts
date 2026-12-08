import { bggRequest } from "../bgg/client.js";
import { mapCollection } from "../bgg/mappers/collection.js";
import type { GraphQLContext } from "../context.js";

const SUBTYPE_PARAM: Record<string, string> = {
  BOARDGAME: "boardgame",
  BOARDGAME_EXPANSION: "boardgameexpansion",
  BOARDGAME_ACCESSORY: "boardgameaccessory",
};

interface CollectionFilters {
  owned?: boolean;
  wishlist?: boolean;
  played?: boolean;
  rated?: boolean;
  subtype?: string;
}

function bit(v: boolean | undefined): number | undefined {
  return v === undefined ? undefined : v ? 1 : 0;
}

export const collectionResolvers = {
  Query: {
    collection: async (
      _: unknown,
      args: { username: string; filters?: CollectionFilters },
      context: GraphQLContext
    ) => {
      const filters = args.filters ?? {};
      const raw = await bggRequest(
        "/collection",
        {
          username: args.username,
          own: bit(filters.owned),
          wishlist: bit(filters.wishlist),
          played: bit(filters.played),
          rated: bit(filters.rated),
          subtype: filters.subtype ? SUBTYPE_PARAM[filters.subtype] : "boardgame",
          stats: 1,
        },
        { ttlMs: 5 * 60 * 1000, pollFor202: true, mode: context.fetchMode }
      );
      return mapCollection(raw);
    },
  },
};

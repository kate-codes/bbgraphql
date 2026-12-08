import { bggRequest } from "../bgg/client.js";
import { mapPlays } from "../bgg/mappers/plays.js";
import type { GraphQLContext } from "../context.js";

export const playsResolvers = {
  Query: {
    plays: async (_: unknown, args: { username: string; page?: number }, context: GraphQLContext) => {
      const raw = await bggRequest(
        "/plays",
        { username: args.username, page: args.page ?? 1 },
        { ttlMs: 5 * 60 * 1000, mode: context.fetchMode }
      );
      return mapPlays(raw);
    },
  },
};

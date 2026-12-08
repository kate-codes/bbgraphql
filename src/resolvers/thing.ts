import { bggRequest, toArray } from "../bgg/client.js";
import { mapThing } from "../bgg/mappers/thing.js";
import type { GraphQLContext } from "../context.js";

const ONE_HOUR_MS = 60 * 60 * 1000;

export const thingResolvers = {
  Query: {
    thing: async (_: unknown, args: { id: number }, context: GraphQLContext) => {
      const raw = await bggRequest(
        "/thing",
        { id: args.id, stats: 1 },
        { ttlMs: ONE_HOUR_MS, mode: context.fetchMode }
      );
      const items = toArray(raw?.items?.item);
      return items.length ? mapThing(items[0]) : null;
    },
    things: async (_: unknown, args: { ids: number[] }, context: GraphQLContext) => {
      if (args.ids.length === 0) return [];
      const raw = await bggRequest(
        "/thing",
        { id: args.ids.join(","), stats: 1 },
        { ttlMs: ONE_HOUR_MS, mode: context.fetchMode }
      );
      const items = toArray(raw?.items?.item);
      const byId = new Map(items.map((item) => [Number(item["@_id"]), mapThing(item)]));
      return args.ids.map((id) => byId.get(id) ?? null);
    },
  },
};

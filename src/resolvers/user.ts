import { bggRequest, BggError } from "../bgg/client.js";
import { mapUser } from "../bgg/mappers/user.js";

export const userResolvers = {
  Query: {
    user: async (_: unknown, args: { name: string }) => {
      const raw = await bggRequest("/user", { name: args.name }, { ttlMs: 30 * 60 * 1000 });
      const user = mapUser(raw);
      if (!user) throw new BggError(`No BGG user found named "${args.name}"`);
      return user;
    },
  },
};

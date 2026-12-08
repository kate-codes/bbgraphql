import { thingResolvers } from "./thing.js";
import { searchResolvers } from "./search.js";
import { userResolvers } from "./user.js";
import { collectionResolvers } from "./collection.js";
import { playsResolvers } from "./plays.js";

export const resolvers = {
  Query: {
    ...thingResolvers.Query,
    ...searchResolvers.Query,
    ...userResolvers.Query,
    ...collectionResolvers.Query,
    ...playsResolvers.Query,
  },
};

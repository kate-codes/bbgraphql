import "dotenv/config";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { ApolloServer } from "@apollo/server";
import { startStandaloneServer } from "@apollo/server/standalone";
import { resolvers } from "./resolvers/index.js";
import { getAuthHeader } from "./bgg/auth.js";
import { createContext, type GraphQLContext } from "./context.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const typeDefs = readFileSync(path.join(__dirname, "schema", "schema.graphql"), "utf-8");

getAuthHeader(); // fail fast with a clear message if BGG_API_TOKEN isn't set

const server = new ApolloServer<GraphQLContext>({ typeDefs, resolvers });

const port = Number(process.env.PORT ?? 4000);

const { url } = await startStandaloneServer(server, {
  listen: { port },
  context: createContext,
});

console.log(`BGG GraphQL API ready at ${url}`);

import "dotenv/config";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { ApolloServer } from "@apollo/server";
import { startStandaloneServer } from "@apollo/server/standalone";
import { resolvers } from "./resolvers/index.js";
import { ensureSession } from "./bgg/session.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const typeDefs = readFileSync(path.join(__dirname, "schema", "schema.graphql"), "utf-8");

const server = new ApolloServer({ typeDefs, resolvers });

const port = Number(process.env.PORT ?? 4000);

await ensureSession();

const { url } = await startStandaloneServer(server, {
  listen: { port },
});

console.log(`BGG GraphQL API ready at ${url}`);

import { toArray } from "../client.js";

type RawNode = Record<string, any>;

const TYPE_MAP: Record<string, string> = {
  boardgame: "BOARDGAME",
  boardgameexpansion: "BOARDGAME_EXPANSION",
  boardgameaccessory: "BOARDGAME_ACCESSORY",
};

export function toThingType(subtype: string | undefined): string {
  return TYPE_MAP[subtype ?? "boardgame"] ?? "BOARDGAME";
}

function attrValue(node: RawNode | undefined): number | undefined {
  const v = node?.["@_value"];
  return typeof v === "number" ? v : undefined;
}

export function mapThing(raw: RawNode) {
  const names = toArray(raw.name);
  const primary = names.find((n) => n["@_type"] === "primary") ?? names[0];
  const alternateNames = names
    .filter((n) => n !== primary)
    .map((n) => String(n["@_value"]));

  const links = toArray(raw.link);
  const byType = (type: string): string[] =>
    links.filter((l) => l["@_type"] === type).map((l) => String(l["@_value"]));
  const linkRefs = (type: string, inbound: boolean) =>
    links
      .filter((l) => l["@_type"] === type && (l["@_inbound"] === "true") === inbound)
      .map((l) => ({ id: Number(l["@_id"]), name: String(l["@_value"]) }));

  const ranks = toArray(raw.statistics?.ratings?.ranks?.rank);
  const boardgameRank = ranks.find((r) => r["@_type"] === "subtype");
  const rankValue = boardgameRank?.["@_value"];

  return {
    id: Number(raw["@_id"]),
    type: toThingType(raw["@_type"]),
    name: primary ? String(primary["@_value"]) : "Unknown",
    alternateNames,
    description: raw.description != null ? String(raw.description) : null,
    yearPublished: attrValue(raw.yearpublished) ?? null,
    minPlayers: attrValue(raw.minplayers) ?? null,
    maxPlayers: attrValue(raw.maxplayers) ?? null,
    playingTime: attrValue(raw.playingtime) ?? null,
    minPlayTime: attrValue(raw.minplaytime) ?? null,
    maxPlayTime: attrValue(raw.maxplaytime) ?? null,
    minAge: attrValue(raw.minage) ?? null,
    image: raw.image ?? null,
    thumbnail: raw.thumbnail ?? null,
    categories: byType("boardgamecategory"),
    mechanics: byType("boardgamemechanic"),
    designers: byType("boardgamedesigner"),
    artists: byType("boardgameartist"),
    publishers: byType("boardgamepublisher"),
    statistics: raw.statistics
      ? {
          usersRated: attrValue(raw.statistics.ratings?.usersrated) ?? null,
          average: attrValue(raw.statistics.ratings?.average) ?? null,
          bayesAverage: attrValue(raw.statistics.ratings?.bayesaverage) ?? null,
          stdDev: attrValue(raw.statistics.ratings?.stddev) ?? null,
          numOwned: attrValue(raw.statistics.ratings?.owned) ?? null,
          rank: typeof rankValue === "number" ? rankValue : null,
          weight: attrValue(raw.statistics.ratings?.averageweight) ?? null,
        }
      : null,
    expansions: linkRefs("boardgameexpansion", false),
    baseGames: linkRefs("boardgameexpansion", true),
  };
}

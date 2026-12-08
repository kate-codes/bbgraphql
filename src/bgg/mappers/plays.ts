import { toArray } from "../client.js";

export function mapPlays(raw: Record<string, any>) {
  const playsNode = raw?.plays ?? {};
  const rawPlays = toArray(playsNode.play);

  return {
    username: String(playsNode["@_username"] ?? ""),
    total: Number(playsNode["@_total"] ?? 0),
    page: Number(playsNode["@_page"] ?? 1),
    plays: rawPlays.map((play) => {
      const players = toArray(play.players?.player);
      return {
        id: Number(play["@_id"]),
        date: String(play["@_date"]),
        quantity: Number(play["@_quantity"] ?? 1),
        length: typeof play["@_length"] === "number" ? play["@_length"] : null,
        incomplete: play["@_incomplete"] === 1 || play["@_incomplete"] === "1",
        location: play["@_location"] ? String(play["@_location"]) : null,
        thing: {
          id: Number(play.item?.["@_objectid"]),
          name: String(play.item?.["@_name"] ?? "Unknown"),
        },
        players: players.map((p) => ({
          name: p["@_name"] ? String(p["@_name"]) : null,
          username: p["@_username"] ? String(p["@_username"]) : null,
          score: p["@_score"] !== undefined && p["@_score"] !== "" ? String(p["@_score"]) : null,
          isWinner: p["@_win"] === 1 || p["@_win"] === "1",
          startPosition: p["@_startposition"] ? String(p["@_startposition"]) : null,
        })),
      };
    }),
  };
}

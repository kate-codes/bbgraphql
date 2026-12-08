import { toArray } from "../client.js";

function textOf(node: any): string | undefined {
  if (node === undefined || node === null) return undefined;
  if (typeof node === "object") return node["#text"] !== undefined ? String(node["#text"]) : undefined;
  return String(node);
}

function bool(v: any): boolean {
  return v === 1 || v === "1" || v === true;
}

export function mapCollection(raw: Record<string, any>) {
  const items = toArray(raw?.items?.item);
  return items.map((item) => {
    const status = item.status ?? {};
    const rating = item.stats?.rating?.["@_value"];
    return {
      thingId: Number(item["@_objectid"]),
      name: textOf(item.name) ?? "Unknown",
      yearPublished: typeof item.yearpublished === "number" ? item.yearpublished : null,
      image: item.image ?? null,
      thumbnail: item.thumbnail ?? null,
      status: {
        own: bool(status["@_own"]),
        wishlist: bool(status["@_wishlist"]),
        wantToPlay: bool(status["@_wanttoplay"]),
        wantToBuy: bool(status["@_wanttobuy"]),
        prevOwned: bool(status["@_prevowned"]),
        forTrade: bool(status["@_fortrade"]),
        preOrdered: bool(status["@_preordered"]),
      },
      numPlays: typeof item.numplays === "number" ? item.numplays : null,
      rating: typeof rating === "number" ? rating : null,
      comment: item.comment != null ? String(item.comment) : null,
    };
  });
}

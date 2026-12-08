import { toArray } from "../client.js";
import { toThingType } from "./thing.js";

export function mapSearchResults(raw: Record<string, any>) {
  const items = toArray(raw?.items?.item);
  return items.map((item) => {
    const names = toArray(item.name);
    const primary = names.find((n) => n["@_type"] === "primary") ?? names[0];
    return {
      id: Number(item["@_id"]),
      type: toThingType(item["@_type"]),
      name: primary ? String(primary["@_value"]) : "Unknown",
      yearPublished: item.yearpublished?.["@_value"] ?? null,
    };
  });
}

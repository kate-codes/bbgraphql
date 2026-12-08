export function mapUser(raw: Record<string, any>) {
  const user = raw?.user;
  if (!user || user["@_id"] === "" || user["@_id"] == null) return null;

  const avatar = user.avatarlink?.["@_value"];

  return {
    id: Number(user["@_id"]),
    name: String(user["@_name"]),
    firstName: user.firstname?.["@_value"] || null,
    lastName: user.lastname?.["@_value"] || null,
    yearRegistered: user.yearregistered?.["@_value"] || null,
    avatarImage: avatar ? String(avatar) : null,
  };
}

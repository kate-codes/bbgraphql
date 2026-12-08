/**
 * BGG's XML API requires a registered application and Bearer token (see
 * README "Application setup") rather than a logged-in web session. A token
 * is a static credential - there's no login/logout/session lifecycle to
 * manage, just this one header on every request.
 */
export function getAuthHeader(): string {
  const token = process.env.BGG_API_TOKEN;
  if (!token) {
    throw new Error(
      "BGG_API_TOKEN is not set. Register an application at " +
        "https://boardgamegeek.com/applications, generate a token for it once " +
        "approved, and set BGG_API_TOKEN in .env (see README's Application setup)."
    );
  }
  return `Bearer ${token}`;
}

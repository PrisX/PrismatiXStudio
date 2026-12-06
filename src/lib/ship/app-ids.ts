// The store identity a new project is offered for Android (applicationId) and
// macOS (CFBundleIdentifier): com.example.<the project's game id>, written
// as each platform allows it. It is only the placeholder; the author types
// their own (com.example.* is refused by app stores), and once published it
// can never change. Never another game's id (a sample's).

/** The project's game id as identifier segments: Android allows letters, digits and `_`, each segment starting with a letter. */
export function androidApplicationId(gameId: string | undefined): string {
  const segments = (gameId ?? "").toLowerCase().split(".").map((segment) => segment.replace(/[^a-z0-9_]+/gu, "_").replace(/^_+|_+$/gu, ""))
    .filter((segment) => segment !== "").map((segment) => (/^[a-z]/u.test(segment) ? segment : `app_${segment}`));
  return `com.example.${segments.length > 0 ? segments.join(".") : "game"}`;
}

/** Apple allows letters, digits, `-` and `.`. */
export function macBundleIdentifier(gameId: string | undefined): string {
  const rest = (gameId ?? "").replace(/[^A-Za-z0-9.-]+/gu, "-").replace(/^[.-]+|[.-]+$/gu, "").replace(/\.{2,}/gu, ".");
  return `com.example.${rest || "game"}`;
}

// The ports the bridge serves exported Web games on (ship.serveWeb). A page
// from one of them is the game, which is the project's code: the bridge
// never answers it as the Studio (http-guard.ts).

export const servedPorts = new Set<number>();

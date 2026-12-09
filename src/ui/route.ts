/** Hash routes: `#/table`, `#/world`, `#/log`, `#/perf`, `#/assistant`, `#/settings/<step-id>`. Old `#/setup` links still open settings. Hash routing works on any static host and file://. */
export type Page = "table" | "world" | "log" | "perf" | "assistant";
export type Route = { page: Page } | { page: "settings"; step: string | null };

export const PAGES: Page[] = ["table", "world", "log", "perf", "assistant"];
export const PAGE_TITLES: Record<Page | "settings", string> = { table: "Game", world: "World", log: "Log", perf: "Performance", assistant: "Assistant", settings: "Settings" };

export function parseRoute(hash: string, stepIds: readonly string[] = []): Route {
  const [page, step] = hash.replace(/^#\/?/, "").split("/").map((s) => decodeURIComponent(s.trim().toLowerCase()));
  if (page === "settings" || page === "setup") return { page: "settings", step: step && stepIds.includes(step) ? step : stepIds.length ? stepIds[0] : null };
  return { page: (PAGES as string[]).includes(page) ? (page as Page) : "table" };
}

export function formatRoute(r: Route): string {
  return r.page === "settings" ? (r.step ? `#/settings/${encodeURIComponent(r.step)}` : "#/settings") : `#/${r.page}`;
}

export const sameRoute = (a: Route, b: Route) => formatRoute(a) === formatRoute(b);

/** The app's display name (header, splash, brand page). */
export const APP_NAME = "Chess XP";

/** Document title: "Chess XP · Page", or just "Chess XP" for the start page. */
export function docTitle(page?: string): string {
  return page ? `${APP_NAME} · ${page}` : APP_NAME;
}

export function routeTitle(r: Route): string {
  return r.page === "table" ? docTitle() : docTitle(r.page === "settings" ? PAGE_TITLES.settings : PAGE_TITLES[r.page]);
}

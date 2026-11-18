/**
 * Hash routes: `#/table`, `#/world`, `#/log`, `#/perf`, `#/setup/<step-id>`, plus an optional `?dialog=<name>` for an open popup
 * (`#/table?dialog=backups`). Hash routing works on any static host and file://.
 */
export type Page = "table" | "world" | "log" | "perf";
export type Route = { page: Page } | { page: "setup"; step: string | null };
/** A popup that can be open, and be restored from the URL. */
export type Dialog = "backups" | "workflow" | "ai";

export const PAGES: Page[] = ["table", "world", "log", "perf"];
export const DIALOGS: Dialog[] = ["backups", "workflow", "ai"];
export const PAGE_TITLES: Record<Page | "setup", string> = { table: "Table", world: "3D / Mapping", log: "Log", perf: "Performance", setup: "Setup" };

/** The popup named by `?dialog=` in the hash, or null. */
export function parseDialog(hash: string): Dialog | null {
  const name = new URLSearchParams(hash.split("?")[1] ?? "").get("dialog") ?? "";
  return (DIALOGS as string[]).includes(name) ? (name as Dialog) : null;
}

export function parseRoute(hash: string, stepIds: readonly string[] = []): Route {
  const [page, step] = hash.split("?")[0].replace(/^#\/?/, "").split("/").map((s) => decodeURIComponent(s.trim().toLowerCase()));
  if (page === "setup") return { page: "setup", step: step && stepIds.includes(step) ? step : stepIds.length ? stepIds[0] : null };
  return { page: (PAGES as string[]).includes(page) ? (page as Page) : "table" };
}

export function formatRoute(r: Route): string {
  return r.page === "setup" ? (r.step ? `#/setup/${encodeURIComponent(r.step)}` : "#/setup") : `#/${r.page}`;
}

export const sameRoute = (a: Route, b: Route) => formatRoute(a) === formatRoute(b);

export function routeTitle(r: Route, stepTitle?: string): string {
  const base = "Chess Experience";
  return r.page === "setup" ? `${stepTitle ? `${stepTitle} · ` : ""}Setup · ${base}` : `${PAGE_TITLES[r.page]} · ${base}`;
}

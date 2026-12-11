// Shared script for the /status and /changelog pages (see status/index.html, changelog/index.html).
import "@fontsource/chakra-petch/400.css";
import "@fontsource/chakra-petch/600.css";
import changelogMd from "../CHANGELOG.md?raw";
import { BUILD, REPO_URL, parseChangelog, short, versionLine } from "./setup/buildInfo";
import { ago } from "./setup/backups";

const css = `
:root{--bg:#02060d;--ink:#f2f8ff;--dim:#9fb6cf;--line:#2a4a6e;--panel:#0a1827;--ok:#4cd68a;--bad:#ff6b6b;--warn:#f2b84b}
@media (prefers-color-scheme:light){:root{--bg:#eef3f9;--ink:#0a1827;--dim:#44586e;--line:#b4c4d6;--panel:#fff;--ok:#16813f;--bad:#c62828;--warn:#9a6700}}
*{box-sizing:border-box}body{margin:0;background:var(--bg);color:var(--ink);font:400 15px/1.5 "Chakra Petch",system-ui,sans-serif}
main{max-width:760px;margin:0 auto;padding:32px 16px 64px}h1{margin:0 0 20px;font-size:28px}h2{margin:28px 0 8px;font-size:16px;color:var(--dim);font-weight:600}
a{color:inherit}.row{display:flex;justify-content:space-between;gap:16px;padding:10px 14px;border:1px solid var(--line);border-bottom-width:0;background:var(--panel)}
.row:first-of-type{border-radius:10px 10px 0 0}.row:last-child{border-bottom-width:1px;border-radius:0 0 10px 10px}.row:only-child{border-radius:10px}
.row span:last-child{text-align:right;overflow-wrap:anywhere}.ok{color:var(--ok)}.bad{color:var(--bad)}.warn{color:var(--warn)}
nav{display:flex;gap:16px;margin-bottom:24px}ul{margin:0;padding:0;list-style:none}li{padding:10px 14px;border:1px solid var(--line);border-bottom-width:0;background:var(--panel)}
li:last-child{border-bottom-width:1px;border-radius:0 0 10px 10px}li:first-child{border-radius:10px 10px 0 0}li:only-child{border-radius:10px}li small{display:block;color:var(--dim)}
.lang{margin-left:auto;background:none;border:1px solid var(--line);color:inherit;border-radius:8px;padding:2px 10px;font:inherit;cursor:pointer}`;

const el = <K extends keyof HTMLElementTagNameMap>(tag: K, cls = "", text = "") => { const e = document.createElement(tag); if (cls) e.className = cls; if (text) e.textContent = text; return e; };
const root = document.getElementById("info")!;
const style = el("style"); style.textContent = css; document.head.append(style);
const base = new URL("../", location.href).href; // the app root, whatever the base path
const page = document.body.dataset.page;
const fr = () => (localStorage.getItem("chess-xp.lang") ?? navigator.language).toLowerCase().startsWith("fr");
const T = (en: string, f: string) => (fr() ? f : en);

function nav(): HTMLElement {
  const n = el("nav");
  const app = el("a", "", T("App", "Application")); app.href = base;
  const st = el("a", "", T("Status", "État")); st.href = `${base}status/`;
  const cl = el("a", "", T("Changelog", "Journal des changements")); cl.href = `${base}changelog/`;
  const lang = el("button", "lang", fr() ? "EN" : "FR"); lang.onclick = () => { localStorage.setItem("chess-xp.lang", fr() ? "en" : "fr"); location.reload(); };
  n.append(app, st, cl, lang); return n;
}
function row(label: string, value: string | Node, tone = ""): HTMLElement {
  const r = el("div", "row"); const v = el("span", tone); v.append(value);
  r.append(el("span", "", label), v); return r;
}
const link = (text: string, href: string) => { const a = el("a", "", text); a.href = href; a.target = "_blank"; a.rel = "noopener"; return a; };

async function getJson(path: string): Promise<any | null> {
  try { const r = await fetch(path, { cache: "no-store" }); return r.ok ? await r.json() : null; } catch { return null; }
}

async function status() {
  root.append(nav(), el("h1", "", T("Status", "État")));
  const group = el("div"); root.append(group);
  group.append(
    row(T("Version", "Version"), versionLine(BUILD)),
    row(T("Built", "Compilé"), `${new Date(BUILD.time).toLocaleString()} (${ago(BUILD.time)})`),
    row(T("Commit", "Commit"), BUILD.commit ? link(short(BUILD.commit), `${REPO_URL}/commit/${BUILD.commit}`) : "-"),
  );
  if (BUILD.runUrl) group.append(row("CI", link(T("Build run", "Exécution de la compilation"), BUILD.runUrl)));
  const dep = el("div"); root.append(el("h2", "", T("Services", "Services")), dep);
  dep.append(row(T("Live version", "Version en ligne"), "…"));
  const [live, health] = await Promise.all([getJson(`${base}version.json`), getJson(`${base}api/health`)]);
  dep.replaceChildren(
    live ? row(T("Live version", "Version en ligne"), live.version === BUILD.version ? `v${live.version}` : `v${live.version} (${T("reload to update", "rechargez pour mettre à jour")})`, live.version === BUILD.version ? "ok" : "warn") : row(T("Live version", "Version en ligne"), T("unreachable", "injoignable"), "bad"),
    health ? row(T("API proxy", "Proxy d'API"), health.status === "ok" ? T("running", "en marche") : String(health.status), health.status === "ok" ? "ok" : "bad") : row(T("API proxy", "Proxy d'API"), T("unreachable (local dev has none)", "injoignable (absent en développement local)"), "warn"),
  );
  if (health?.dependencies) for (const [k, v] of Object.entries<boolean>(health.dependencies)) dep.append(row(k, v ? T("configured", "configuré") : T("not set", "non configuré"), v ? "ok" : "warn"));
}

function changelog() {
  root.append(nav(), el("h1", "", T("Changelog", "Journal des changements")));
  for (const sec of parseChangelog(changelogMd)) {
    root.append(el("h2", "", sec.date));
    const ul = el("ul");
    for (const e of sec.entries) { const li = el("li", "", fr() && e.fr ? e.fr : e.en); ul.append(li); }
    root.append(ul);
  }
}

if (page === "status") void status(); else changelog();
document.title = `${page === "status" ? T("Status", "État") : T("Changelog", "Journal des changements")} · Chess XP`;

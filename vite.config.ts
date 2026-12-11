import { execSync, spawn } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
import { fileURLToPath } from "node:url";
const pkgVersion: string = JSON.parse(readFileSync("package.json", "utf8")).version;
import { defineConfig, type Plugin } from "vitest/config";
import { remotePlugin } from "./src/remote/relay.ts";
import { collectPlugin } from "./src/vision/collectPlugin.ts";
// Full commit hash this build was made from ("" outside a git checkout). Shown on the setup page.
const commit = (() => { try { return execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return ""; } })();

// Build stamp, generated here and never hand-edited. Version is MAJOR.MINOR (package.json) plus a build number that grows on every build:
// the CI run number in GitHub Actions, the commit count locally. Settings > About, /status and version.json all read this one value.
const buildNumber = process.env.GITHUB_RUN_NUMBER || (() => { try { return execSync("git rev-list --count HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return "0"; } })();
const version = `${pkgVersion.split(".").slice(0, 2).join(".")}.${buildNumber}`;
const buildTime = new Date().toISOString();
const runUrl = process.env.GITHUB_RUN_ID ? `${process.env.GITHUB_SERVER_URL ?? "https://github.com"}/${process.env.GITHUB_REPOSITORY}/actions/runs/${process.env.GITHUB_RUN_ID}` : "";

/** Writes `version.json` next to the bundle (read by /status, the "new version" check and dashboards) and serves it in dev. */
function versionFilePlugin(): Plugin {
  const body = JSON.stringify({ name: "chess-experience", version, buildTime, commit, runNumber: process.env.GITHUB_RUN_NUMBER ?? "", runUrl }, null, 2);
  return {
    name: "version-file",
    generateBundle() { this.emitFile({ type: "asset", fileName: "version.json", source: body }); },
    configureServer(server) { server.middlewares.use("/version.json", (_req, res) => { res.setHeader("Content-Type", "application/json"); res.setHeader("Cache-Control", "no-store"); res.end(body); }); },
  };
}

/** Rebuilds `dist/chess` automatically on source edits and prompts `vite preview` tabs to reload without HMR. */
function previewReloadPlugin(): Plugin {
  return {
    name: "preview-reload-on-build",
    configurePreviewServer(server) {
      const clients = new Set<ServerResponse>();
      let lastMtime = existsSync("dist/chess/index.html") ? statSync("dist/chess/index.html").mtimeMs : 0;
      const timer = setInterval(() => {
        if (!existsSync("dist/chess/index.html")) return;
        const mtime = statSync("dist/chess/index.html").mtimeMs;
        if (mtime !== lastMtime) {
          lastMtime = mtime;
          for (const res of clients) res.write("data: reload\n\n");
        }
      }, 500);
      timer.unref();

      let closed = false;
      let watchChild: ReturnType<typeof spawn> | undefined;
      const startWatchBuild = () => {
        if (closed) return;
        watchChild = spawn("npx", ["vite", "build", "--watch", "--emptyOutDir=false", "--clearScreen=false"], { shell: true, stdio: ["ignore", "ignore", "pipe"] });
        watchChild.stderr?.on("data", (chunk: Buffer) => {
          const msg = chunk.toString().trim();
          if (msg) console.error(`[preview:build] ${msg}`);
        });
        watchChild.on("close", (code) => {
          if (closed) return;
          if (code !== 0) console.error(`[preview] watch-build exited with code ${code}; restarting...`);
          setTimeout(startWatchBuild, 1500).unref();
        });
      };
      startWatchBuild();
      server.httpServer?.on("close", () => {
        closed = true;
        clearInterval(timer);
        watchChild?.kill();
      });

      server.middlewares.use("/__preview_reload", (_req: IncomingMessage, res: ServerResponse) => {
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
        res.write(":\n\n");
        clients.add(res);
        res.on("close", () => clients.delete(res));
      });
      server.middlewares.use((req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (req.method !== "GET" || !req.headers.accept?.includes("text/html")) return next();
        // Prevent compression middleware from gzipping HTML before we inject the reload banner script.
        delete req.headers["accept-encoding"];
        const origEnd = res.end.bind(res);
        res.end = ((chunk?: any, encoding?: any, cb?: any) => {
          const ct = String(res.getHeader("content-type") ?? "");
          if (ct.includes("text/html") && !res.headersSent && !res.getHeader("content-encoding")) {
            res.removeHeader("content-length");
            const snippet = `<script>(()=>{let b;new EventSource("/__preview_reload").onmessage=()=>{if(b)return;b=document.createElement("div");b.style.cssText="position:fixed;right:16px;bottom:48px;z-index:99999;display:flex;align-items:center;gap:10px;padding:10px 14px;border-radius:8px;background:#0a1827;color:#f2f8ff;border:1px solid #4da3ff;box-shadow:0 8px 28px #000b;font:600 13px/1.3 system-ui,sans-serif";const t=document.createElement("span");t.textContent="Do you want to reload, theres new changes";const r=document.createElement("button");r.textContent="Reload";r.style.cssText="background:#4da3ff;color:#02060d;border:0;border-radius:4px;padding:5px 10px;font:600 12px/1 system-ui,sans-serif;cursor:pointer";r.onclick=()=>{try{if(typeof BroadcastChannel!=="undefined"){const c=new BroadcastChannel("chess-experience");c.postMessage({type:"reload"});c.close();}}catch{}fetch(location.href,{cache:"reload"}).catch(()=>{}).finally(()=>location.reload());};const x=document.createElement("button");x.textContent="×";x.ariaLabel="Dismiss";x.style.cssText="background:transparent;color:#bdd1e8;border:0;font:700 16px/1 system-ui,sans-serif;cursor:pointer;padding:0 4px";x.onclick=()=>{b.remove();b=null;};b.append(t,r,x);document.body.append(b);};})();</script>`;
            if (typeof chunk === "string" || Buffer.isBuffer(chunk)) {
              const str = chunk.toString();
              return origEnd(str.includes("</body>") ? str.replace("</body>", `${snippet}</body>`) : str + snippet, "utf8", cb);
            }
            res.write(snippet);
          }
          return origEnd(chunk, encoding, cb);
        }) as typeof res.end;
        next();
      });
    },
  };
}

// Production lives at alderoberge.com/chess (see wrangler.jsonc); dev serves from /. Preview serves the built /chess/ bundle.
export default defineConfig(({ command, isPreview }) => ({
  base: command === "build" || isPreview ? "/chess/" : "/",
  // Listen on the network so a phone on the same Wi-Fi can open the remote page (the join code guards it; see src/remote/relay.ts).
  // Keep `dev` (HMR) on 5187 (unique among the local apps, override with CHESS_PORT) and `preview` (semi-stable built app) on 5555 so edits never hot-reload 5555.
  server: { host: true, port: Number(process.env.CHESS_PORT) || 5187, strictPort: true },
  preview: { host: true, port: 5555 },
  plugins: [remotePlugin(), collectPlugin(), previewReloadPlugin(), versionFilePlugin()],
  define: { __APP_VERSION__: JSON.stringify(version), __BUILD_TIME__: JSON.stringify(buildTime), __BUILD_RUN_URL__: JSON.stringify(runUrl), __BUILD_COMMIT__: JSON.stringify(commit) },
  build: { target: "es2022", chunkSizeWarningLimit: 900, outDir: "dist/chess", emptyOutDir: true, rollupOptions: { input: { main: fileURLToPath(new URL("./index.html", import.meta.url)), brand: fileURLToPath(new URL("./brand/index.html", import.meta.url)), status: fileURLToPath(new URL("./status/index.html", import.meta.url)), changelog: fileURLToPath(new URL("./changelog/index.html", import.meta.url)) } } },
  worker: { format: "es" },
  test: {
    // Coverage plus camera/image tests is memory-heavy; avoid flooding large-core hosts with workers.
    maxWorkers: 4,
    include: ["src/**/*.test.ts", "worker/**/*.test.ts"],
    environment: "jsdom",
    testTimeout: 240000,
    setupFiles: ["./src/test/setup.ts"],
    coverage: { provider: "v8", include: ["src/**/*.ts"], exclude: ["src/**/*.test.ts", "src/test/**", "src/vite-env.d.ts"], reporter: ["text-summary", "text"], thresholds: { lines: 85, functions: 75, branches: 69, statements: 79 } },
  },
}));

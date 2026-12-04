import { execSync } from "node:child_process";
import { existsSync, readFileSync, statSync } from "node:fs";
import type { IncomingMessage, ServerResponse } from "node:http";
const version: string = JSON.parse(readFileSync("package.json", "utf8")).version;
import { defineConfig, type Plugin } from "vitest/config";
import { remotePlugin } from "./src/remote/relay.ts";
import { collectPlugin } from "./src/vision/collectPlugin.ts";
// Full commit hash this build was made from ("" outside a git checkout). Shown on the setup page.
const commit = (() => { try { return execSync("git rev-parse HEAD", { stdio: ["ignore", "pipe", "ignore"] }).toString().trim(); } catch { return ""; } })();

/** Reloads `vite preview` tabs only when a fresh `npm run build` writes `dist/chess/index.html`. */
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
      server.middlewares.use("/__preview_reload", (_req: IncomingMessage, res: ServerResponse) => {
        res.writeHead(200, { "Content-Type": "text/event-stream", "Cache-Control": "no-cache", Connection: "keep-alive" });
        res.write(":\n\n");
        clients.add(res);
        res.on("close", () => clients.delete(res));
      });
      server.middlewares.use((req: IncomingMessage, res: ServerResponse, next: () => void) => {
        if (req.method !== "GET" || !req.headers.accept?.includes("text/html")) return next();
        const origEnd = res.end.bind(res);
        res.end = ((chunk?: any, encoding?: any, cb?: any) => {
          const ct = String(res.getHeader("content-type") ?? "");
          if (ct.includes("text/html")) {
            res.removeHeader("content-length");
            const snippet = `<script>new EventSource("/__preview_reload").onmessage=()=>location.reload()</script>`;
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

// Production lives at alderoberge.com/chess (see wrangler.jsonc); dev serves from /.
export default defineConfig(({ command }) => ({
  base: command === "build" ? "/chess/" : "/",
  // Listen on the network so a phone on the same Wi-Fi can open the remote page (the join code guards it; see src/remote/relay.ts).
  server: { host: true, port: 5555 },
  preview: { host: true, port: 5555 },
  plugins: [remotePlugin(), collectPlugin(), previewReloadPlugin()],
  define: { __APP_VERSION__: JSON.stringify(version), __BUILD_TIME__: JSON.stringify(new Date().toISOString()), __BUILD_COMMIT__: JSON.stringify(commit) },
  build: { target: "es2022", chunkSizeWarningLimit: 900, outDir: "dist/chess", emptyOutDir: true },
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

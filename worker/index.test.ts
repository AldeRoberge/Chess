// @vitest-environment node
import { afterEach, describe, expect, it, vi } from "vitest";
import worker, { type Env } from "./index";
import { signSession } from "./gate";

const kv = () => {
  const m = new Map<string, string>();
  return { m, get: async (k: string) => m.get(k) ?? null, put: async (k: string, v: string) => void m.set(k, v), delete: async (k: string) => void m.delete(k) };
};
const mk = (over: Partial<Env> = {}) => {
  const KEYS = kv();
  const env: Env = { KEYS, ASSETS: { fetch: async () => new Response("asset") }, ADMIN_PASSPHRASE: "pw", GOOGLE_CLIENT_ID: "cid", ALLOWED_EMAILS: "me@example.test", SESSION_SECRET: "x".repeat(32), ...over };
  return { env, KEYS };
};
const session = async (env: Env) => `ap_gate=${await signSession(env, { sub: "1", email: "me@example.test", name: "Me" })}`;
const call = async (env: Env, path: string, init: RequestInit = {}, origin: string | null = "https://alderoberge.com", signedIn = true) =>
  worker.fetch(new Request(`https://alderoberge.com/chess/api/${path}`, { ...init, headers: { ...(origin ? { Origin: origin } : {}), ...(signedIn ? { cookie: await session(env) } : {}), ...(init.headers as Record<string, string>) } }), env);

afterEach(() => vi.unstubAllGlobals());

describe("worker", () => {
  it("caches key reads and never writes request counters to KV", async () => {
    const { env, KEYS } = mk({ OPENAI_API_KEY: "secret" });
    const read = vi.spyOn(KEYS, "get"), write = vi.spyOn(KEYS, "put");
    vi.stubGlobal("fetch", async () => new Response("{}"));
    for (let i = 0; i < 5; i++) expect((await call(env, "openai/models")).status).toBe(200);
    expect(read).toHaveBeenCalledTimes(1); expect(write).not.toHaveBeenCalled();
  });

  it("keeps dashboard secrets usable when KV has exhausted its quota", async () => {
    const { env, KEYS } = mk({ OPENAI_API_KEY: "secret" });
    vi.spyOn(KEYS, "get").mockRejectedValue(new Error("KV quota exceeded"));
    vi.stubGlobal("fetch", async () => new Response("{}"));
    expect((await call(env, "openai/models")).status).toBe(200);
  });

  it("answers /health without a sign-in, with the built version and which keys are configured", async () => {
    const { env } = mk({ OPENAI_API_KEY: "secret", ASSETS: { fetch: async () => new Response(JSON.stringify({ version: "0.1.42" })) } });
    const res = await call(env, "health", {}, null, false);
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ status: "ok", service: "chess-experience", version: "0.1.42", dependencies: { openai: true, elevenlabs: false, bridge: false } });
  });

  it("serves assets outside /chess/api/", async () => {
    const { env } = mk();
    expect((await worker.fetch(new Request("https://alderoberge.com/chess/"), env)).status).toBe(401);
    const page = await worker.fetch(new Request("https://alderoberge.com/chess/", { headers: { accept: "text/html" } }), env);
    expect(page.status).toBe(401); expect(await page.text()).toContain("Sign in with Google");
    expect(await (await worker.fetch(new Request("https://alderoberge.com/chess/", { headers: { cookie: await session(env) } }), env)).text()).toBe("asset");
    expect((await call(env, "openai/models", {}, "https://alderoberge.com", false)).status).toBe(401); // a spoofed Origin alone is no longer enough
    expect((await worker.fetch(new Request("https://alderoberge.com/chess/", { headers: { cookie: await session(env) } }), { ...env, ALLOWED_EMAILS: "other@example.test" })).status).toBe(401);
  });

  it("status reports presence only, never the key", async () => {
    const { env, KEYS } = mk(); KEYS.m.set("key:openai", "sk-secret");
    const r = await call(env, "status");
    expect(await r.json()).toEqual({ openai: true, elevenlabs: false });
  });

  it("saving keys needs the passphrase", async () => {
    const { env, KEYS } = mk();
    const body = JSON.stringify({ openai: " sk-x ", elevenlabs: "el" });
    expect((await call(env, "keys", { method: "PUT", body, headers: { Authorization: "Bearer nope" } })).status).toBe(401);
    expect(KEYS.m.size).toBe(0);
    const ok = await call(env, "keys", { method: "PUT", body, headers: { Authorization: "Bearer pw" } });
    expect(await ok.json()).toEqual({ openai: true, elevenlabs: true });
    expect(KEYS.m.get("key:openai")).toBe("sk-x");
    await call(env, "keys", { method: "PUT", body: JSON.stringify({ openai: "" }), headers: { Authorization: "Bearer pw" } });
    expect(KEYS.m.has("key:openai")).toBe(false);
  });

  it("refuses saving when no passphrase is configured", async () => {
    const { env } = mk({ ADMIN_PASSPHRASE: undefined });
    expect((await call(env, "keys", { method: "PUT", body: "{}", headers: { Authorization: "Bearer " } })).status).toBe(401);
  });

  it("proxies with the stored key and clamps the output size", async () => {
    const { env, KEYS } = mk(); KEYS.m.set("key:openai", "sk-secret");
    const up = vi.fn(async (_u: string, _i: RequestInit) => new Response('{"ok":1}', { status: 200 }));
    vi.stubGlobal("fetch", up);
    const r = await call(env, "openai/chat/completions", { method: "POST", body: JSON.stringify({ model: "m", max_tokens: 999999 }), headers: { Authorization: "Bearer client-sent" } });
    expect(r.status).toBe(200);
    const [url, init] = up.mock.calls[0];
    expect(url).toBe("https://api.openai.com/v1/chat/completions");
    expect((init.headers as Record<string, string>).Authorization).toBe("Bearer sk-secret");
    expect(JSON.parse(String(init.body)).max_tokens).toBe(4000);
    expect(r.headers.get("access-control-allow-origin")).toBe("https://alderoberge.com");
  });

  it("injects the ElevenLabs header and limits the text length", async () => {
    const { env, KEYS } = mk(); KEYS.m.set("key:elevenlabs", "el-secret");
    const up = vi.fn(async () => new Response("audio"));
    vi.stubGlobal("fetch", up);
    expect((await call(env, "elevenlabs/text-to-speech/abc", { method: "POST", body: JSON.stringify({ text: "x".repeat(2000) }) })).status).toBe(400);
    expect(up).not.toHaveBeenCalled();
    await call(env, "elevenlabs/text-to-speech/abc", { method: "POST", body: JSON.stringify({ text: "hello" }) });
    expect(((up.mock.calls[0] as unknown[])[1] as RequestInit & { headers: Record<string, string> }).headers["xi-api-key"]).toBe("el-secret");
  });

  it("blocks foreign origins, missing origin, unlisted paths and a missing key", async () => {
    const { env, KEYS } = mk();
    expect((await call(env, "openai/models", {}, "https://evil.example")).status).toBe(403);
    expect((await call(env, "openai/models", {}, null)).status).toBe(403);
    expect((await call(env, "openai/files")).status).toBe(404);
    expect((await call(env, "openai/models")).status).toBe(503);
    KEYS.m.set("key:openai", "k");
  });

  it("rate limits per IP and per day", async () => {
    const { env, KEYS } = mk({ RATE_PER_MIN: "2", DAILY_LIMIT: "3" }); KEYS.m.set("key:openai", "k");
    vi.stubGlobal("fetch", async () => new Response("{}"));
    const hit = () => call(env, "openai/models", { headers: { "CF-Connecting-IP": "1.1.1.1" } }).then((r) => r.status);
    expect([await hit(), await hit(), await hit()]).toEqual([200, 200, 429]);
    const other = await call(env, "openai/models", { headers: { "CF-Connecting-IP": "2.2.2.2" } });
    expect(other.status).toBe(200); // different IP, but now the daily total (3) is spent
    expect((await call(env, "openai/models", { headers: { "CF-Connecting-IP": "3.3.3.3" } })).status).toBe(429);
  });

  it("uses a worker secret when nothing is saved in KV, and a saved key overrides it", async () => {
    const { env } = mk({ OPENAI_API_KEY: " sk-env ", ELEVENLABS_API_KEY: " el-env " });
    expect(await (await call(env, "status")).json()).toEqual({ openai: true, elevenlabs: true });
    const up = vi.fn(async (_url: string, _init: RequestInit) => new Response("{}"));
    vi.stubGlobal("fetch", up);
    await call(env, "openai/models");
    expect((up.mock.calls[0][1].headers as Record<string, string>).Authorization).toBe("Bearer sk-env");
    await call(env, "keys", { method: "PUT", headers: { Authorization: "Bearer pw" }, body: JSON.stringify({ openai: "sk-kv" }) });
    await call(env, "openai/models");
    expect((up.mock.calls[1][1].headers as Record<string, string>).Authorization).toBe("Bearer sk-kv");
  });
});

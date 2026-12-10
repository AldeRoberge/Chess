import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { describe, expect, it } from "vitest";

const root = process.cwd();
const page = readFileSync(resolve(root, "brand/index.html"), "utf8");
const knight = readFileSync(resolve(root, "public/knight.svg"), "utf8");

describe("/brand page", () => {
  it("links only to files that exist in public/", () => {
    // Vite rewrites absolute src/href to /chess/; download links use ../ so they work under /chess/ too.
    const paths = [...page.matchAll(/(?:src|href)="(?:\.\.\/|\/)([^"]+\.(?:svg|png))"/g)].map((m) => m[1]);
    expect(paths.length).toBeGreaterThan(0);
    for (const p of paths) expect(existsSync(resolve(root, "public", p)), p).toBe(true);
  });

  it("lists each swatch with a hex that the logo or app stylesheet uses, and its rgb", () => {
    const source = (knight + readFileSync(resolve(root, "src/style.css"), "utf8")).toLowerCase();
    const swatches = [...page.matchAll(/<small>(#[0-9A-Fa-f]{6}) · (rgb\(\d+, \d+, \d+\))<\/small>/g)];
    expect(swatches.length).toBeGreaterThan(0);
    for (const [, hex, rgb] of swatches) {
      expect(source, hex).toContain(hex.toLowerCase());
      const n = parseInt(hex.slice(1), 16);
      expect(rgb, hex).toBe(`rgb(${n >> 16}, ${(n >> 8) & 255}, ${n & 255})`);
    }
  });
});

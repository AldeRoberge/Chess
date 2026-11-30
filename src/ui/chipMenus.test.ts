import { afterEach, describe, expect, it } from "vitest";
import { chipMenuAttrs, installChipMenus } from "./chipMenus";
import { closeContextMenu } from "./contextMenu";

const flush = () => new Promise((r) => setTimeout(r, 0));

describe("installChipMenus", () => {
  afterEach(() => { closeContextMenu(); document.body.innerHTML = ""; });

  it("opens the chip's menu on click, even after the chip markup is replaced", async () => {
    const host = document.createElement("div"); document.body.append(host);
    installChipMenus(host, { cam: async () => [{ kind: "action", label: "Pick camera", run: () => {} }] });
    host.innerHTML = `<span class="chip" ${chipMenuAttrs("cam")}>0 cam</span>`;
    host.innerHTML = `<span class="chip" ${chipMenuAttrs("cam")}>1 cam</span>`; // the bar re-renders often
    host.querySelector<HTMLElement>("[data-menu]")!.click(); await flush();
    expect(document.querySelector(".cm")?.textContent).toContain("Pick camera");
    expect(host.querySelector("[data-menu]")!.getAttribute("aria-expanded")).toBe("true");
  });

  it("opens from the keyboard and ignores chips without a menu", async () => {
    const host = document.createElement("div"); document.body.append(host);
    installChipMenus(host, { fps: () => [{ kind: "info", label: "Average", value: "16 ms" }] });
    host.innerHTML = `<span class="chip" ${chipMenuAttrs("fps")}>60 fps</span><span class="chip" ${chipMenuAttrs("nope")}>x</span>`;
    host.querySelectorAll<HTMLElement>("[data-menu]")[1].click(); await flush();
    expect(document.querySelector(".cm")).toBeNull();
    host.querySelector<HTMLElement>("[data-menu]")!.dispatchEvent(new KeyboardEvent("keydown", { key: "Enter", bubbles: true })); await flush();
    expect(document.querySelector(".cm")?.textContent).toContain("Average");
  });
});

describe("installChipMenus toggling", () => {
  afterEach(() => { closeContextMenu(); document.body.innerHTML = ""; });
  it("a second tap on the same chip closes its menu instead of reopening it", async () => {
    const host = document.createElement("div"); document.body.append(host);
    installChipMenus(host, { cam: () => [{ kind: "action", label: "Pick camera", run: () => {} }] });
    host.innerHTML = `<span class="chip" ${chipMenuAttrs("cam")}>0 cam</span>`;
    const chip = host.querySelector<HTMLElement>("[data-menu]")!;
    chip.click(); await flush();
    expect(document.querySelector(".cm")).not.toBeNull();
    chip.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true })); await flush(); // the menu closes on an outside press
    expect(document.querySelector(".cm")).toBeNull();
    chip.click(); await flush();
    expect(document.querySelector(".cm")).toBeNull();
    chip.click(); await flush(); // a later tap opens it again
    expect(document.querySelector(".cm")).not.toBeNull();
  });
});

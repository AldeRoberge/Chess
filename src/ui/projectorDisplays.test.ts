import { afterEach, describe, expect, it, vi } from "vitest";
import { ProjectorDisplays } from "./projectorDisplays";

afterEach(() => { vi.restoreAllMocks(); localStorage.clear(); delete (window as any).getScreenDetails; });

describe("projector display setup", () => {
  it("assigns screens uniquely and positions an output only on a currently connected screen", async () => {
    const first = { label: "Laptop", left: 0, top: 0, width: 1920, height: 1080, availLeft: 0, availTop: 0, availWidth: 1920, availHeight: 1040, isPrimary: true };
    const second = { label: "Projector", left: 1920, top: 0, width: 1280, height: 720, availLeft: 1920, availTop: 0, availWidth: 1280, availHeight: 720 };
    const details = { screens: [first, second], addEventListener: vi.fn() };
    (window as any).getScreenDetails = vi.fn().mockResolvedValue(details);
    const setup = new ProjectorDisplays(() => ["table", "wall"]);
    await setup.discover();
    let selects = setup.root.querySelectorAll("select");
    expect(selects).toHaveLength(2);
    selects[1].value = "table"; selects[1].dispatchEvent(new Event("change"));
    expect(setup.features("table")).toContain("left=1920,top=0,width=1280,height=720");
    selects = setup.root.querySelectorAll("select");
    selects[0].value = "table"; selects[0].dispatchEvent(new Event("change"));
    expect(setup.features("table")).toContain("left=0,top=0");
    expect(setup.root.querySelectorAll("select")[1].value).toBe("");
    details.screens = [second];
    expect(setup.features("table")).toBe("popup,width=960,height=540");
  });
  it("explains the manual fallback when screen placement is unsupported", async () => {
    const setup = new ProjectorDisplays(() => ["table"]); await setup.discover();
    expect(setup.root.textContent).toContain("move each output window");
    expect(setup.features("table")).toContain("width=960");
  });
});

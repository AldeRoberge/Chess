import { describe, expect, it, vi } from "vitest";
import { cameraMenu, type CameraMenuDeps } from "./cameraMenu";
import { defaultSetup, webcamSetup, virtualCamera, type SetupConfig } from "../../setup/config";
import type { CtxItem } from "../contextMenu";

type Row = CtxItem & { label: string; value?: string; hint?: string; run?: () => void; items?: () => CtxItem[] };
const labels = (items: CtxItem[]) => items.filter((i) => i.kind !== "separator").map((i) => (i as Row).label);
const setupWith = (...cams: SetupConfig["cameras"]): SetupConfig => ({ ...defaultSetup(), cameras: cams, completed: true });
const deps = (over: Partial<CameraMenuDeps> = {}): CameraMenuDeps => ({
  setup: setupWith(webcamSetup("a", "Front cam", "A")), live: 0,
  devices: [{ deviceId: "a", label: "Front cam" }, { deviceId: "b", label: "USB cam" }],
  permission: "granted", apply: vi.fn(), allow: vi.fn(), rescan: vi.fn(), openSettings: vi.fn(), ...over,
});

describe("cameraMenu", () => {
  it("lists every device inline for a single webcam, marks the one in use, and switches on click", () => {
    const d = deps(), items = cameraMenu(d) as Row[];
    expect(labels(items)).toContain("●  Front cam");
    expect(labels(items)).toContain("○  USB cam");
    expect(items.find((i) => i.label === "Feeding the board")?.value).toBe("0 of 1");
    items.find((i) => i.label === "○  USB cam")!.run!();
    const saved = (d.apply as ReturnType<typeof vi.fn>).mock.calls[0][0] as SetupConfig;
    expect(saved.cameras[0]).toMatchObject({ deviceId: "b", label: "USB cam", online: true });
    expect(d.setup!.cameras[0].deviceId).toBe("a"); // the original is not mutated
  });

  it("offers to allow access only when it is not granted", () => {
    expect(labels(cameraMenu(deps()))).not.toContain("Allow camera access");
    const items = cameraMenu(deps({ permission: "denied" })) as Row[];
    expect(items.find((i) => i.label === "Camera access")?.value).toBe("Blocked");
    expect(items.find((i) => i.label === "Allow camera access")?.hint).toContain("address bar");
  });

  it("gives each camera a submenu when there are several", () => {
    const items = cameraMenu(deps({ setup: setupWith(webcamSetup("a", "Front cam", "A"), virtualCamera("B")) })) as Row[];
    const sub = items.filter((i) => i.kind === "submenu");
    expect(sub.map((s) => s.label)).toEqual(["Camera A · Front cam", "Camera B · virtual"]);
    expect(labels(sub[0].items!())).toEqual(["●  Front cam", "○  USB cam", "On"]);
    expect(labels(sub[1].items!())).toEqual(["On"]);
  });

  it("adds a webcam when the setup has none", () => {
    const d = deps({ setup: setupWith(virtualCamera("A")) });
    const items = cameraMenu(d) as Row[];
    items.find((i) => i.label === "Use USB cam")!.run!();
    const saved = (d.apply as ReturnType<typeof vi.fn>).mock.calls[0][0] as SetupConfig;
    expect(saved.cameras.map((c) => c.kind)).toEqual(["virtual", "webcam"]);
  });

  it("points to setup before it is finished, and always ends with rescan and settings", () => {
    const items = cameraMenu(deps({ setup: null }));
    expect(labels(items)).toContain("Finish setup to choose cameras");
    expect(labels(items).slice(-2)).toEqual(["Rescan cameras", "Camera settings…"]);
  });
});

describe("cameraMenu default device", () => {
  it("marks the first device as in use when no device was saved", () => {
    const items = cameraMenu(deps({ setup: setupWith(webcamSetup("", "Webcam", "A")) }));
    expect(labels(items)).toContain("●  Front cam");
    expect(labels(items)).toContain("○  USB cam");
  });
});

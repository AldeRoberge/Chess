import type { CtxItem } from "../contextMenu";
import type { CameraSetup, SetupConfig } from "../../setup/config";
import { nextCameraId, webcamSetup } from "../../setup/config";
import type { CameraDevice } from "../../setup/devices";

export type CamPermission = "granted" | "denied" | "prompt" | "unknown";

export interface CameraMenuDeps {
  /** The saved setup, or null before setup was finished. */
  setup: SetupConfig | null;
  /** How many cameras feed the board right now. */
  live: number;
  /** Video inputs the browser lists (labels may be hidden until access is allowed). */
  devices: CameraDevice[];
  permission: CamPermission;
  /** Save and apply a changed setup. */
  apply(cfg: SetupConfig): void;
  /** Ask the browser for camera access, then reopen the menu. */
  allow(): void;
  /** List the cameras again, then reopen the menu. */
  rescan(): void;
  openSettings(): void;
}

const PERMISSION_TEXT: Record<CamPermission, string> = { granted: "Allowed", denied: "Blocked", prompt: "Not asked yet", unknown: "Unknown" };

/** Is `d` the device this camera uses? A camera saved before ids were known matches by label. */
export const usesDevice = (cam: CameraSetup, d: CameraDevice) => (cam.deviceId ? cam.deviceId === d.deviceId : cam.label === d.label);

/** Rows that pick the device for one webcam. */
function deviceRows(deps: CameraMenuDeps, cam: CameraSetup): CtxItem[] {
  if (!deps.devices.length) return [{ kind: "info", label: "No cameras found", icon: "camera" }];
  // A camera with no device saved opens the browser's default, which is the first one listed.
  const current = deps.devices.find((d) => usesDevice(cam, d)) ?? (cam.deviceId ? undefined : deps.devices[0]);
  return deps.devices.map((d) => ({
    kind: "action" as const, icon: "camera", label: `${d === current ? "●" : "○"}  ${d.label}`,
    run: () => {
      if (!deps.setup || (d === current && cam.deviceId === d.deviceId)) return;
      const cfg = structuredClone(deps.setup), c = cfg.cameras.find((x) => x.id === cam.id)!;
      c.deviceId = d.deviceId; c.label = d.label; c.online = true;
      deps.apply(cfg);
    },
  }));
}

function onlineRow(deps: CameraMenuDeps, cam: CameraSetup): CtxItem {
  return {
    kind: "toggle", label: "On", icon: "toggle", get: () => cam.online,
    set: (v) => { if (!deps.setup) return; const cfg = structuredClone(deps.setup); cfg.cameras.find((x) => x.id === cam.id)!.online = v; cam.online = v; deps.apply(cfg); },
    hint: "Turns this camera on or off. An off camera is ignored by the tracker.",
  };
}

/** Menu behind the "N cam" chip: which camera feeds the board, access state, and quick switching. */
export function cameraMenu(deps: CameraMenuDeps): CtxItem[] {
  const cams = deps.setup?.cameras ?? [];
  const webcams = cams.filter((c) => c.kind === "webcam");
  const out: CtxItem[] = [
    { kind: "info", label: "Feeding the board", icon: "wave", value: cams.length ? `${deps.live} of ${cams.length}` : String(deps.live) },
    { kind: "info", label: "Camera access", icon: "eye", value: PERMISSION_TEXT[deps.permission] },
  ];
  if (deps.permission !== "granted") out.push({
    kind: "action", icon: "check", label: "Allow camera access", run: deps.allow,
    hint: deps.permission === "denied" ? "The browser blocked the camera for this site. Allow it from the camera icon in the address bar, then try again." : "Asks the browser for camera access so cameras show their names.",
  });
  out.push({ kind: "separator" });
  if (!deps.setup) out.push({ kind: "info", label: "Finish setup to choose cameras", icon: "setup" });
  else if (webcams.length === 1 && cams.length === 1) {
    // The common case: one webcam. Its devices sit right in the menu.
    out.push({ kind: "info", label: `Camera ${webcams[0].id} uses`, icon: "camera" }, ...deviceRows(deps, webcams[0]), onlineRow(deps, webcams[0]));
  } else if (cams.length) {
    for (const cam of cams) out.push({
      kind: "submenu", icon: "camera", label: `Camera ${cam.id} · ${cam.kind === "virtual" ? "virtual" : cam.label}${cam.online ? "" : " (off)"}`,
      items: () => cam.kind === "webcam" ? [...deviceRows(deps, cam), { kind: "separator" }, onlineRow(deps, cam)] : [onlineRow(deps, cam)],
    });
  }
  if (deps.setup && !webcams.length) {
    if (!deps.devices.length) out.push({ kind: "info", label: "No webcams found", icon: "camera" });
    for (const d of deps.devices) out.push({
      kind: "action", icon: "plus", label: `Use ${d.label}`,
      run: () => { const cfg = structuredClone(deps.setup!); cfg.cameras.push(webcamSetup(d.deviceId, d.label, nextCameraId(cfg))); deps.apply(cfg); },
    });
  }
  out.push({ kind: "separator" },
    { kind: "action", icon: "refresh", label: "Rescan cameras", run: deps.rescan },
    { kind: "action", icon: "setup", label: "Camera settings…", run: deps.openSettings });
  return out;
}

/** Camera permission without prompting; "unknown" where the browser cannot tell (Firefox, Safari). */
export async function cameraPermission(): Promise<CamPermission> {
  try {
    const p = await navigator.permissions?.query({ name: "camera" as PermissionName });
    return (p?.state as CamPermission | undefined) ?? "unknown";
  } catch { return "unknown"; }
}

/** Video inputs without opening a stream, so the menu opens at once. */
export async function quickDevices(): Promise<CameraDevice[]> {
  try {
    const all = (await navigator.mediaDevices?.enumerateDevices?.()) ?? [];
    return all.filter((d) => d.kind === "videoinput").map((d, i) => ({ deviceId: d.deviceId, label: d.label || `Camera ${i + 1}` }));
  } catch { return []; }
}

import type { CameraSetup, SetupConfig } from "../setup/config";
import type { CameraDevice } from "../setup/devices";

export interface CameraChoice { value: string; label: string }

/**
 * Options for the input webcam picker: the browser's default camera first, then every listed camera.
 * A saved device that is not listed right now stays selectable, so switching cameras does not silently drop it.
 */
export function cameraChoices(devices: CameraDevice[], saved: string): CameraChoice[] {
  const out: CameraChoice[] = [{ value: "", label: "Default camera" }];
  const seen = new Set<string>();
  for (const d of devices) {
    if (!d.deviceId || seen.has(d.deviceId)) continue;
    seen.add(d.deviceId);
    out.push({ value: d.deviceId, label: d.label });
  }
  const known = devices.some((d) => d.deviceId === saved || d.label === saved);
  // With no list at all (camera access not granted yet) the saved name is the only useful label.
  if (saved && !known) out.push({ value: saved, label: devices.length ? "Saved camera (not found)" : saved });
  return out;
}

/** The picker value for a saved device. Setups saved before ids were known store the camera's label instead. */
export function cameraChoiceValue(devices: CameraDevice[], saved: string): string {
  if (!saved) return "";
  const byId = devices.find((d) => d.deviceId === saved);
  if (byId) return byId.deviceId;
  const byLabel = devices.find((d) => d.label === saved);
  return byLabel ? byLabel.deviceId : saved;
}

/** The setup camera behind the n-th webcam node: the graph builder adds webcams in setup order. */
export function webcamAt(cfg: SetupConfig, index: number): CameraSetup | undefined {
  const cams = cfg.cameras.filter((c) => c.kind === "webcam");
  return cams[index] ?? cams[0];
}

/**
 * Writes a picker choice into a setup camera, in the form buildGraphFromConfig reads back.
 * An empty id means the browser default; its label must say so, or the builder would store the label
 * as a device name and reopen that camera instead.
 */
export function setWebcamDevice(cam: CameraSetup, deviceId: string, label: string): void {
  cam.deviceId = deviceId;
  cam.label = deviceId ? label || "Webcam" : "Default camera";
  cam.online = true;
}

export interface CameraProblem { kind: "none" | "blocked" | "busy" | "offline"; title: string; text: string }

/** What the camera card says when there is no picture, in plain words. Null while a picture is coming in. */
export function cameraProblem(hasSource: boolean, online: boolean, hasFrame: boolean, err: string): CameraProblem | null {
  if (!hasSource) return { kind: "none", title: "No camera added", text: "Add a webcam to let Chess XP see the board." };
  if (!online) return { kind: "offline", title: "Camera is off", text: "Turn it back on to see the board." };
  if (hasFrame) return null;
  if (/NotAllowed|Permission|denied/i.test(err)) return { kind: "blocked", title: "Camera blocked", text: "Camera access is off for this page." };
  if (/NotReadable|TrackStart|in use|busy/i.test(err)) return { kind: "busy", title: "Camera in use", text: "Another app may be using it." };
  if (/NotFound|Overconstrained|no camera/i.test(err)) return { kind: "none", title: "No camera found", text: "Plug one in, then try again." };
  return null; // still starting
}

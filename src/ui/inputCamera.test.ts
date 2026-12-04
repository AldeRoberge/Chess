import { describe, expect, it } from "vitest";
import { defaultSetup, webcamSetup, virtualCamera } from "../setup/config";
import { cameraChoices, cameraChoiceValue, setWebcamDevice, webcamAt } from "./inputCamera";

const devices = [
  { deviceId: "a", label: "Front cam" },
  { deviceId: "b", label: "USB cam" },
];

describe("input webcam picker", () => {
  it("offers the default camera plus every listed device", () => {
    expect(cameraChoices(devices, "")).toEqual([
      { value: "", label: "Default camera" },
      { value: "a", label: "Front cam" },
      { value: "b", label: "USB cam" },
    ]);
  });

  it("keeps a saved device that is not plugged in, so it is not silently lost", () => {
    expect(cameraChoices(devices, "gone")).toContainEqual({ value: "gone", label: "Saved camera (not found)" });
    expect(cameraChoices(devices, "a")).toHaveLength(3); // a listed device is not added twice
    expect(cameraChoices([], "Default webcam")).toContainEqual({ value: "Default webcam", label: "Default webcam" });
  });

  it("finds the value for an id or for a label saved by an older setup", () => {
    expect(cameraChoiceValue(devices, "")).toBe("");
    expect(cameraChoiceValue(devices, "b")).toBe("b");
    expect(cameraChoiceValue(devices, "USB cam")).toBe("b");
    expect(cameraChoiceValue(devices, "gone")).toBe("gone");
  });

  it("maps a webcam node's position to its setup camera, skipping virtual cameras", () => {
    const cfg = { ...defaultSetup(), cameras: [virtualCamera("A"), webcamSetup("a", "Front cam", "W1"), webcamSetup("b", "USB cam", "W2")] };
    expect(webcamAt(cfg, 0)?.id).toBe("W1");
    expect(webcamAt(cfg, 1)?.id).toBe("W2");
    expect(webcamAt(cfg, 5)?.id).toBe("W1"); // an extra webcam node still edits a real camera
  });

  it("stores a chosen device, and calls the empty choice the default camera", () => {
    const cam = webcamSetup("a", "Front cam", "A");
    setWebcamDevice(cam, "b", "USB cam");
    expect(cam).toMatchObject({ deviceId: "b", label: "USB cam", online: true });
    setWebcamDevice(cam, "", "");
    expect(cam).toMatchObject({ deviceId: "", label: "Default camera" });
    // A blank label with a real device still gets a usable name.
    setWebcamDevice(cam, "a", "");
    expect(cam).toMatchObject({ deviceId: "a", label: "Webcam" });
  });
});

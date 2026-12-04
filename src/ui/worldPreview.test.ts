// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";
import { WorldPreview } from "./worldPreview";
import { ProjectorCalibrationView } from "./projectorCalibrationView";
import { TABLE_Y } from "../world/coords";

describe("WorldPreview", () => {
  it("renders table, board, camera, and projector poses onto a 2D canvas and supports orbit/zoom", () => {
    const canvas = document.createElement("canvas");
    canvas.width = 640;
    canvas.height = 480;
    const preview = new WorldPreview(canvas);

    preview.setState({
      camera: { pos: [0.4, TABLE_Y + 0.9, 0.7], target: [0, TABLE_Y, 0] },
      projector: { pos: [-0.3, TABLE_Y + 1.4, -0.5], target: [0, TABLE_Y, 0] },
      cameraFov: 60,
      projectorFov: 40,
      cameraLabel: "Camera",
      projectorLabel: "wall-L",
      status: "Calibrated",
    });

    expect(preview.getState().cameraLabel).toBe("Camera");
    expect(preview.getState().projectorLabel).toBe("wall-L");

    // Orbit drag, wheel zoom, and double-click reset should not throw
    canvas.dispatchEvent(new MouseEvent("pointerdown", { clientX: 100, clientY: 100 }));
    canvas.dispatchEvent(new MouseEvent("pointermove", { clientX: 140, clientY: 120 }));
    canvas.dispatchEvent(new MouseEvent("pointerup", { clientX: 140, clientY: 120 }));
    canvas.dispatchEvent(new WheelEvent("wheel", { deltaY: -100 }));
    canvas.dispatchEvent(new MouseEvent("dblclick"));

    preview.dispose();
  });

  it("is mounted inside ProjectorCalibrationView and notifies when 4 corners or FOVs change", () => {
    const frame = {
      width: 640,
      height: 480,
      data: new Uint8ClampedArray(640 * 480).fill(128),
      t: 1,
    };
    const view = new ProjectorCalibrationView("wall-L", () => frame);
    const worldCanvas = view.root.querySelector<HTMLCanvasElement>('[aria-label="3D world space preview"]');
    expect(worldCanvas).toBeTruthy();

    const onChange = vi.fn();
    view.setInputsChangedHandler(onChange);
    view.cameraFov.value = "70";
    view.cameraFov.dispatchEvent(new Event("input"));
    expect(onChange).toHaveBeenCalledTimes(1);

    view.setWorldState({
      camera: { pos: [0, TABLE_Y + 1.1, 0.6], target: [0, TABLE_Y, 0] },
      projector: { pos: [0.2, TABLE_Y + 1.5, -0.4], target: [0, TABLE_Y, 0] },
      status: "Detecting…",
    });
    expect(view.getWorldState().status).toBe("Detecting…");

    view.dispose();
  });

  it("drags a board corner in a letterboxed preview without picking a square", () => {
    const frame = { width: 640, height: 360, data: new Uint8ClampedArray(640 * 360), t: 1 };
    const view = new ProjectorCalibrationView("table", () => frame);
    try {
      view.showBoard(frame, [{ x: 80, y: 80 }, { x: 560, y: 80 }, { x: 560, y: 280 }, { x: 80, y: 280 }]);
      const canvas = view.root.querySelector<HTMLCanvasElement>('canvas[aria-label="Calibration result and board grid"]')!;
      Object.defineProperties(canvas, { clientWidth: { value: 320 }, clientHeight: { value: 240 } });
      canvas.setPointerCapture = vi.fn();
      const pick = vi.fn();
      view.setCellPickHandler(pick);
      const pointer = (type: string, x: number, y: number) => {
        const event = new MouseEvent(type, { clientX: x, clientY: y });
        Object.assign(event, { pointerId: 1, isPrimary: true });
        canvas.dispatchEvent(event);
      };

      pointer("pointerdown", 40, 70);
      pointer("pointermove", 50, 75);
      expect(view.getPoseInputs().corners[0]).toEqual({ x: 100, y: 90 });
      pointer("pointermove", 295, 165);
      expect(view.getPoseInputs().corners[0]).toEqual({ x: 100, y: 90 });
      pointer("lostpointercapture", 50, 75);
      pointer("click", 50, 75);
      expect(pick).not.toHaveBeenCalled();

      pointer("pointerdown", 160, 120);
      pointer("click", 160, 120);
      expect(pick).toHaveBeenCalledTimes(1);
    } finally {
      view.dispose();
    }
  });
});

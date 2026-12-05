import * as THREE from "three";
import type { MappingConfig } from "../mapping/store";
import { SceneRenderer } from "../scene/renderer";
import type { SceneState } from "../scene/types";
import { drawTableOverlay, PROJECTED_OVERLAY_MARGIN, PROJECTED_OVERLAY_SIZE, type OverlayInput } from "./overlay";
import { drawProjectedPieceHighlight } from "./pieceHighlight";
import { makeBlendMaterial, projectorCamera } from "./blend";
import { SQUARE, TABLE_Y } from "./coords";
import { boardProjection } from "../mapping/boardProjection";
import { projectableSurfaces, surfaceMesh } from "./surfaces";

/**
 * One projector's output: renders the room's surfaces (scanned or default) from the projector's
 * own pose, textured with the live scene, edge-blended against the other projectors, plus the
 * table overlay (move hints, hover menu). Black everywhere else, so it only lights real surfaces.
 */
export class ProjectorOutput {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private cam: THREE.PerspectiveCamera;
  private content = document.createElement("canvas");
  private cctx = this.content.getContext("2d")!;
  private overlay = document.createElement("canvas");
  private octx = this.overlay.getContext("2d")!;
  private contentTex = new THREE.CanvasTexture(this.content);
  private overlayTex = new THREE.CanvasTexture(this.overlay);
  private scr = new SceneRenderer();
  private last = 0;
  private calibratedOverlay = new THREE.Scene();
  private calibratedCam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private useCalibratedOverlay = false;
  private highlightCanvas = document.createElement("canvas");
  private hctx = this.highlightCanvas.getContext("2d")!;
  private highlightTex = new THREE.CanvasTexture(this.highlightCanvas);
  private highlightScene = new THREE.Scene();
  private highlightCam!: THREE.PerspectiveCamera;

  constructor(public canvas: HTMLCanvasElement, private cfg: MappingConfig, private index: number, quality = 0.5) {
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: "high-performance" });
    this.renderer.setPixelRatio(quality);
    this.content.width = 768; this.content.height = 432;
    this.overlay.width = this.overlay.height = PROJECTED_OVERLAY_SIZE * 48;
    this.highlightCanvas.width = 1280; this.highlightCanvas.height = 720;
    this.contentTex.colorSpace = THREE.SRGBColorSpace; this.overlayTex.colorSpace = THREE.SRGBColorSpace; this.highlightTex.colorSpace = THREE.SRGBColorSpace;
    this.highlightScene.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2), new THREE.MeshBasicMaterial({ map: this.highlightTex, transparent: true, depthTest: false, depthWrite: false })));
    this.rebuild(cfg, index);
    this.cam = projectorCamera(cfg.projectors[index]);
  }

  rebuild(cfg: MappingConfig, index: number) {
    this.cfg = cfg; this.index = index;
    this.scene.clear();
    const mat = makeBlendMaterial(this.contentTex, cfg.projectors, index, cfg.feather, cfg.gamma);
    for (const s of projectableSurfaces(cfg.surfaces)) this.scene.add(surfaceMesh(s, mat));
    const size = PROJECTED_OVERLAY_SIZE * SQUARE;
    this.calibratedOverlay.clear();
    const calibration = cfg.calibration[cfg.projectors[index]?.id];
    let h: number[] | undefined;
    if (calibration?.board) {
      try { h = boardProjection(calibration.board.cameraCorners, calibration.camToProj); } catch { /* retain the default scene mapping */ }
    }
    this.useCalibratedOverlay = Array.isArray(h) && h.length === 9 && h.every(Number.isFinite);
    if (this.useCalibratedOverlay && h) {
      const projSize = calibration?.projSize ?? { w: 1280, h: 720 };
      const matrix = new THREE.Matrix3().set(...h as [number, number, number, number, number, number, number, number, number]);
      const material = new THREE.ShaderMaterial({ transparent: true, depthTest: false, depthWrite: false, uniforms: { map: { value: this.overlayTex }, h: { value: matrix }, projSize: { value: new THREE.Vector2(projSize.w, projSize.h) } },
        vertexShader: `uniform mat3 h; uniform vec2 projSize; varying vec2 vUv; void main() { vUv = uv; vec2 board = vec2(uv.x, 1.0 - uv.y) * ${PROJECTED_OVERLAY_SIZE.toFixed(1)} - ${PROJECTED_OVERLAY_MARGIN.toFixed(1)}; vec3 p = h * vec3(board, 1.0); gl_Position = vec4(2.0*p.x/projSize.x-p.z, p.z-2.0*p.y/projSize.y, 0.0, p.z); }`,
        fragmentShader: `uniform sampler2D map; varying vec2 vUv; void main() { gl_FragColor = texture2D(map, vUv); }`,
      });
      this.calibratedOverlay.add(new THREE.Mesh(new THREE.PlaneGeometry(2, 2, 8, 8), material));
    } else {
      const ov = new THREE.Mesh(new THREE.PlaneGeometry(size, size), new THREE.MeshBasicMaterial({ map: this.overlayTex, transparent: true, depthWrite: false }));
      ov.rotation.x = -Math.PI / 2; ov.position.y = TABLE_Y + 0.002;
      this.scene.add(ov);
    }
    this.cam = projectorCamera(cfg.projectors[index]);
    const proj = cfg.projectors[index];
    if (calibration?.poses?.projector && proj) {
      const ps = calibration.projSize ?? { w: 1280, h: 720 };
      this.highlightCam = projectorCamera({
        id: proj.id,
        pos: calibration.poses.projector.pos,
        target: calibration.poses.projector.target,
        fovY: calibration.poses.projectorFov,
        aspect: ps.w / ps.h,
        rollDeg: proj.rollDeg,
      });
    } else {
      this.highlightCam = this.cam;
    }
  }

  resize(w: number, h: number) {
    this.renderer.setSize(w, h, false);
    if (w > 0 && h > 0) { this.highlightCanvas.width = w; this.highlightCanvas.height = h; }
  }

  render(state: SceneState, overlay: OverlayInput, now: number) {
    const dt = this.last ? Math.min(0.1, (now - this.last) / 1000) : 0.016; this.last = now;
    this.scr.draw(this.cctx, this.content.width, this.content.height, state, now, dt);
    this.contentTex.needsUpdate = true;
    const table = this.cfg.projectors.find((p) => p.id === "table") ?? this.cfg.projectors[0];
    drawTableOverlay(this.octx, 48, PROJECTED_OVERLAY_MARGIN, {
      ...overlay, pieceHighlight2d: false,
      trackerPreview: this.cfg.projectors[this.index] === table ? overlay.trackerPreview : null,
    }, now / 1000);
    this.overlayTex.needsUpdate = true;
    this.renderer.setClearColor(0x000000, 1);
    this.renderer.render(this.scene, this.cam);
    if (this.useCalibratedOverlay) {
      const autoClear = this.renderer.autoClear; this.renderer.autoClear = false;
      this.renderer.render(this.calibratedOverlay, this.calibratedCam); this.renderer.autoClear = autoClear;
    }
    if (overlay.pieceHighlight && this.highlightCam) {
      this.hctx.clearRect(0, 0, this.highlightCanvas.width, this.highlightCanvas.height);
      drawProjectedPieceHighlight(this.hctx, this.highlightCanvas.width, this.highlightCanvas.height, overlay.pieceHighlight, this.highlightCam, now / 1000);
      this.highlightTex.needsUpdate = true;
      const autoClear = this.renderer.autoClear; this.renderer.autoClear = false;
      this.renderer.render(this.highlightScene, this.calibratedCam); this.renderer.autoClear = autoClear;
    }
  }

  dispose() { this.renderer.dispose(); }
}

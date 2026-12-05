import { conv1, conv3, floats, type Layer } from "./boardCnn";
import { VIEW_SIDE } from "./boardView";

/** k 3 and 1 are convolutions. k 0 is a dense layer. */
interface ViewLayerJson { k: 0 | 1 | 3; in: number; out: number; stride: number; relu: boolean; w: string; b: string }
export interface ViewCnnJson { side: number; classes: number; squareCentres?: boolean; layers: ViewLayerJson[] }

/**
 * The masked-view board reader: it gets the board as the camera sees it, perspective and all, with everything outside the
 * board blacked out (boardView.ts). The piece reader classifies features sampled at the calibrated square centres.
 * Earlier model exports use a dense head over the full feature map.
 */
export class ViewCnn {
  private convs: Layer[];
  private dense: { cin: number; cout: number; relu: boolean; w: Float32Array; b: Float32Array }[];
  private bufA: Float32Array;
  private bufB: Float32Array;
  private padded: Float32Array;
  private lgBuf: Float32Array;
  private expBuf: Float32Array;
  private features: Float32Array;
  private denseScratch: Float32Array;
  private featureChannels: number;
  private stride: number;
  readonly needsCentres: boolean;
  readonly classes: number;

  constructor(json: ViewCnnJson) {
    if (json.side !== VIEW_SIDE) throw new Error(`model was trained for ${json.side}px views, not ${VIEW_SIDE}`);
    if (json.classes !== 3 && json.classes !== 13) throw new Error(`Unsupported view model class count: ${json.classes}`);
    this.classes = json.classes;
    this.needsCentres = json.squareCentres === true;
    this.lgBuf = new Float32Array(this.classes * 64);
    this.expBuf = new Float32Array(this.classes);
    const conv = json.layers.filter((l) => l.k !== 0), dense = json.layers.filter((l) => l.k === 0);
    this.convs = conv.map((l) => ({ k: l.k as 1 | 3, cin: l.in, cout: l.out, stride: l.stride, relu: l.relu, w: floats(l.w), b: floats(l.b) }));
    this.dense = dense.map((l) => ({ cin: l.in, cout: l.out, relu: l.relu, w: floats(l.w), b: floats(l.b) }));
    this.featureChannels = this.dense[0].cin;
    const denseSize = Math.max(this.featureChannels, ...this.dense.map((layer) => layer.cout));
    this.features = new Float32Array(this.needsCentres ? denseSize : 0);
    this.denseScratch = new Float32Array(this.features.length);
    this.stride = this.convs.reduce((stride, layer) => stride * layer.stride, 1);
    let side = VIEW_SIDE, act = side * side, pad = 0;
    for (const L of this.convs) {
      if (L.k === 3) pad = Math.max(pad, (side + 2) * (side + 2) * L.cin);
      side = Math.ceil(side / L.stride); act = Math.max(act, side * side * L.cout);
    }
    for (const D of this.dense) act = Math.max(act, D.cout);
    this.bufA = new Float32Array(act); this.bufB = new Float32Array(act); this.padded = new Float32Array(pad);
  }

  /** Logits in class-major order, as in the PyTorch output. */
  logits(view: Float32Array, out: Float32Array = new Float32Array(this.classes * 64), centres?: Float32Array): Float32Array {
    let side = VIEW_SIDE, src = this.bufA, dst = this.bufB;
    src.set(view.subarray(0, VIEW_SIDE * VIEW_SIDE));
    for (const L of this.convs) {
      if (L.k === 3) conv3(src, dst, this.padded, L, side); else conv1(src, dst, L, side);
      side = Math.ceil(side / L.stride);
      const t = src; src = dst; dst = t;
    }
    if (this.needsCentres) {
      if (centres?.length !== 128) throw new Error("The perspective model requires 64 square centres.");
      const area = side * side;
      for (let sq = 0; sq < 64; sq++) {
        const x = Math.max(0, Math.min(side - 1, centres[2 * sq] / this.stride));
        const y = Math.max(0, Math.min(side - 1, centres[2 * sq + 1] / this.stride));
        const left = Math.floor(x), top = Math.floor(y);
        const right = Math.min(left + 1, side - 1), bottom = Math.min(top + 1, side - 1);
        const dx = x - left, dy = y - top;
        for (let channel = 0; channel < this.featureChannels; channel++) {
          const at = channel * area;
          const a = src[at + top * side + left] * (1 - dx) + src[at + top * side + right] * dx;
          const b = src[at + bottom * side + left] * (1 - dx) + src[at + bottom * side + right] * dx;
          this.features[channel] = a * (1 - dy) + b * dy;
        }
        const logits = this.runDense(this.features, this.denseScratch);
        for (let kind = 0; kind < this.classes; kind++) out[kind * 64 + sq] = logits[kind];
      }
      return out;
    }
    out.set(this.runDense(src, dst).subarray(0, this.classes * 64));
    return out;
  }

  private runDense(src: Float32Array, dst: Float32Array): Float32Array {
    for (const D of this.dense) {
      for (let o = 0; o < D.cout; o++) {
        let s = D.b[o]; const wo = o * D.cin;
        for (let i = 0; i < D.cin; i++) s += D.w[wo + i] * src[i];
        dst[o] = D.relu && s < 0 ? 0 : s;
      }
      const previous = src;
      src = dst;
      dst = previous;
    }
    return src;
  }

  /** P(empty), P(white), P(black) for every square in `sqName` order (a8 first). */
  classify(view: Float32Array, out = new Float32Array(64 * 3), types?: Float32Array, centres?: Float32Array): Float32Array {
    const lg = this.logits(view, this.lgBuf, centres), n = this.classes, values = this.expBuf;
    for (let sq = 0; sq < 64; sq++) {
      let max = -Infinity;
      for (let kind = 0; kind < n; kind++) max = Math.max(max, lg[kind * 64 + sq]);
      let sum = 0;
      for (let kind = 0; kind < n; kind++) {
        values[kind] = Math.exp(lg[kind * 64 + sq] - max);
        sum += values[kind];
      }
      if (types) for (let kind = 0; kind < n; kind++) types[sq * n + kind] = values[kind] / sum;
      let white = values[1], black = values[n === 13 ? 7 : 2];
      if (n === 13) {
        for (let kind = 2; kind <= 6; kind++) {
          white += values[kind];
          black += values[kind + 6];
        }
      }
      out[sq * 3] = values[0] / sum;
      out[sq * 3 + 1] = white / sum;
      out[sq * 3 + 2] = black / sum;
    }
    return out;
  }
}

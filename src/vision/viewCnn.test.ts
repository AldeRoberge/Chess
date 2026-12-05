import { describe, expect, it } from "vitest";
import check from "./viewCnn.check.json";
import weights from "./viewCnn.weights.json";
import { ViewCnn, type ViewCnnJson } from "./viewCnn";

describe("ViewCnn", () => {
  it("reproduces the logits PyTorch gave for the same masked views", () => {
    const net = new ViewCnn(weights as unknown as ViewCnnJson), n = 160 * 160, ref = check.logits as number[];
    for (let k = 0; k < 2; k++) {
      const got = net.logits(Float32Array.from((check.x as number[]).slice(k * n, (k + 1) * n)));
      for (let i = 0; i < 192; i += 7) expect(got[i]).toBeCloseTo(ref[k * 192 + i], 2);
    }
  });
  it("gives probabilities that sum to one per square", () => {
    const net = new ViewCnn(weights as unknown as ViewCnnJson), p = net.classify(new Float32Array(160 * 160));
    for (let sq = 0; sq < 64; sq++) expect(p[sq * 3] + p[sq * 3 + 1] + p[sq * 3 + 2]).toBeCloseTo(1, 4);
  });
  it("samples calibrated centres from the unwarped convolution map in square order", () => {
    const pack = (values: number[]) => Buffer.from(new Float32Array(values).buffer).toString("base64");
    const net = new ViewCnn({
      side: 160, classes: 13, squareCentres: true,
      layers: [
        { k: 3, in: 1, out: 1, stride: 2, relu: false, w: pack([0, 0, 0, 0, 1, 0, 0, 0, 0]), b: pack([0]) },
        { k: 0, in: 1, out: 2, stride: 1, relu: true, w: pack([1, 2]), b: pack([0, 0]) },
        { k: 0, in: 2, out: 13, stride: 1, relu: false, w: pack([0, 1, ...new Array<number>(24).fill(0)]), b: pack(new Array<number>(13).fill(0)) },
      ],
    });
    const img = new Float32Array(160 * 160);
    img[2 * 160 + 4] = 1;
    img[2 * 160 + 6] = 0.5;
    const centres = new Float32Array(128);
    centres.set([4, 2, 5, 2, 6, 2]);
    const logits = net.logits(img, undefined, centres);
    expect([...logits.subarray(0, 3)]).toEqual([2, 1.5, 1]);
    expect(logits[3]).toBe(0);
  });
});

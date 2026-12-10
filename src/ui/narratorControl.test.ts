import { beforeEach, describe, expect, it } from "vitest";
import { mixer } from "../scene/mixer";
import { narratorControl } from "./narratorControl";

describe("narratorControl", () => {
  beforeEach(() => { mixer.setMuted(false); mixer.set("master", 1); mixer.set("narration", 1); });
  const parts = () => { const root = narratorControl(); return { button: root.querySelector("button")!, slider: root.querySelector("input")!, out: root.querySelector("output")! }; };
  const drag = (s: HTMLInputElement, v: string) => { s.value = v; s.dispatchEvent(new Event("input")); };

  it("sets and saves the narrators' level", () => {
    const { slider, out } = parts();
    drag(slider, "40");
    expect(mixer.gain("narration")).toBeCloseTo(0.4); expect(out.textContent).toBe("40%");
    expect(JSON.parse(localStorage.getItem("cx.mixer.v1")!).narration).toBe(0.4);
  });

  it("mutes and unmutes the narrators at the same level; moving the slider also unmutes", () => {
    const { button, slider } = parts();
    drag(slider, "40"); button.click();
    expect(mixer.gain("narration")).toBe(0); expect(button.getAttribute("aria-pressed")).toBe("true"); expect(slider.value).toBe("40");
    button.click(); expect(mixer.gain("narration")).toBeCloseTo(0.4);
    button.click(); drag(slider, "60"); expect(mixer.gain("narration")).toBeCloseTo(0.6);
  });

  it("unmuting is heard even when all sound is muted or the levels are at zero", () => {
    const { button, slider } = parts();
    drag(slider, "0"); mixer.set("master", 0); mixer.setMuted(true);
    button.click(); expect(mixer.gain("narration")).toBe(1);
  });
});

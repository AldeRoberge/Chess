import { mixer } from "../scene/mixer";
import { withIcon } from "./icons";

/** Mute button and volume slider for the commentators. Drives the mixer's narration bus, which saves it and reaches every voice engine. */
export function narratorControl(): HTMLElement {
  const root = document.createElement("div"); root.className = "cc-narrator";
  const button = document.createElement("button"); button.type = "button";
  button.setAttribute("aria-label", "Mute narrator");
  button.dataset.tip = "Narrator"; button.dataset.tipBody = "Mute or unmute the commentary.";
  const slider = document.createElement("input"); slider.type = "range"; slider.min = "0"; slider.max = "100"; slider.step = "5";
  slider.setAttribute("aria-label", "Narrator volume");
  const out = document.createElement("output");
  root.append(button, slider, out);

  button.onclick = () => {
    if (mixer.gain("narration") > 0) { mixer.setNarrationMuted(true); return; }
    // unmuting must be heard: lift whatever was silencing the narrators
    const s = mixer.get();
    if (s.muted) mixer.setMuted(false);
    if (s.master === 0) mixer.set("master", 1);
    if (s.narration === 0) mixer.set("narration", 1);
    mixer.setNarrationMuted(false);
  };
  slider.oninput = () => mixer.set("narration", Number(slider.value) / 100);

  const sync = () => {
    const off = mixer.gain("narration") === 0, pct = Math.round(mixer.get().narration * 100);
    root.classList.toggle("off", off);
    button.textContent = "Narrator"; withIcon(button, off ? "soundOff" : "sound");
    button.setAttribute("aria-pressed", String(off));
    slider.value = String(pct); out.textContent = off ? "Muted" : `${pct}%`;
  };
  mixer.subscribe(sync); sync();
  return root;
}

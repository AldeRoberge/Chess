/** Browser screen placement is optional and requires the user's permission. */
interface DisplayScreen {
  label: string; left: number; top: number; width: number; height: number;
  availLeft: number; availTop: number; availWidth: number; availHeight: number; isPrimary?: boolean;
}
interface DisplayDetails { screens: DisplayScreen[]; addEventListener(type: string, listener: () => void): void }
type PlacementWindow = Window & { getScreenDetails?: () => Promise<DisplayDetails> };
const storageKey = "cx.projector.displays.v1";
const key = (s: DisplayScreen) => JSON.stringify([s.label, s.left, s.top, s.width, s.height]);

/** Screen identities are rechecked against the current display layout before positioning a window. */
export class ProjectorDisplays {
  private details: DisplayDetails | null = null;
  private assignments: Record<string, string> = {};
  private streams: MediaStream[] = [];
  private generation = 0;
  readonly root = document.createElement("section");
  constructor(private projectorIds: () => string[]) {
    this.root.className = "projector-displays";
    this.root.hidden = true;
    try { const saved = JSON.parse(localStorage.getItem(storageKey) || "{}"); if (saved && typeof saved === "object" && !Array.isArray(saved)) this.assignments = saved; } catch { /* start unassigned */ }
  }
  async discover() {
    this.root.hidden = false;
    const getDetails = (window as PlacementWindow).getScreenDetails;
    if (!getDetails) { this.root.textContent = "This browser cannot list displays. Use Chrome or Edge on your desktop, or move each output window to its projector manually."; return; }
    this.root.textContent = "Waiting for display access. Check your browser for a window-placement permission prompt. If no prompt appears, open Chess in Chrome or Edge on your desktop.";
    try {
      this.details = await getDetails.call(window);
      this.details.addEventListener("screenschange", () => this.render());
      this.render();
    } catch { this.root.textContent = "Display access was not granted. Allow window placement in the browser, or move the output window manually."; }
  }
  /** Only positions a window when the saved assignment or a secondary display matches a connected screen. */
  targetScreen(projectorId: string): DisplayScreen | undefined {
    const screens = this.details?.screens;
    if (!screens?.length) return undefined;
    const assigned = screens.find((s) => this.assignments[key(s)] === projectorId);
    if (assigned) return assigned;
    if (Object.keys(this.assignments).length > 0) return undefined;
    const secondary = screens.filter((s) => !s.isPrimary);
    if (!secondary.length) return undefined;
    const idx = Math.max(0, this.projectorIds().indexOf(projectorId));
    return secondary[idx % secondary.length];
  }
  features(projectorId: string): string {
    const screen = this.targetScreen(projectorId);
    return screen ? `popup,left=${screen.availLeft},top=${screen.availTop},width=${screen.availWidth},height=${screen.availHeight}` : "popup,width=960,height=540";
  }
  private stopPreviews() { this.generation++; for (const stream of this.streams) for (const track of stream.getTracks()) track.stop(); this.streams = []; }
  private render() {
    this.stopPreviews(); this.root.replaceChildren();
    const heading = document.createElement("strong"); heading.textContent = "Which displays are projectors?";
    const help = document.createElement("p"); help.textContent = "Choose a projector for each display, or leave it as Not a projector. To identify a display, choose Preview desktop and select that same screen in the browser picker. Previews stop when you refresh this list.";
    this.root.append(heading, help);
    for (const [index, screen] of (this.details?.screens ?? []).entries()) {
      const row = document.createElement("div"); row.className = "projector-display-row";
      const label = document.createElement("label");
      label.textContent = `${screen.label || `Display ${index + 1}`} — ${screen.width} × ${screen.height}${screen.isPrimary ? " (primary)" : ""} `;
      const select = document.createElement("select"); select.setAttribute("aria-label", `Projector assignment for ${screen.label || `display ${index + 1}`}`);
      for (const [value, text] of [["", "Not a projector"], ...this.projectorIds().map(id => [id, id])]) { const option = document.createElement("option"); option.value = value; option.textContent = text; select.append(option); }
      select.value = this.assignments[key(screen)] || "";
      select.onchange = () => {
        const selected = select.value;
        if (selected) for (const k of Object.keys(this.assignments)) if (this.assignments[k] === selected) delete this.assignments[k];
        if (selected) this.assignments[key(screen)] = selected; else delete this.assignments[key(screen)];
        try { localStorage.setItem(storageKey, JSON.stringify(this.assignments)); } catch { /* assignments still work this session */ }
        this.render();
      };
      label.append(select); row.append(label);
      const preview = document.createElement("button"); preview.textContent = "Preview desktop";
      const video = document.createElement("video"); video.autoplay = true; video.muted = true; video.playsInline = true; video.hidden = true;
      const note = document.createElement("span"); note.className = "muted";
      preview.onclick = () => {
        if (!navigator.mediaDevices?.getDisplayMedia) { note.textContent = " Desktop preview is unavailable in this browser."; return; }
        note.textContent = ` Select ${screen.label || `display ${index + 1}`} in the browser's screen picker.`;
        const generation = this.generation;
        void navigator.mediaDevices.getDisplayMedia({ video: true, audio: false }).then(stream => {
          if (generation !== this.generation) { stream.getTracks().forEach(t => t.stop()); return; }
          const track = stream.getVideoTracks()[0];
          if (track?.getSettings().displaySurface !== "monitor") { stream.getTracks().forEach(t => t.stop()); note.textContent = " Choose an entire screen, not a window or tab."; return; }
          this.streams.push(stream); video.srcObject = stream; video.hidden = false;
          note.textContent = " Preview is the screen selected in the browser picker; confirm it matches this display.";
          track.addEventListener("ended", () => { video.hidden = true; note.textContent = " Preview stopped."; });
        }).catch(() => { note.textContent = " Preview cancelled or unavailable."; });
      };
      row.append(preview, note, video); this.root.append(row);
    }
    const close = document.createElement("button"); close.textContent = "Close display setup";
    close.onclick = () => { this.stopPreviews(); this.root.hidden = true; };
    this.root.append(close);
  }
}

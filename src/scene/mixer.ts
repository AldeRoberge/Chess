/** Global mixer: one volume per bus plus a master mute. Persisted, and every audio sink reads it. */
export type Bus = "ambience" | "sfx" | "music" | "narration";
export interface MixState {
  master: number;
  muted: boolean;
  ambience: number;
  sfx: number;
  music: number;
  narration: number;
  /** Silences the narrators only; their level is kept for when they come back. */
  narrationMuted: boolean;
}

const KEY = "cx.mixer.v1";
const DEFAULTS: MixState = { master: 1, muted: false, ambience: 0.8, sfx: 1, music: 0.5, narration: 1, narrationMuted: false };

const clamp = (v: number) => (Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0);

function load(): MixState {
  try {
    const raw = typeof localStorage !== "undefined" ? localStorage.getItem(KEY) : null;
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
  } catch { /* corrupt entry: use defaults */ }
  return { ...DEFAULTS };
}

class Mixer {
  private state: MixState = load();
  private listeners = new Set<(s: MixState) => void>();

  get(): Readonly<MixState> { return this.state; }

  /** Effective gain for a bus: its own level times the master, or 0 when muted. */
  gain(bus: Bus): number {
    if (bus === "narration" && this.state.narrationMuted) return 0;
    return this.state.muted ? 0 : this.state.master * this.state[bus];
  }

  set(key: "master" | Bus, value: number) {
    this.state = { ...this.state, [key]: clamp(value) };
    // raising the narrators' level, from any slider, brings them back
    if (key === "narration" && this.state.narration > 0) this.state = { ...this.state, narrationMuted: false };
    this.commit();
  }

  setMuted(muted: boolean) {
    this.state = { ...this.state, muted };
    this.commit();
  }

  toggleMuted(): boolean {
    this.setMuted(!this.state.muted);
    return this.state.muted;
  }

  setNarrationMuted(narrationMuted: boolean) {
    this.state = { ...this.state, narrationMuted };
    this.commit();
  }

  subscribe(fn: (s: MixState) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private commit() {
    try { if (typeof localStorage !== "undefined") localStorage.setItem(KEY, JSON.stringify(this.state)); } catch { /* storage full or blocked */ }
    for (const fn of this.listeners) fn(this.state);
  }
}

export const mixer = new Mixer();

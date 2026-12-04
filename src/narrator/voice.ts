/** Speech output for narration lines: browser speechSynthesis or ElevenLabs text-to-speech. */
import { mixer } from "../scene/mixer";
import { vendorFetch } from "../net/vendorFetch";
import type { Speaker } from "./coach";

export interface VoiceSettings {
  provider: "browser" | "elevenlabs";
  /** Language of the narration text; picks the browser voice locale (default French). */
  lang?: "fr" | "en";
  volume: number;
  /** Browser voice name (substring match, case-insensitive) per speaker; empty = automatic French voice. */
  browserA: string;
  browserB: string;
  /** The AI opponent's browser voice; empty = automatic (a third, lower voice). */
  browserC?: string;
  /** ElevenLabs */
  apiKey: string;
  voiceIdA: string;
  voiceIdB: string;
  /** The AI opponent's ElevenLabs voice. */
  voiceIdC?: string;
  model: string;
}

export const ELEVENLABS_DEFAULTS = { voiceIdA: "pNInz6obpgDQGcFmaJgB", voiceIdB: "21m00Tcm4TlvDq8ikWAM", voiceIdC: "ErXwobaYiN019PkySvjV", model: "eleven_multilingual_v2" };

/** The ElevenLabs voice for a speaker, with its default when the setting is empty. */
const elevenId = (who: Speaker, s: VoiceSettings) =>
  (who === "A" ? s.voiceIdA : who === "B" ? s.voiceIdB : s.voiceIdC ?? "").trim() || (who === "A" ? ELEVENLABS_DEFAULTS.voiceIdA : who === "B" ? ELEVENLABS_DEFAULTS.voiceIdB : ELEVENLABS_DEFAULTS.voiceIdC);

let current: HTMLAudioElement | null = null;
let chain: Promise<void> = Promise.resolve();
let epoch = 0;
let speechReady = false;
let finishCurrent: (() => void) | null = null;
let sharedAudio: HTMLAudioElement | null = null;
let playbackToken = 0;
const SILENCE = "data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=";

/** Prime the same element that will play fetched speech, synchronously from a user gesture. */
export function unlockSpeechAudio() {
  if (typeof Audio === "undefined" || sharedAudio) return;
  const a = new Audio(SILENCE); sharedAudio = a;
  const attempt = a.play();
  attempt?.then(() => { if (a.src === SILENCE) { a.pause(); a.currentTime = 0; } }).catch(() => { if (sharedAudio === a) sharedAudio = null; });
}

/** Automatic speech stays quiet until the board has been set up and synchronized. */
export function setSpeechReady(ready: boolean) {
  if (speechReady && !ready) stopSpeaking();
  speechReady = ready;
}

async function playBlob(blob: Blob, volume: number): Promise<void> {
  const url = URL.createObjectURL(blob);
  const token = ++playbackToken;
  const a = sharedAudio ?? new Audio(); sharedAudio = a; current = a;
  a.src = url; a.volume = Math.max(0, Math.min(1, volume));
  try {
    await new Promise<void>((resolve, reject) => {
      finishCurrent = resolve;
      a.onended = () => resolve();
      a.onerror = () => reject(new Error("Audio playback failed"));
      const playing = a.play();
      playing?.catch(reject);
    });
  } finally {
    if (token === playbackToken && current === a) { current = null; finishCurrent = null; a.onended = null; a.onerror = null; }
    URL.revokeObjectURL(url);
  }
}

function stopSpeaking() {
  epoch++;
  playbackToken++;
  if (typeof speechSynthesis !== "undefined") speechSynthesis.cancel();
  if (current) { const done = finishCurrent; current.pause(); current = null; finishCurrent = null; done?.(); }
  chain = Promise.resolve();
}

function speakBrowser(text: string, who: Speaker, s: VoiceSettings) {
  if (typeof speechSynthesis === "undefined") return;
  const u = new SpeechSynthesisUtterance(text);
  const code = s.lang === "en" ? "en" : "fr";
  u.lang = code === "en" ? "en-US" : "fr-FR"; u.volume = s.volume;
  u.pitch = who === "A" ? 0.85 : who === "B" ? 1.25 : 0.7; u.rate = who === "A" ? 1.05 : who === "B" ? 0.98 : 0.95;
  const all = speechSynthesis.getVoices();
  const want = (who === "A" ? s.browserA : who === "B" ? s.browserB : s.browserC ?? "").trim().toLowerCase();
  const local = all.filter((v) => v.lang.startsWith(code));
  const named = want ? all.find((v) => v.name.toLowerCase().includes(want)) : undefined;
  if (named) { u.voice = named; u.lang = named.lang; }
  else if (local.length) u.voice = local[Math.min(who === "A" ? 0 : who === "B" ? 1 : 2, local.length - 1)];
  speechSynthesis.speak(u);
}

async function fetchEleven(text: string, voiceId: string, s: VoiceSettings): Promise<Blob> {
  const r = await vendorFetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voiceId)}`, {
    method: "POST",
    headers: { "xi-api-key": s.apiKey, "Content-Type": "application/json", Accept: "audio/mpeg" },
    body: JSON.stringify({ text, model_id: s.model || ELEVENLABS_DEFAULTS.model }),
  });
  if (!r.ok) throw new Error(`ElevenLabs ${r.status}`);
  return r.blob();
}

export interface ElevenVoice { id: string; name: string; category: string }

/** Voices available to this key (premade, cloned, library): proves the key works too. */
export async function fetchElevenVoices(apiKey: string, doFetch: typeof fetch = vendorFetch): Promise<ElevenVoice[]> {
  const r = await doFetch("https://api.elevenlabs.io/v1/voices", { headers: { "xi-api-key": apiKey.trim() } });
  if (!r.ok) throw new Error(`ElevenLabs ${r.status}`);
  const j = (await r.json()) as { voices?: { voice_id: string; name?: string; category?: string }[] };
  return (j.voices ?? []).map((v) => ({ id: v.voice_id, name: v.name || v.voice_id, category: v.category ?? "" }));
}

export const elevenVoiceLabel = (v: ElevenVoice) => (v.category ? `${v.name} · ${v.category}` : v.name);

/** Plays one line through ElevenLabs and resolves when it ends; rejects on any failure (no browser fallback), so a setup test can report it. */
export async function previewEleven(text: string, who: Speaker, s: VoiceSettings): Promise<void> {
  const id = elevenId(who, s);
  const blob = await fetchEleven(text, id, s);
  stopSpeaking();
  await playBlob(blob, s.volume);
}

function speakEleven(text: string, who: Speaker, s: VoiceSettings) {
  const id = elevenId(who, s);
  const my = epoch;
  const pending = fetchEleven(text, id, s); // fetch now so queued lines are ready when their turn comes
  pending.catch(() => {});
  chain = chain.then(async () => {
    try {
      const blob = await pending;
      if (my !== epoch) return;
      await playBlob(blob, s.volume);
    } catch (error) {
      if (my === epoch) console.error("ElevenLabs speech failed:", error);
    }
  });
}

/** A text-to-speech provider: each one plays a line for speaker A or B with its own settings. */
interface TtsProvider {
  id: VoiceSettings["provider"];
  /** Label shown in the "Voice engine" dropdown. */
  label: string;
  speak(text: string, who: Speaker, s: VoiceSettings): void;
}

export const BROWSER_PROVIDER: TtsProvider = {
  id: "browser",
  label: "Browser voices",
  speak: speakBrowser,
};

/** ElevenLabs speech; failures do not switch to a system voice. */
export const ELEVENLABS_PROVIDER: TtsProvider = {
  id: "elevenlabs",
  label: "ElevenLabs",
  speak: (text, who, s) => {
    speakEleven(text, who, s);
  },
};

export const TTS_PROVIDERS: TtsProvider[] = [BROWSER_PROVIDER, ELEVENLABS_PROVIDER];

export function speak(text: string, who: Speaker, s: VoiceSettings, interrupt = false) {
  if (!speechReady) return;
  if (interrupt) stopSpeaking();
  const p = ELEVENLABS_PROVIDER;
  // the mixer's narration bus (and master, and mute) scales the voice level
  p.speak(text, who, { ...s, volume: s.volume * narrationLevel() });
}

/** Narration bus gain from the global mixer: 0 when muted. */
function narrationLevel(): number {
  return mixer.gain("narration");
}

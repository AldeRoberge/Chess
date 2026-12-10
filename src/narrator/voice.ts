/** Speech output for narration lines: browser speechSynthesis or ElevenLabs text-to-speech. */
import { mixer } from "../scene/mixer";
import { vendorFetch } from "../net/vendorFetch";
import type { Speaker } from "./coach";

export interface VoiceSettings {
  provider: "browser" | "elevenlabs" | "voicestudio";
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
  studioUrl?: string;
  studioKey?: string;
  studioVoiceA?: string;
  studioVoiceB?: string;
  studioVoiceC?: string;
}

export const VOICESTUDIO_URL = "http://127.0.0.1:3900";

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
/** Re-applies the mixer level to the line being spoken. */
let applyLevel: (() => void) | null = null;
mixer.subscribe(() => applyLevel?.());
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

/** `level` is read again whenever the mixer changes, so a line already playing follows it. */
async function playBlob(blob: Blob, level: () => number): Promise<void> {
  const url = URL.createObjectURL(blob);
  const token = ++playbackToken;
  const a = sharedAudio ?? new Audio(); sharedAudio = a; current = a;
  a.src = url;
  const apply = () => { const v = Math.max(0, Math.min(1, level())); a.volume = v; a.muted = v === 0; }; // iOS ignores volume, not muted
  apply(); applyLevel = apply;
  try {
    await new Promise<void>((resolve, reject) => {
      finishCurrent = resolve;
      a.onended = () => resolve();
      a.onerror = () => reject(new Error("Audio playback failed"));
      const playing = a.play();
      playing?.catch(reject);
    });
  } finally {
    if (applyLevel === apply) applyLevel = null;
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
  u.lang = code === "en" ? "en-US" : "fr-FR"; u.volume = s.volume * narrationLevel();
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

async function fetchVoiceStudio(text: string, who: Speaker, s: VoiceSettings): Promise<Blob> {
  const base = new URL(s.studioUrl?.trim() || VOICESTUDIO_URL);
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(base.hostname);
  if (!(base.protocol === "https:" || (base.protocol === "http:" && loopback)) ||
      base.username || base.password || base.search || base.hash) {
    throw new Error("Use a VoiceStudio HTTPS URL or a local loopback HTTP URL.");
  }
  const path = base.pathname.replace(/\/+$/, "");
  base.pathname = path.replace(/\/(?:elevenlabs|v1)$/, "") + "/v1/audio/speech";
  const voice = (who === "A" ? s.studioVoiceA : who === "B" ? s.studioVoiceB : s.studioVoiceC)?.trim() || "default";
  const headers = new Headers({ "Content-Type": "application/json", Accept: "audio/wav" });
  if (s.studioKey?.trim()) headers.set("Authorization", `Bearer ${s.studioKey.trim()}`);
  const response = await fetch(base.href, {
    method: "POST", headers, redirect: "error",
    body: JSON.stringify({ input: text, model: "tts-1", voice, language: s.lang ?? "fr", response_format: "wav" }),
  }).catch(() => { throw new Error("Could not reach VoiceStudio. Check that it is running and allows this Chess app origin."); });
  if (!response.ok) {
    const error = await response.json().catch(() => null);
    const detail = error?.detail?.message ?? error?.detail;
    throw new Error(`VoiceStudio ${response.status}${typeof detail === "string" ? `: ${detail}` : ""}`);
  }
  const audio = await response.blob();
  if (!audio.size || !audio.type.startsWith("audio/")) throw new Error("VoiceStudio returned no playable audio.");
  return audio;
}

export async function previewVoiceStudio(text: string, who: Speaker, s: VoiceSettings): Promise<void> {
  const blob = await fetchVoiceStudio(text, who, s);
  stopSpeaking();
  await playBlob(blob, () => s.volume);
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
  await playBlob(blob, () => s.volume);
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
      await playBlob(blob, () => s.volume * narrationLevel());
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

export const VOICESTUDIO_PROVIDER: TtsProvider = {
  id: "voicestudio",
  label: "VoiceStudio",
  speak(text, who, settings) {
    const generation = epoch;
    chain = chain.then(async () => {
      if (generation !== epoch) return;
      try {
        const blob = await fetchVoiceStudio(text, who, settings);
        if (generation === epoch) await playBlob(blob, () => settings.volume * narrationLevel());
      } catch (error) {
        if (generation === epoch) console.error("VoiceStudio speech failed:", error);
      }
    });
  },
};

export function speak(text: string, who: Speaker, s: VoiceSettings, interrupt = false) {
  if (!speechReady) return;
  if (interrupt) stopSpeaking();
  if (narrationLevel() === 0) return; // muted: do not pay for speech nobody hears
  const p = s.provider === "voicestudio" ? VOICESTUDIO_PROVIDER : ELEVENLABS_PROVIDER;
  p.speak(text, who, s);
}

/** Narration bus gain from the global mixer: 0 when muted. */
function narrationLevel(): number {
  return mixer.gain("narration");
}

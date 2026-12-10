import { afterEach, describe, expect, it, vi } from "vitest";
import { previewVoiceStudio, setSpeechReady, speak, unlockSpeechAudio, type VoiceSettings } from "./voice";
import { mixer } from "../scene/mixer";
import { vendorFetch } from "../net/vendorFetch";

vi.mock("../net/vendorFetch", () => ({ vendorFetch: vi.fn() }));
const settings: VoiceSettings = { provider: "elevenlabs", volume: 1, browserA: "", browserB: "", apiKey: "key", voiceIdA: "voice-a", voiceIdB: "voice-b", model: "" };

describe("ElevenLabs speech", () => {
  afterEach(() => { setSpeechReady(false); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  it("waits for readiness and plays fetched audio through the unlocked element", async () => {
    const sounds: { src: string; volume: number; muted: boolean; onended: (() => void) | null; onerror: (() => void) | null; play: ReturnType<typeof vi.fn>; pause: ReturnType<typeof vi.fn> }[] = [];
    class AudioStub {
      src = ""; volume = 1; muted = false; currentTime = 0; onended = null; onerror = null;
      play = vi.fn(() => Promise.resolve()); pause = vi.fn();
      constructor(src = "") { this.src = src; sounds.push(this); }
    }
    vi.stubGlobal("Audio", AudioStub);
    vi.stubGlobal("URL", { createObjectURL: vi.fn(() => "blob:voice"), revokeObjectURL: vi.fn() });
    vi.mocked(vendorFetch).mockResolvedValue({ ok: true, blob: async () => new Blob(["audio"]) } as Response);
    setSpeechReady(false); speak("too early", "A", settings);
    expect(vendorFetch).not.toHaveBeenCalled();
    unlockSpeechAudio(); await Promise.resolve();
    setSpeechReady(true); speak("Bonjour", "A", settings);
    await vi.waitFor(() => expect(sounds[0].src).toBe("blob:voice"));
    expect(sounds).toHaveLength(1);
    expect(sounds[0].play).toHaveBeenCalledTimes(2);
    mixer.set("narration", 0.4); expect(sounds[0].volume).toBeCloseTo(0.4); // the line being spoken follows the slider
    mixer.setNarrationMuted(true); expect(sounds[0].muted).toBe(true);
    speak("muted", "A", settings); expect(vendorFetch).toHaveBeenCalledTimes(1);
    mixer.setNarrationMuted(false); expect(sounds[0].muted).toBe(false);
    setSpeechReady(false);
    expect(sounds[0].pause).toHaveBeenCalled();
    speak("during calibration", "A", settings);
    expect(vendorFetch).toHaveBeenCalledTimes(1);
  });
});

it("sends VoiceStudio the selected profile and reports an upstream error", async () => {
  const fetch = vi.fn(async (_url: string, _init: RequestInit) =>
    Response.json({ detail: { message: "Voice profile not found" } }, { status: 404 }));
  vi.stubGlobal("fetch", fetch);
  try {
    await expect(previewVoiceStudio("Hello", "B", {
      ...settings, provider: "voicestudio", lang: "en", studioKey: "local-key", studioVoiceB: "my voice",
    })).rejects.toThrow("VoiceStudio 404: Voice profile not found");
    const [[url, init]] = fetch.mock.calls;
    expect(url).toBe("http://127.0.0.1:3900/v1/audio/speech");
    expect(new Headers(init.headers).get("Authorization")).toBe("Bearer local-key");
    expect(JSON.parse(String(init.body))).toMatchObject({ input: "Hello", voice: "my voice", language: "en", response_format: "wav" });
  } finally {
    vi.unstubAllGlobals();
  }
});


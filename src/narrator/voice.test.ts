import { afterEach, describe, expect, it, vi } from "vitest";
import { setSpeechReady, speak, unlockSpeechAudio, type VoiceSettings } from "./voice";
import { vendorFetch } from "../net/vendorFetch";

vi.mock("../net/vendorFetch", () => ({ vendorFetch: vi.fn() }));
const settings: VoiceSettings = { provider: "elevenlabs", volume: 1, browserA: "", browserB: "", apiKey: "key", voiceIdA: "voice-a", voiceIdB: "voice-b", model: "" };

describe("ElevenLabs speech", () => {
  afterEach(() => { setSpeechReady(false); vi.restoreAllMocks(); vi.unstubAllGlobals(); });
  it("waits for readiness and plays fetched audio through the unlocked element", async () => {
    const sounds: { src: string; volume: number; onended: (() => void) | null; onerror: (() => void) | null; play: ReturnType<typeof vi.fn>; pause: ReturnType<typeof vi.fn> }[] = [];
    class AudioStub {
      src = ""; volume = 1; currentTime = 0; onended = null; onerror = null;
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
    setSpeechReady(false);
    expect(sounds[0].pause).toHaveBeenCalled();
    speak("during calibration", "A", settings);
    expect(vendorFetch).toHaveBeenCalledTimes(1);
  });
});


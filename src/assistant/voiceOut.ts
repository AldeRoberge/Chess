import { speak } from "../narrator/voice";
import { loadSetup, setupVoiceSettings } from "../setup/config";
import { plainSpeech } from "./guide";

/** Speaks one assistant line with the voice chosen in Setup. */
export function speakAssistant(text: string) {
  const said = plainSpeech(text);
  if (!said) return;
  speak(said, "A", setupVoiceSettings(loadSetup(), "en"), true);
}

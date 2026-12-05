import { ViewCnn, type ViewCnnJson } from "./viewCnn";

let loaded: ViewCnn | null = null;
let typed: Promise<ViewCnn> | null = null;
const files = import.meta.glob("./*ViewCnn.weights.json");

export const hasTypedViewCnn = !!files["./typedViewCnn.weights.json"];

/** Prefer the piece-type model when its weights are installed. */
export function loadMaskedBoardCnn(): Promise<ViewCnn> {
  return hasTypedViewCnn ? loadTypedViewCnn() : loadViewCnn();
}

export function loadTypedViewCnn(): Promise<ViewCnn> {
  const load = files["./typedViewCnn.weights.json"];
  if (!load) return Promise.reject(new Error("Perspective piece reader weights are missing."));
  return typed ??= load().then((module) => {
    const model = new ViewCnn((module as { default: ViewCnnJson }).default);
    if (model.classes !== 13) throw new Error("Perspective piece reader requires 13 classes.");
    return model;
  }).catch((error: unknown) => {
    typed = null;
    throw error;
  });
}
/** Loads the trained masked-view reader (split into its own chunk). */
export async function loadViewCnn(): Promise<ViewCnn> {
  if (loaded) return loaded;
  // import.meta.glob (unlike a plain import) builds even before `ml/train_view.py` has written the weights file.
  const files = import.meta.glob("./viewCnn.weights.json");
  const load = files["./viewCnn.weights.json"];
  if (!load) throw new Error("viewCnn.weights.json not found: run ml/train_view.py");
  const json = ((await load()) as { default: unknown }).default as ViewCnnJson;
  return (loaded = new ViewCnn(json));
}

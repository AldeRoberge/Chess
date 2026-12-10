/** Tiny stroke icons (24x24, currentColor). Static strings, never user input, so safe for innerHTML. */
const P: Record<string, string> = {
  wand: '<path d="m3 18 12-12 3 3L6 21zM12 9l3 3M5 3v4M3 5h4M18 2v4M16 4h4"/>',
  send: '<path d="M4 12 20 4l-5 16-3-7z"/><path d="m12 13 8-9"/>',
  stop: '<rect x="6" y="6" width="12" height="12" rx="2"/>',
  assistant: '<path d="M12 3l1.8 4.7L18.5 9.5l-4.7 1.8L12 16l-1.8-4.7L5.5 9.5l4.7-1.8z"/><path d="M18 15l.8 2.2L21 18l-2.2.8L18 21l-.8-2.2L15 18l2.2-.8z"/>',
  copy: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/>',
  undo: '<path d="M9 14 4 9l5-5"/><path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>',
  redo: '<path d="m15 14 5-5-5-5"/><path d="M20 9H9.5a5.5 5.5 0 0 0 0 11H13"/>',
  search: '<circle cx="11" cy="11" r="6"/><path d="m20 20-4.5-4.5"/>',
  expand: '<path d="M14 4h6v6M10 20H4v-6M20 4l-7 7M4 20l7-7"/>',
  collapse: '<path d="M20 10h-6V4M4 14h6v6M14 10l7-7M3 21l7-7"/>',
  unlink: '<path d="M9.5 14.5 7 17a3.5 3.5 0 0 1-5-5l2.5-2.5M14.5 9.5 17 7a3.5 3.5 0 0 1 5 5l-2.5 2.5M8 8 5 5M16 16l3 3M9 15l6-6"/>',
  selectall: '<rect x="4" y="4" width="16" height="16" rx="2" stroke-dasharray="3 3"/><path d="m8.5 12 2.5 2.5 4.5-5"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M18.4 5.6 17 7M7 17l-1.4 1.4"/>',
  grid: '<path d="M4 4h16v16H4zM4 9.3h16M4 14.6h16M9.3 4v16M14.6 4v16"/>',
  duplicate: '<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M4 16V6a2 2 0 0 1 2-2h10M14 11v6M11 14h6"/>',
  frame: '<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 15 5-4 4 3 3-2 6 4"/>',
  bypass: '<path d="M4 12h5M15 12h5M9 12a3 3 0 0 1 6 0"/><path d="M9 12v4h6v-4" stroke-dasharray="2 2"/>',
  table: '<rect x="3" y="3" width="18" height="18" rx="2"/><path d="M3 9h18M3 15h18M9 3v18M15 3v18"/>',
  world: '<path d="M12 3 3 7.5v9L12 21l9-4.5v-9z"/><path d="M3 7.5 12 12l9-4.5M12 12v9"/>',
  log: '<path d="M4 6h16M4 12h16M4 18h10"/>',
  perf: '<path d="M3 20h18M5 20v-6h3v6M10.5 20V9h3v11M16 20V4h3v16"/>',
  setup: '<path d="M4 7h10M18 7h2M4 17h2M10 17h10"/><circle cx="16" cy="7" r="2"/><circle cx="8" cy="17" r="2"/>',
  // board corners: a small board frame with the corner square marked (a8 top-left, h8 top-right, h1 bottom-right, a1 bottom-left, from white's side)
  "corner-tl": '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="7.5" cy="7.5" r="2.5" fill="currentColor" stroke="none"/>',
  "corner-tr": '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="16.5" cy="7.5" r="2.5" fill="currentColor" stroke="none"/>',
  "corner-br": '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="16.5" cy="16.5" r="2.5" fill="currentColor" stroke="none"/>',
  "corner-bl": '<rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="7.5" cy="16.5" r="2.5" fill="currentColor" stroke="none"/>',
  camera: '<path d="M4 8h3l2-3h6l2 3h3v11H4z"/><circle cx="12" cy="13" r="3.5"/>',
  board: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/><circle cx="12" cy="12" r="2"/>',
  scene: '<path d="M7 17a4 4 0 0 1 .5-8A5.5 5.5 0 0 1 18 10.5a3.3 3.3 0 0 1-.5 6.5z"/><path d="M9 20l1-2M13 20l1-2"/>',
  voice: '<rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/>',
  opponent: '<circle cx="12" cy="8" r="4"/><path d="M4 21a8 8 0 0 1 16 0"/>',
  room: '<path d="M4 20V9l8-5 8 5v11z"/><path d="M10 20v-6h4v6"/>',
  launch: '<path d="M8 5v14l11-7z"/>',
  briefing: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  sound: '<path d="M4 10v4h4l5 4V6l-5 4z"/><path d="M16.5 9a4 4 0 0 1 0 6M19 6.5a8 8 0 0 1 0 11"/>',
  soundOff: '<path d="M4 10v4h4l5 4V6l-5 4z"/><path d="m16.5 9.5 5 5M21.5 9.5l-5 5"/>',
  open: '<path d="M3 19V6a1 1 0 0 1 1-1h5l2 2.5h8a1 1 0 0 1 1 1V10"/><path d="M3 19l2.6-8.2a1 1 0 0 1 .95-.7H22l-2.7 8.4a1 1 0 0 1-.95.7z"/>',
  save: '<path d="M5 4h11l3 3v13H5z"/><path d="M8 4v5h7V4M8 20v-6h8v6"/>',
  export: '<path d="M12 4v11M8 11l4 4 4-4M5 20h14"/>',
  down: '<path d="M12 5v14M6 13l6 6 6-6"/>',
  up: '<path d="M12 19V5M6 11l6-6 6 6"/>',
  home: '<path d="M3 11.5 12 4l9 7.5"/><path d="M5.5 10v10h13V10"/><path d="M10 20v-5.5h4V20"/>',
  tools: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94z"/>',
  pause: '<rect x="6" y="5" width="4" height="14" rx="1"/><rect x="14" y="5" width="4" height="14" rx="1"/>',
  phone: '<rect x="7" y="2.5" width="10" height="19" rx="2.5"/><path d="M11 18.5h2"/>',
  first: '<path d="M6 5v14"/><path d="M18 6.5v11L9 12z"/>',
  last: '<path d="M18 5v14"/><path d="M6 6.5v11L15 12z"/>',
  prev: '<path d="M15 5l-7 7 7 7"/>',
  next: '<path d="M9 5l7 7-7 7"/>',
  flip: '<path d="M7 4v14M7 18l-3-3M7 18l3-3"/><path d="M17 20V6M17 6l-3 3M17 6l3 3"/>',
  live: '<circle cx="12" cy="12" r="2.2"/><path d="M7.8 7.8a6 6 0 0 0 0 8.4M16.2 7.8a6 6 0 0 1 0 8.4M4.9 4.9a10 10 0 0 0 0 14.2M19.1 4.9a10 10 0 0 1 0 14.2"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/>',
  flag: '<path d="M5 21V4"/><path d="M5 4h11l-1.8 4L16 12H5"/>',
  popout: '<path d="M14 4h6v6"/><path d="M20 4l-9 9"/><path d="M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
  target: '<circle cx="12" cy="12" r="7.5"/><circle cx="12" cy="12" r="2.5"/><path d="M12 2.5v3M12 18.5v3M2.5 12h3M18.5 12h3"/>',
  gauge: '<path d="M4.5 18a8.5 8.5 0 1 1 15 0"/><path d="M12 14l4-5"/><circle cx="12" cy="14" r="1.2"/>',
  contrast: '<circle cx="12" cy="12" r="9"/><path d="M12 3a9 9 0 0 1 0 18z" fill="currentColor"/>',
  arrow: '<path d="M5 12h14M13 6l6 6-6 6"/>',
  back: '<path d="M19 12H5M11 6l-6 6 6 6"/>',
  check: '<path d="M5 12.5 10 17.5 19 7"/>',
  warn: '<path d="M12 6v7M12 17.5v.5"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  play: '<path d="M8 5v14l11-7z"/>',
  trash: '<path d="M4 7h16M9 7V4.5h6V7M6.5 7l1 13h9l1-13M10 11v5M14 11v5"/>',
  scan: '<path d="M4 9V4h5M15 4h5v5M20 15v5h-5M9 20H4v-5"/><path d="M4 12h16"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  refresh: '<path d="M19 8A8 8 0 0 0 5.5 7M5 4v3.5h3.5M5 16a8 8 0 0 0 13.5 1M19 20v-3.5h-3.5"/>',
  bolt: '<path d="M13 3 5 13.5h6L10 21l8-10.5h-6z"/>',
  chevron: '<path d="M9 6l6 6-6 6"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18"/>',
  eye: '<path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  layers: '<path d="m12 3 9 5-9 5-9-5z"/><path d="m3 12.5 9 5 9-5M3 16.5l9 5 9-5"/>',
  wave: '<path d="M3 12h3l2-6 4 12 3-9 2 3h4"/>',
  cube: '<path d="M12 3 4 7.5v9L12 21l8-4.5v-9z"/><path d="M4 7.5 12 12l8-4.5M12 12v9"/>',
  pawn: '<circle cx="12" cy="7" r="3"/><path d="M10 11h4M10.5 11c0 3-2.5 4-2.5 9h8c0-5-2.5-6-2.5-9M6.5 20h11"/>',
  rook: '<path d="M6 20h12M7.5 20l1-9h7l1 9M8.5 11 8 7.5h8L15.5 11M8 7.5V4h2v2h4V4h2v3.5"/>',
  bishop: '<path d="M7 20h10M9 20c0-2 1-4 1.5-6h3c.5 2 1.5 4 1.5 6M12 4c-3 2.5-4 6-1.5 10h3C16 10 15 6.5 12 4z"/><path d="M12 7v3M10.5 8.5h3"/>',
  queen: '<path d="M6 20h12M7 20 5.5 9l4 3.5L12 6l2.5 6.5 4-3.5L17 20z"/><circle cx="5.5" cy="7.5" r="1"/><circle cx="12" cy="4" r="1"/><circle cx="18.5" cy="7.5" r="1"/>',
  king: '<path d="M6 20h12M7.5 20 6.5 14c0-2 2-3.5 5.5-3.5s5.5 1.5 5.5 3.5L16.5 20zM12 10.5V3.5M9.5 6h5"/>',
  knight: '<path d="M7 20h11M8 20c0-4 1-5 2-7-2 0-4 1-5 3 0-4 3-8 7-9l1-3 2 2c2 1 3 4 3 7 0 3-1 5-1 7"/><circle cx="13.5" cy="8.5" r=".6"/>',
  brain: '<path d="M9 4a3 3 0 0 0-3 3 3 3 0 0 0-2 5 3 3 0 0 0 2 4 3 3 0 0 0 6 1V5a2 2 0 0 0-3-1zM15 4a3 3 0 0 1 3 3 3 3 0 0 1 2 5 3 3 0 0 1-2 4 3 3 0 0 1-6 1"/>',
  film: '<rect x="4" y="4" width="16" height="16" rx="2"/><path d="M8 4v16M16 4v16M4 9h4M4 15h4M16 9h4M16 15h4"/>',
  people: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20a6 6 0 0 1 12 0M16 5a3 3 0 0 1 0 6M18 14a6 6 0 0 1 3 6"/>',
  fuse: '<circle cx="8" cy="12" r="5"/><circle cx="16" cy="12" r="5"/>',
  lamp: '<path d="M9 18h6M10 21h4M12 3a6 6 0 0 0-3.5 10.9c.4.3.5.7.5 1.1h6c0-.4.1-.8.5-1.1A6 6 0 0 0 12 3z"/>',
  chat: '<path d="M4 5h16v11H9l-5 4z"/><path d="M8 9.5h8M8 12.5h5"/>',
  clock: '<circle cx="12" cy="13" r="7.5"/><path d="M12 9v4.5l3 1.8M9 3h6M12 3v2"/>',
  walk: '<circle cx="13" cy="4.5" r="2"/><path d="m10 21 2-6-3-3 2-5 4 2 3 1M12 15l3 2 1 4M8.5 11 6 13"/>',
  sliders: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  gear: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1.08-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1.08 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',
  toggle: '<rect x="3" y="7" width="18" height="10" rx="5"/><circle cx="16" cy="12" r="2.5"/>',
  list: '<path d="M9 6h11M9 12h11M9 18h11M4.5 6h.5M4.5 12h.5M4.5 18h.5"/>',
  text: '<path d="M5 7V5h14v2M12 5v14M9 19h6"/>',
  hand: '<path d="M8 12V6a1.5 1.5 0 0 1 3 0v5M11 11V4.5a1.5 1.5 0 0 1 3 0V11M14 11V6a1.5 1.5 0 0 1 3 0v8a6 6 0 0 1-6 6h-1a5 5 0 0 1-4-2l-2.5-4a1.5 1.5 0 0 1 2.5-1.5L8 14"/>',
  key: '<circle cx="8" cy="15" r="4"/><path d="m11 12 8-8M16 7l3 3M14 9l2 2"/>',
  palette: '<path d="M12 3a9 9 0 0 0 0 18c1.5 0 2-1 1.5-2-.6-1.2.2-2.5 1.6-2.5H18a3 3 0 0 0 3-3A9 9 0 0 0 12 3z"/><circle cx="8" cy="11" r=".8"/><circle cx="12" cy="7.5" r=".8"/><circle cx="16" cy="11" r=".8"/>',
  step: '<path d="M3 17h5V7h5v10h5M18 17h3"/>',
  scale: '<path d="M12 4v16M6 20h12M5 8h14M5 8l-2.5 6a3 3 0 0 0 5 0zM19 8l-2.5 6a3 3 0 0 0 5 0z"/>',
  webcam: '<circle cx="12" cy="9" r="6"/><circle cx="12" cy="9" r="2.2"/><path d="M8 21h8M12 15v6"/>',
  vcam: '<path d="M3 8h12v8H3zM15 11l6-3v8l-6-3"/><path d="M6 5.5 9 4l3 1.5"/>',
  projector: '<rect x="3" y="8" width="14" height="8" rx="2"/><circle cx="10" cy="12" r="2"/><path d="M20 9l1.5-1M20 12h2M20 15l1.5 1M7 19v-3M13 19v-3"/>',
  speaker: '<rect x="5" y="3" width="14" height="18" rx="2"/><circle cx="12" cy="14.5" r="3.2"/><circle cx="12" cy="7" r="1"/>',
};

const PARAM_ICON: Record<string, string> = {
  memory: "layers", hysteresis: "step", settleMs: "clock", dwellMs: "clock", introMs: "clock", outroMs: "clock", pauseMs: "clock", staleMs: "clock", poll: "clock",
  flagHour: "clock", lowSec: "clock", critSec: "clock", holdOnHand: "hand", handMotion: "hand", virtualHand: "hand", fps: "perf", threshold: "sliders", weight: "scale",
  confirm: "check", maxCost: "bolt", gain: "bolt", noise: "spark", gradient: "wave", shadows: "cube", volume: "sound", audio: "sound",
  enabled: "toggle", online: "toggle", play: "play", start: "play", reset: "refresh", resync: "refresh", autoCal: "scan", learn: "brain", corners: "board",
  cam: "camera", cam1: "camera", cam2: "camera", cam3: "camera", device: "camera", channel: "camera", seat: "opponent", seated: "opponent", username: "opponent",
  color: "palette", promotion: "knight", preset: "spark", presetElo: "spark", scenario: "film", voices: "voice", nameA: "voice", nameB: "voice",
  browserA: "voice", browserB: "voice", voiceIdA: "voice", voiceIdB: "voice", provider: "brain", model: "brain", aiModel: "brain", aiKey: "key", apiKey: "key",
  hour: "clock", rain: "scene", snow: "scene", thunder: "bolt", scene: "scene", dmx: "lamp", dmxUrl: "lamp", universe: "lamp", rules: "list",
  show: "eye", showCert: "eye", minConf: "check", mode: "list", kind: "list", gameUrl: "export", pgn: "log", control: "clock", whiteBox: "board", blackBox: "board",
};
const KIND_ICON: Record<string, string> = { number: "sliders", bool: "toggle", select: "list", text: "text" };
export const paramIcon = (id: string, kind: string, size = 13): string => icon(PARAM_ICON[id] ?? KIND_ICON[kind] ?? "sliders", size);

/** Icon per node type, falling back to its category. */
const NODE_ICON: Record<string, string> = {
  "source.webcam": "webcam", "source.synthetic": "vcam",
  "vision.boardReader": "eye", "vision.clean": "sun", "vision.flatten": "grid", "vision.brightness": "contrast", "vision.neuralBoard": "brain", "vision.neuralSquares": "brain", "vision.blend": "fuse", "vision.observe": "eye", "vision.fuse": "fuse", "vision.stabilize": "wave",
  "game.tracker": "board", "game.engine": "knight", "game.analysis": "brain", "game.chesscom": "knight",
  "narration.narrator": "chat", "narration.ai": "brain", "narration.speech": "voice",
  "scene.cues": "lamp", "scene.output": "speaker",
  "tracking.pose": "people", "sim.pose": "walk", "sim.person": "opponent", "sim.scenario": "film", "sim.player": "opponent", "sim.desktop": "hand", "world.virtual": "cube",
  "experience.director": "spark", "clock.reader": "clock", "clock.overlay": "projector", "projection.players": "projector",
};
const CAT_ICON: Record<string, string> = { Source: "camera", Vision: "eye", Game: "knight", Narration: "chat", Scene: "lamp", Output: "sound", Tracking: "people", Experience: "spark", Effects: "spark" };
export const nodeIcon = (type: string, category: string, size = 16): string => icon(NODE_ICON[type] ?? CAT_ICON[category] ?? "spark", size);

/** Icon per port type, shown inside each node input/output pin. */
const PORT_ICON: Record<string, string> = {
  analysis: "brain",
  frame: "frame", flat: "grid", view: "scan", reading: "eye", obs: "eye", board: "board", game: "knight", pointer: "hand", pose: "people", seat: "opponent", event: "bolt",
  text: "text", scene: "scene", clock: "clock", world: "cube", player: "pawn", action: "play", fx: "spark", any: "fuse",
};
export const portIcon = (type: string, size = 10): string => icon(PORT_ICON[type] ?? "fuse", size);

/** Raw inner SVG (24x24 stroke paths) of a known icon, for composing larger drawings such as spinners. */
export const glyph = (name: string): string => P[name];

/**
 * Puts an icon in front of a button's text. The text moves into a span so it can change later (see setLabel) without losing the icon,
 * and the button's textContent stays just the label: the icon is decoration and says nothing to a screen reader.
 */
export function withIcon<T extends HTMLElement>(b: T, name: string, size = 16): T {
  const text = b.textContent ?? "";
  b.classList.add("has-ic");
  b.innerHTML = `${icon(name, size)}${text ? `<span class="lbl">${text.replace(/[&<>]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;" })[c]!)}</span>` : ""}`;
  return b;
}

/** Icons for the buttons in dialogs, by their label, so the same action looks the same wherever it appears. */
export const BUTTON_ICON: Record<string, string> = {
  Dismiss: "x", Close: "x", "Copy address": "copy", "Open backups": "layers", "Back up now": "save", "Import file…": "open", "Export file": "export",
  Restore: "undo", Delete: "trash", Start: "play", Load: "open", "Open workflow file…": "open", "Generate workflow": "spark", Revise: "refresh",
  "Apply workflow": "check", "Start over": "undo", "Play now": "play",
};

/** Changes a button's text, keeping its icon. */
/** Marks a button as a toggle and sets its state: aria-pressed drives the shared switch look (see `[aria-pressed]` in style.css). */
export function setPressed(b: HTMLElement, on: boolean) { b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); }
export function setLabel(b: HTMLElement, text: string) { const l = b.querySelector(".lbl"); if (l) l.textContent = text; else b.textContent = text; }

export const icon = (name: string, size = 16): string =>
  `<svg class="ic" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${P[name] ?? P.spark}</svg>`;

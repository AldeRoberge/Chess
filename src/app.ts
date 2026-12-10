import { setSpeechReady, unlockSpeechAudio } from "./narrator/voice";
import { calibrationRuntime } from "./vision/calibration";
import { Calibrate, renderCalibration } from "./ui/calibrate";
import "./style.css";
import { chipIcons, chipTone } from "./ui/chipIcons";
import { installContextMenus, joinGroups, registerContextMenu, type CtxItem } from "./ui/contextMenu";
import { chipMenuAttrs, installChipMenus } from "./ui/chipMenus";
import { cameraMenu, cameraPermission, quickDevices } from "./ui/menus/cameraMenu";
import { renderItems } from "./ui/menus/viewMenu";
import { appMenu } from "./ui/menus/appMenu";
import "./ui/setup-wizard.css";
import "./ui/theme.css";
import "./ui/tooltip.css";
import "@fontsource/chakra-petch/400.css";
import "@fontsource/chakra-petch/500.css";
import "@fontsource/chakra-petch/600.css";
import "@fontsource/chakra-petch/700.css";
import "@fontsource/ibm-plex-mono/400.css";
import "@fontsource/ibm-plex-mono/500.css";
import { bus } from "./core/bus";
import { Graph } from "./core/graph";
import { createRegistry } from "./plugins";
import { startAudio } from "./plugins/scene";
import { startFxAudio } from "./plugins/fx";
import { AudioEngine } from "./scene/audio";
import { initialSceneState } from "./scene/types";
import { mixer, type Bus, type MixState } from "./scene/mixer";
import { speakLine } from "./plugins/narration";
import { buildGraphFromConfig, clearSetup, defaultSetup, loadSetup, saveSetup, withDefaults, type SetupConfig } from "./setup/config";
import { listCameras, openCamera, openStream, type CameraDevice } from "./setup/devices";
import { detectEnv } from "./setup/system";
import { Sfx } from "./ui/sfx";
import { openChannel } from "./ui/channel";
import { SetupWizard } from "./ui/wizard";
import { NodeEditor } from "./ui/editor";
import { alignAllBoards } from "./ui/alignAll";
import { AlignProgressPanel } from "./ui/alignProgress";
import { migrateCameraBot } from "./workflows/cameraBot";
import { splitBoardReaders } from "./workflows/splitReader";
import { buildModularBot, withModularAnalysis } from "./workflows/modular";
import { withDefaultProjection } from "./workflows/projection";
import { alignConcurrency } from "./ui/autoAlign";
import { editorTips } from "./ui/editorTips";
import { installTooltips } from "./ui/tooltip";
import { clearPrefs, loadPrefs, patchPrefs } from "./setup/prefs";
import { loadServerKeys } from "./net/vendorFetch";
import { History } from "./core/history";
import { addBackup, ago, beatSession, closeSession, deleteBackup, listBackups, openSession, type Backup } from "./setup/backups";
import { CE_EXTENSION, ceFileName, parseCe, serializeCe } from "./setup/ceFile";
import { notify, openBackupPanel } from "./ui/recovery";
import { virtualTable } from "./sim/virtualTable";
import { RemoteHost, applyRemoteCommand, playMode, snapshot } from "./remote/host";
import { drawFrame } from "./plugins/shared";
import type { GrayFrame } from "./vision/types";
import { openAiWizard, openWorkflowPanel } from "./ui/workflows";
import { openPlayNow } from "./ui/playNow";
import { KNIGHT_SVG } from "./ui/brandIcon";
import { LogPanel, TablePanel, WorldPanel } from "./ui/panels";
import { PerfPanel } from "./ui/perfPanel";
import { speakAssistant } from "./assistant/voiceOut";
import { AssistantPanel } from "./ui/assistantPanel";
import { createAppHost } from "./assistant/appHost";
import { profiler } from "./core/profiler";
import { onViewSettings, setQuality, setRender, viewSettings } from "./ui/viewSettings";
import { CalibrationOverlay } from "./ui/calibrationOverlay";
import { AppSearch, domSearchEntries, type SearchHit } from "./ui/search";
import { settingSearchEntries } from "./ui/wizardSteps";
import "./ui/perf.css";
import type { GraphJSON } from "./core/types";
import { STEPS } from "./ui/wizardSteps";
import { boardSeedForCamera } from "./mapping/boardSeed";
import { icon, withIcon, setPressed } from "./ui/icons";
import { BUILD, buildBadge, ciBadge, latestCi, type CiRun } from "./setup/buildInfo";
import { appMode, appTheme, onAppTheme, setAppMode, setAppTheme, type ModePref } from "./ui/appTheme";
import { initMenuBar, menuBarHtml, setChecked } from "./ui/menubar";
import { installJoinBadge } from "./ui/joinBadge";
import { PAGES, formatRoute, parseRoute, routeTitle, sameRoute, type Route } from "./ui/route";
import { cameraChoices, cameraChoiceValue, cameraProblem, setWebcamDevice, webcamAt } from "./ui/inputCamera";
import { openContextMenu } from "./ui/contextMenu";

interface Boot { graph: Graph; editor: NodeEditor; go(r: Route): void; route(): Route; step(now: number): void; start(): void; openWizard(): void; wizard: () => SetupWizard | null }

/** Builds the whole app into `root`. Nothing runs until `start()` (rAF loop) or `step()` (tests). */
export function boot(root: HTMLElement): Boot {
  const registry = createRegistry();
  const graph = new Graph(registry);
  const defaultScene = initialSceneState();
  const KEY = "cx.graph.v1";
  const crashed = openSession();
  let recovered: Backup | null = null;
  let workflowUpgraded = false;
  const restoreGraph = (saved: GraphJSON) => {
    const migrated = migrateCameraBot(saved);
    const upgraded = withModularAnalysis(withDefaultProjection(migrated));
    graph.load(upgraded);
    workflowUpgraded = upgraded !== migrated;
  };
  let savedRaw: string | null = null; try { savedRaw = localStorage.getItem(KEY); } catch { /* storage blocked */ }
  try { if (savedRaw) restoreGraph(JSON.parse(savedRaw) as GraphJSON); } catch {
    // Unreadable save: keep a copy for forensics, then fall back to the newest backup.
    try { localStorage.setItem("cx.graph.corrupt.v1", savedRaw ?? ""); } catch { /* storage full */ }
    for (const id of [...graph.nodes.keys()]) graph.removeNode(id);
    recovered = listBackups()[0] ?? null;
    if (recovered) try { restoreGraph(recovered.graph); } catch { recovered = null; for (const id of [...graph.nodes.keys()]) graph.removeNode(id); }
  }
  void loadServerKeys(); // which API keys the site worker holds (see worker/index.ts)
  let setup = loadSetup();
  if (!graph.nodes.size) {
    if (!setup && !loadPrefs().draft) {
      // First run: skip the guided setup and start on the modular detection demo (one webcam, against Stockfish). Setup stays reachable from the top bar.
      // From then on the open workflow is autosaved and restored on reload.
      const r = buildModularBot(null);
      graph.load(r.graph); saveSetup(r.setup); setup = r.setup;
    } else buildGraphFromConfig(graph, setup ?? defaultSetup());
  }
  /** The serialised patch last written to KEY by this tab. Equal text is not written again; another tab's write clears it (see the storage listener). */
  let lastWritten: string | null = null;
  const saveRaw = (raw: string) => { if (raw === lastWritten) return; try { localStorage.setItem(KEY, raw); lastWritten = raw; } catch { /* quota */ } };
  window.addEventListener("storage", (e) => { if (e.key === KEY || e.key === null) lastWritten = null; });
  const save = (json: GraphJSON = graph.toJSON()) => saveRaw(JSON.stringify(json));
  if (workflowUpgraded) save();
  const edits = new History<GraphJSON>(graph.toJSON());
  let dirty = false;
  const sig = () => `${graph.nodes.size}:${graph.edges.length}:${graph.groups.length}`;
  /** Undo / redo chips on the bar: static buttons, repainted only when their numbers change, so a click is never lost to a redraw. */
  let histKey = "";
  const syncHistChips = () => {
    const key = `${edits.undoCount}|${edits.redoCount}`;
    if (key === histKey) return;
    document.getElementById("hist")!.hidden = !edits.canUndo && !edits.canRedo;
    histKey = key;
    for (const [id, n, on, kind] of [["hudundo", edits.undoCount, edits.canUndo, "undo"], ["hudredo", edits.redoCount, edits.canRedo, "redo"]] as const) {
      const b = document.getElementById(id) as HTMLButtonElement | null;
      if (!b) continue;
      b.innerHTML = `${kind === "undo" ? chipIcons.undo(n) : chipIcons.redo(n)}${n}`;
      b.disabled = !on; b.classList.toggle("on", on);
      b.dataset.tipRows = kind === "undo" ? `Undo steps:${n}|Limit:100` : `Redo steps:${n}`;
      b.dataset.tipBody = kind === "undo" ? "Steps you can go back (Ctrl+Z). Oldest are dropped after 100." : "Steps you undid and can bring back (Ctrl+Y). Any new edit clears them.";
    }
  };
  const syncUndo = () => { for (const [id, ok] of [["undo", edits.canUndo], ["redo", edits.canRedo]] as const) { const b = document.getElementById(id) as HTMLButtonElement | null; if (b) b.disabled = !ok; } syncHistChips(); };
  const kb = (chars: number) => chars < 1024 * 100 ? `${(chars / 1024).toFixed(1)} KB` : chars < 1024 * 1024 * 10 ? `${(chars / 1048576).toFixed(2)} MB` : `${(chars / 1048576).toFixed(1)} MB`;
  /** Top-bar chips: action count, undo / redo depth, workflow size, history memory, browser storage and heap. */
  let stored = 0, storedAt = 0;
  /** Each chip with its health tone (" g", " y", " o", " r" or "" when it has none). */
  type Hud = { html: string; tone: string; /** Plain words for the status pill when this reading needs attention. */ issue?: string };
  const editChips = (): Hud[] => {
    const mem = (performance as unknown as { memory?: { usedJSHeapSize: number } }).memory;
    const t = Date.now();
    /* A full read of every stored value (backups included), so it runs rarely: the chip is a rough gauge. */
    if (t - storedAt > 10000) { storedAt = t; stored = 0; try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i)!; stored += k.length + (localStorage.getItem(k)?.length ?? 0); } } catch { /* storage unavailable */ } }
    const out: Hud[] = [
      { tone: "", html: `<span class="chip" ${chipMenuAttrs("actions")} data-tip="Actions" data-tip-body="Edits to the workflow this session. A drag counts once." data-tip-rows="Recorded:${edits.actions}|Nodes:${graph.nodes.size}|Wires:${graph.edges.length}">${chipIcons.actions(edits.actions)}${edits.actions} actions</span>` },
      { tone: chipTone.workflow(edits.patchChars / 1024), html: `<span class="chip${chipTone.workflow(edits.patchChars / 1024)}" ${chipMenuAttrs("workflow")} data-tip="Workflow size" data-tip-body="Size of the node graph as saved JSON." data-tip-rows="Workflow:${kb(edits.patchChars)}|Nodes:${graph.nodes.size}|Wires:${graph.edges.length}|Unsaved backup:${dirty ? "yes" : "no"}">${chipIcons.workflow(edits.patchChars / 1024)}workflow ${kb(edits.patchChars)}</span>` },
      { tone: chipTone.hist(edits.chars / 1024), html: `<span class="chip${chipTone.hist(edits.chars / 1024)}" ${chipMenuAttrs("hist")} data-tip="History memory" data-tip-body="Memory held by every undo and redo snapshot." data-tip-rows="Snapshots:${edits.undoCount + edits.redoCount + 1}|Total:${kb(edits.chars)}">${chipIcons.hist(edits.chars / 1024)}hist ${kb(edits.chars)}</span>` },
      { tone: chipTone.store(stored / 5242880), html: `<span class="chip${chipTone.store(stored / 5242880)}" ${chipMenuAttrs("store")} data-tip="Browser storage" data-tip-body="Everything this site keeps in localStorage: workflow, settings, backups, preferences. Browsers allow about 5 MB." data-tip-rows="Used:${kb(stored)}|Typical limit:5 MB:${stored / 5242880}">${chipIcons.store(stored / 5242880)}store ${kb(stored)}</span>` },
    ];
    if (mem) out.push({ tone: chipTone.heap(mem.usedJSHeapSize / 1048576), html: `<span class="chip${chipTone.heap(mem.usedJSHeapSize / 1048576)}" ${chipMenuAttrs("heap")} data-tip="JS heap" data-tip-body="Memory used by the page's JavaScript (Chromium only).">${chipIcons.heap(mem.usedJSHeapSize / 1048576)}heap ${(mem.usedJSHeapSize / 1048576).toFixed(0)} MB</span>` });
    return out;
  };
  /** Every edit: autosave, remember an undo step, mark the workflow as changed since the last backup. */
  const persist = () => { const raw = JSON.stringify(graph.toJSON()); saveRaw(raw); dirty = true; edits.recordSerialized(raw, Date.now(), sig()); syncUndo(); }; // one serialised snapshot shared by autosave and undo

  const app = root;
  app.innerHTML = `
    <header>
      <a class="brand" id="home" href="#/table" aria-label="Chess XP home" data-tip="Chess XP" data-tip-body="Back to the start page.">${KNIGHT_SVG}<span>Chess XP</span></a>
      ${menuBarHtml()}
      <div class="hbar">
        <div class="spacer"></div>
        <div class="chips" id="hud"></div>
        <div class="chips" id="buildchips"></div>
        <div id="notifications"></div>
        <button id="scenpause" class="scen-pause" type="button" disabled aria-label="Pause scenario" data-tip="Pause scenario" data-tip-body="Holds the scenario player between moves while a game is replaying. Press again to resume.">${icon("pause", 16)}<span class="lbl">Pause</span></button>
        <div class="chips" id="hist">
          <button id="hudundo" class="chip" type="button" disabled aria-label="Undo" data-act="undo" data-tip="Undo" data-tip-keys="Ctrl,Z" data-tip-body="Step back through your edits to the workflow."></button>
          <button id="hudredo" class="chip" type="button" disabled aria-label="Redo" data-act="redo" data-tip="Redo" data-tip-keys="Ctrl,Y" data-tip-body="Bring back an edit you undid."></button>
        </div>
        <div class="rdrop hud-more">
          <button id="hudmore" class="chip" type="button" aria-haspopup="menu" aria-expanded="false" aria-label="Status" data-tip="Status" data-tip-body="Everything is running normally. Open for the readings."><i class="sdot"></i><span>Ready</span></button>
          <div class="rmenu hud-menu" id="hudmenu" role="menu" hidden></div>
        </div>
      </div>
    </header>
    <main>
      <section id="graph"></section>
      <aside>
        <div class="resize" id="resize" role="separator" aria-orientation="vertical" tabindex="0" aria-label="Resize inspector" data-tip="Resize inspector" data-tip-body="Drag to change the width of this panel." data-tip-keys="Drag,Double-click" data-tip-hint="Double-click resets"></div>
        <nav id="tabs"></nav>
        <div id="dock"></div>
      </aside>
    </main>
    <footer id="sub"></footer>`;

  const tips = installTooltips().add(editorTips(graph));
  // ---- menu bar: File / Edit / View / Tools (click to open, hover to switch, arrows, Escape, outside click)
  initMenuBar(app.querySelector<HTMLElement>(".mb")!);
  const prefs = loadPrefs();
  // ---- resizable inspector: width lives in a CSS variable, saved to prefs
  const mainEl = root.querySelector("main") as HTMLElement, handle = document.getElementById("resize")!;
  const asideMax = () => Math.max(320, window.innerWidth * 0.7);
  const setAside = (w: number | null, save = true) => {
    if (w === null) mainEl.style.removeProperty("--aside-w"); else mainEl.style.setProperty("--aside-w", Math.round(Math.min(asideMax(), Math.max(280, w))) + "px");
    if (save) patchPrefs({ asideW: w === null ? undefined : Math.round(Math.min(asideMax(), Math.max(280, w))) });
  };
  if (prefs.asideW) setAside(prefs.asideW, false);
  handle.addEventListener("pointerdown", (e) => {
    if (e.button > 0) return;
    e.preventDefault(); handle.setPointerCapture?.(e.pointerId); handle.classList.add("drag"); document.body.classList.add("resizing");
    let last: number | null = null;
    const move = (ev: PointerEvent) => { last = window.innerWidth - ev.clientX; setAside(last, false); };
    const end = () => { handle.removeEventListener("pointermove", move); handle.removeEventListener("pointerup", end); handle.removeEventListener("pointercancel", end); handle.classList.remove("drag"); document.body.classList.remove("resizing"); if (last !== null) setAside(last); };
    handle.addEventListener("pointermove", move); handle.addEventListener("pointerup", end); handle.addEventListener("pointercancel", end);
  });
  handle.addEventListener("dblclick", () => setAside(null));
  handle.addEventListener("keydown", (e) => {
    if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
    e.preventDefault(); setAside(handle.parentElement!.getBoundingClientRect().width + (e.key === "ArrowLeft" ? 24 : -24));
  });
  const editor = new NodeEditor(graph);
  if (prefs.view) editor.setView(prefs.view);
  let viewTimer: ReturnType<typeof setTimeout> | undefined;
  editor.onView = () => { clearTimeout(viewTimer); viewTimer = setTimeout(() => patchPrefs({ view: editor.getView() }), 400); };
  document.getElementById("graph")!.append(editor.root);
  const tools = document.createElement("div"); tools.className = "ne-tools";
  const tool = (label: string, ic: string, tip: string, body: string, fn: () => void) => { const b = document.createElement("button"); b.type = "button"; b.textContent = label; b.setAttribute("aria-label", tip); withIcon(b, ic, 15); b.dataset.tip = tip; b.dataset.tipBody = body; b.onclick = fn; tools.append(b); return b; };
  tool("Section", "plus", "Add section", "Wrap the selected nodes (or the middle of the view) in a titled, coloured frame. Drag its title to move everything inside.", () => editor.addGroup());
  tool("Organize", "grid", "Organize into sections", "Chain the sections left to right: cameras into the game state, then demo & input, analysis, game & experience, output (sound & narration). Undo with Ctrl+Z.", () => editor.organize());
  document.getElementById("graph")!.append(tools);

  const table = new TablePanel(); tips.add(table.tips);
  const inputPreview = document.createElement("section"); inputPreview.className = "simple-input";
  const inputHeader = document.createElement("div"); inputHeader.className = "simple-input-header";
  const inputTitle = document.createElement("strong"); inputTitle.textContent = "Input webcam";
  const adjustCorners = document.createElement("button"); adjustCorners.type = "button"; adjustCorners.textContent = "Adjust corners"; withIcon(adjustCorners, "board", 14);
  adjustCorners.onclick = () => go({ page: "settings", step: "board" });
  const inputCam = document.createElement("select"); inputCam.className = "simple-input-cam"; inputCam.setAttribute("aria-label", "Webcam device"); inputCam.title = "Switch the webcam feeding the board";
  const inputCanvas = document.createElement("canvas"); inputCanvas.width = 480; inputCanvas.height = 360;
  inputCanvas.setAttribute("aria-label", "Input webcam preview");
  const camCard = document.createElement("div"); camCard.className = "cam-card"; camCard.hidden = true; camCard.setAttribute("role", "status");
  const camTitle = document.createElement("strong"), camText = document.createElement("p"), camActs = document.createElement("div"); camActs.className = "cam-card-acts";
  const camPrimary = document.createElement("button"); camPrimary.type = "button"; camPrimary.className = "primary";
  const camSkip = document.createElement("button"); camSkip.type = "button"; camSkip.textContent = "Play with the mouse"; withIcon(camSkip, "board", 14);
  camActs.append(camPrimary, camSkip); camCard.append(camTitle, camText, camActs);
  let camDismissed = false, camCardKey = "";
  camSkip.onclick = () => { camDismissed = true; paintCamCard(null); };
  camPrimary.onclick = () => {
    const { source } = inputSource();
    if (!source) { go({ page: "settings", step: "board" }); return; }
    const retry = () => { source.params.online = false; setTimeout(() => { source.params.online = true; }, 300); };
    if (camCardKey.startsWith("blocked")) { void navigator.mediaDevices?.getUserMedia({ video: true }).then((st) => { st.getTracks().forEach((t) => t.stop()); retry(); }, () => { camText.textContent = "Still blocked. Allow it in the address bar."; }); return; }
    retry();
  };
  const paintCamCard = (pr: ReturnType<typeof cameraProblem>) => {
    const show = !!pr && !camDismissed;
    table.root.classList.toggle("cam-blocked", show); camCard.hidden = !show; inputCanvas.hidden = show; inputCam.hidden = show;
    if (!show) { camCardKey = ""; return; }
    const key = pr!.kind + pr!.title;
    if (key === camCardKey) return;
    camCardKey = key; camTitle.textContent = pr!.title; camText.textContent = pr!.text;
    camPrimary.textContent = pr!.kind === "blocked" ? "Allow camera" : pr!.kind === "none" ? "Add camera" : "Try again";
    withIcon(camPrimary, pr!.kind === "none" ? "plus" : "refresh", 14);
  };
  inputHeader.append(inputTitle, adjustCorners); inputPreview.append(inputHeader, inputCam, camCard, inputCanvas);
  table.root.querySelector(".cc-side")!.prepend(inputPreview);
  /** The webcam node the panel previews: the first online one. */
  const inputSource = () => {
    const all = [...graph.nodes.values()].filter((n) => n.type === "source.webcam");
    return { all, source: all.find((n) => n.params.online !== false) ?? all[0] };
  };
  let inputDevices: CameraDevice[] = [], inputCamSig = "";
  const syncInputCam = () => {
    const { source } = inputSource(), saved = String(source?.params.device ?? "");
    const sig = `${source?.id ?? ""}|${saved}|${inputDevices.map((d) => `${d.deviceId}:${d.label}`).join("|")}`;
    if (sig === inputCamSig) return; // the list is only rebuilt when the camera or the devices change
    inputCamSig = sig;
    inputCam.replaceChildren(...cameraChoices(inputDevices, saved).map((c) => { const o = document.createElement("option"); o.value = c.value; o.textContent = c.label; return o; }));
    inputCam.value = cameraChoiceValue(inputDevices, saved);
    inputCam.disabled = !source;
    inputCam.dataset.tip = source ? "Switch the webcam feeding the board, without going to Setup." : "No webcam in the workflow";
  };
  const chooseInputCam = () => {
    const { all, source } = inputSource(); if (!source) return;
    const deviceId = inputCam.value;
    source.params.device = deviceId; // the webcam node reopens its stream when the device changes
    source.params.online = true;
    const cfg = loadSetup(), cam = cfg ? webcamAt(cfg, all.indexOf(source)) : undefined;
    if (cfg && cam) { setWebcamDevice(cam, deviceId, inputDevices.find((d) => d.deviceId === deviceId)?.label ?? ""); saveSetup(cfg); }
    persist();
    if (!document.body.classList.contains("simple")) editor.rebuild(); // keep the node's Device select in step
  };
  inputCam.onchange = chooseInputCam;
  // Populate immediately via enumerateDevices (no stream opened); ask for labels only when the picker is focused.
  const refreshInputCams = (reveal = false) => { void (reveal ? listCameras() : quickDevices()).then((d) => { inputDevices = d; syncInputCam(); }); };
  refreshInputCams(false);
  inputCam.addEventListener("focus", () => refreshInputCams(true)); // focus lands before the dropdown opens, so names are there
  navigator.mediaDevices?.addEventListener?.("devicechange", () => refreshInputCams());
  const world = new WorldPanel(graph), log = new LogPanel(); tips.add(log.tips);
  editor.illuminateBoardDetection = () => world.illuminateBoardDetection();
  const perf = new PerfPanel(graph, { reveal: (id) => editor.reveal(id), setHeat: (on) => setHeat(on), heatOn: () => editor.heatOn });
  tips.add(perf.tips);
  // The assistant sees and changes the app only through this host (see assistant/appHost.ts)
  const assistantHost = createAppHost({
    registry, graph, loadSetup,
    applySetup: (cfg, why) => { addBackup(why, graph.toJSON(), loadSetup(), true); saveSetup(cfg); buildGraphFromConfig(graph, cfg); editor.rebuild(); persist(); },
    applyGraph: (g, why) => restore(g, null, why),
    refreshGraph: () => editor.rebuild(),
    uiRoots: () => panels.map(([, panel]) => panel.root),
    revealNode: (id) => { setSimple(false); editor.reveal(id); },
    appAction: (action) => {
      if (action === "show_nodes") setSimple(false);
      else if (action === "hide_nodes") setSimple(true);
      else if (action === "organize_nodes") editor.organize();
      else if (action === "pause_demo") bus.scenarioPaused = true;
      else if (action === "resume_demo") bus.scenarioPaused = false;
      else if (action === "open_mixer") document.getElementById("mixer")?.click();
      else if (action === "open_backups") document.getElementById("backups")?.click();
      else if (action === "backup_now") document.getElementById("backupnow")?.click();
      else throw new Error(`Unsupported app action: ${action}`);
    },
    persist: () => persist(), toggleBypass: (id) => editor.toggleBypass(id), selection: () => editor.selection(),
    route: () => route, go: (r) => go(r), history: { get canUndo() { return edits.canUndo; }, get canRedo() { return edits.canRedo; } }, undo: () => undo(), redo: () => redo(),
    table: {
      fen: () => virtualTable.game.fen(), legal: () => virtualTable.game.moves(), reset: () => virtualTable.reset(),
      seat: (on) => { virtualTable.seated = on; table.seatCb(on); }, seated: () => virtualTable.seated, play: (m) => virtualTable.play(m, performance.now()),
    },
    sound: () => ({ on: soundOn, muted: mixer.get().muted }), now: () => performance.now(),
  });
  const assistant = new AssistantPanel(assistantHost, { speak: speakAssistant });
  const panels: [string, { root: HTMLElement }][] = [["Game", table], ["World", world], ["Log", log], ["Performance", perf], ["Assistant", assistant]];
  const setHeat = (on: boolean) => { editor.setHeat(on); setChecked(document.getElementById("heat"), on); patchPrefs({ heat: on }); };
  document.getElementById("heat")!.onclick = () => setHeat(!editor.heatOn);
  const syncTheme = () => {
    for (const b of app.querySelectorAll<HTMLElement>("[data-pick-theme]")) setChecked(b, b.dataset.pickTheme === appTheme().id);
    for (const b of app.querySelectorAll<HTMLElement>("[data-pick-mode]")) setChecked(b, b.dataset.pickMode === appMode());
  };
  for (const b of app.querySelectorAll<HTMLElement>("[data-pick-theme]")) b.onclick = () => setAppTheme(b.dataset.pickTheme!);
  for (const b of app.querySelectorAll<HTMLElement>("[data-pick-mode]")) b.onclick = () => setAppMode(b.dataset.pickMode as ModePref);
  onAppTheme(syncTheme); syncTheme();
  if (prefs.heat) setHeat(true);
  // Simple view is the default: the node editor is hidden (and so not painted), leaving the table, log and assistant at full width.
  const nodesBtn = document.getElementById("nodesview")!;
  const setSimple = (simple: boolean, save = true) => { document.body.classList.toggle("simple", simple); setChecked(nodesBtn, !simple); if (save) patchPrefs({ simple }); };
  setSimple(prefs.simple !== false, false);
  nodesBtn.onclick = () => setSimple(!document.body.classList.contains("simple"));
  const tabs = document.getElementById("tabs")!, dock = document.getElementById("dock")!;
  let active = 0;
  const show = (i: number) => { if (i === 1 && !viewSettings().display.world3d) i = 0; active = i; profiler.enabled = i === 3; patchPrefs({ tab: i }); dock.replaceChildren(panels[i][1].root); if (i === 4) tabs.children[4]?.classList.remove("ping"); [...tabs.children].forEach((b, k) => { b.classList.toggle("on", k === i || (k === 5 && i === 3)); if (k === i) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); }); };
  const TAB_INFO = ["The game: click a piece, then a square, or seat a player.", "3D board and projection-mapping preview.", "Live event and narration log.", "Frame timeline, flamegraph and per-node cost. Open it to start capturing.", "Chat with the AI: it sees the game, cameras and setup, and can change them for you."];
  const TAB_SHORT = ["Table", "3D", "Log", "Perf", "AI"]; // phone bar: icon over a one-word label
  panels.forEach(([name], i) => { const b = document.createElement("button"); b.setAttribute("aria-label", name); b.innerHTML = `${icon(["table", "world", "log", "perf", "assistant"][i])}<span class="tl">${name}</span><span class="ts" aria-hidden="true">${TAB_SHORT[i]}</span><kbd>${i + 1}</kbd>`; b.dataset.tip = name; b.dataset.tipBody = TAB_INFO[i]; b.onclick = () => go({ page: PAGES[i] }); tabs.append(b); });
  // Performance is a developer view: it leaves the tab bar and lives under More, next to Settings. Its tab button stays (hidden) so the tab indices do not move.
  const perfTab = tabs.children[3] as HTMLElement; perfTab.hidden = true;
  const moreTab = document.createElement("button"); moreTab.type = "button"; moreTab.setAttribute("aria-haspopup", "menu"); moreTab.setAttribute("aria-label", "More");
  moreTab.innerHTML = `${icon("gear")}<span class="tl">More</span><span class="ts" aria-hidden="true">More</span>`; moreTab.dataset.moretab = "1";
  moreTab.onclick = () => { const r = moreTab.getBoundingClientRect(); openContextMenu(r.left, r.bottom + 4, [{ kind: "action", icon: "perf", label: "Performance", run: () => go({ page: "perf" }) }, { kind: "action", icon: "gear", label: "Settings", run: () => go({ page: "settings", step: stepIds[0] }) }]); };
  tabs.append(moreTab);
  const altKey = (e: KeyboardEvent) => document.body.classList.toggle("alt", e.altKey); window.addEventListener("keydown", altKey); window.addEventListener("keyup", altKey); window.addEventListener("blur", () => document.body.classList.remove("alt"));
  const sync3d = () => { const on = viewSettings().display.world3d; (tabs.children[1] as HTMLElement).hidden = !on; if (!on && active === 1) go({ page: PAGES[0] }); };
  onViewSettings(sync3d); sync3d();
  assistant.onNudge = () => { if (active !== 4) tabs.children[4]?.classList.add("ping"); };
  show(prefs.tab !== undefined && prefs.tab >= 0 && prefs.tab < panels.length ? prefs.tab : 0);

  table.seatCb = (seated) => { for (const n of graph.nodes.values()) if (n.type === "sim.person") n.params.seated = seated; };
  let soundOn = false;
  const soundLabel = () => { document.getElementById("audio")!.querySelector(".lbl")!.textContent = soundOn && !mixer.get().muted ? "Sound on" : "Sound off"; };
  const doSound = () => { if (!soundOn) { startAudio(graph); startFxAudio(graph); soundOn = true; } mixer.setMuted(false); patchPrefs({ sound: true }); soundLabel(); };
  const toggleSound = () => { if (!soundOn) { doSound(); return; } const muted = mixer.toggleMuted(); patchPrefs({ sound: !muted }); soundLabel(); };
  document.getElementById("audio")!.onclick = toggleSound;

  // mixer popover: one slider per bus, plus a mute-all switch. Opens under its button; closes on an outside click.
  const MIX_ROWS: [("master" | Bus), string][] = [["master", "Master"], ["ambience", "Ambience"], ["sfx", "Sound effects"], ["music", "Music"], ["narration", "Narrators"]];
  const mixBtn = document.getElementById("mixer")!;
  const mixPanel = document.createElement("div");
  mixPanel.hidden = true; mixPanel.setAttribute("role", "dialog"); mixPanel.setAttribute("aria-label", "Mixer");
  mixPanel.style.cssText = "position:fixed;z-index:1000;min-width:240px;padding:10px 12px;display:grid;gap:8px;background:#1b1f27;color:#eef3fa;border:1px solid #3a4150;border-radius:8px;box-shadow:0 8px 24px rgba(0,0,0,.35);font-size:12px";
  mixPanel.innerHTML = MIX_ROWS.map(([k, l]) => `<label style="display:grid;grid-template-columns:110px 1fr 40px;gap:8px;align-items:center"><span>${l}</span><input type="range" min="0" max="100" step="1" data-bus="${k}"><output style="text-align:right"></output></label>`).join("")
    + `<label style="display:flex;gap:8px;align-items:center"><input type="checkbox" id="mixmute"><span>Mute all</span></label>`;
  document.body.append(mixPanel);
  const syncMix = (s: Readonly<MixState>) => {
    for (const [k] of MIX_ROWS) {
      const inp = mixPanel.querySelector<HTMLInputElement>(`[data-bus="${k}"]`)!, pct = Math.round(s[k] * 100);
      inp.value = String(pct); inp.nextElementSibling!.textContent = `${pct}%`;
    }
    mixPanel.querySelector<HTMLInputElement>("#mixmute")!.checked = s.muted;
    soundLabel();
  };
  for (const inp of mixPanel.querySelectorAll<HTMLInputElement>("input[data-bus]")) inp.oninput = () => mixer.set(inp.dataset.bus as "master" | Bus, Number(inp.value) / 100);
  mixPanel.querySelector<HTMLInputElement>("#mixmute")!.onchange = (e) => { const m = (e.target as HTMLInputElement).checked; if (!m && !soundOn) doSound(); else { mixer.setMuted(m); patchPrefs({ sound: !m }); } soundLabel(); };
  mixer.subscribe(syncMix); syncMix(mixer.get());
  mixBtn.onclick = () => {
    mixPanel.hidden = !mixPanel.hidden;
    const r = (document.getElementById("menu-tools") ?? mixBtn).getBoundingClientRect(); mixPanel.style.left = `${r.left}px`; mixPanel.style.top = `${r.bottom + 6}px`;
  };
  document.addEventListener("pointerdown", (e) => { if (!mixPanel.hidden && !mixPanel.contains(e.target as Node) && e.target !== mixBtn) mixPanel.hidden = true; });
  // top-right build chips: how old this build is, its commit, and the latest CI run on main (links to it)
  const buildChips = document.getElementById("buildchips")!;
  let ci: CiRun | null | undefined;
  const drawBuild = () => {
    buildChips.replaceChildren();
    for (const v of [buildBadge(BUILD, ci), ciBadge(ci)]) {
      const chip = document.createElement(v.href ? "a" : "span");
      chip.className = `chip ${v.tone}`.trim(); chip.textContent = v.text;
      if (!v.href) { chip.dataset.menu = "build"; chip.setAttribute("role", "button"); chip.tabIndex = 0; chip.setAttribute("aria-haspopup", "menu"); }
      chip.dataset.tip = v.href ? "Latest CI run" : "Build"; chip.dataset.tipBody = v.tip;
      if (v.href) { const a = chip as HTMLAnchorElement; a.href = v.href; a.target = "_blank"; a.rel = "noopener noreferrer"; }
      buildChips.append(chip);
    }
  };
  const askCi = () => { void latestCi().then((r) => { ci = r; drawBuild(); }); };
  drawBuild(); askCi();
  setInterval(drawBuild, 30_000); setInterval(askCi, 300_000);
  document.getElementById("reset")!.onclick = () => notify("This clears the saved workflow, setup and preferences, then reloads the page.", [{ label: "Reset workflow", run: () => { addBackup("Before reset", graph.toJSON(), loadSetup(), false); localStorage.removeItem(KEY); clearSetup(); clearPrefs(); location.reload(); } }], "warn", { title: "Reset this workflow?" });
  const doExport = () => { const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([serializeCe(graph.toJSON(), loadSetup())], { type: "application/json" })); a.download = ceFileName(); a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); };
  document.getElementById("export")!.onclick = doExport;

  // ---- undo / redo, backups, crash recovery
  /** Opening a workflow, file or backup tidies the nodes into sections first, so none overlap whatever layout it was saved with. */
  const loadState = (g: GraphJSON) => { const m = withDefaultProjection(migrateCameraBot(g)); graph.load(m); editor.rebuild(); if (!m.groups?.length) editor.organize(); /* a workflow that brings its own sections keeps them */ save(); syncUndo(); };
  const stepState = (g: GraphJSON) => { graph.restore(g); editor.rebuild(); save(); dirty = true; syncUndo(); }; // in place: nothing restarts
  const undo = () => { const s = edits.undo(); if (s) stepState(s); };
  const redo = () => { const s = edits.redo(); if (s) stepState(s); };
  document.getElementById("undo")!.onclick = undo;
  document.getElementById("redo")!.onclick = redo;
  document.getElementById("hudundo")!.onclick = undo;
  document.getElementById("hudredo")!.onclick = redo;
  window.addEventListener("keydown", (e) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || wiz) return;
    if ((e.target as HTMLElement | null)?.closest?.("input:not([type=range]):not([type=checkbox]),textarea,select,[contenteditable]")) return;
    const k = e.key.toLowerCase();
    if (k === "z" && !e.shiftKey) { e.preventDefault(); undo(); }
    else if (k === "y" || (k === "z" && e.shiftKey)) { e.preventDefault(); redo(); }
    else if (k === "s") { e.preventDefault(); doExport(); }
    else if (k === "o") { e.preventDefault(); openInput.click(); }
  });
  /** Replace the workflow (and optionally the setup) from a backup or file. Undoable, and backs up what you had first. */
  const restore = (g: GraphJSON, s: SetupConfig | null, why: string) => {
    addBackup(why, graph.toJSON(), loadSetup(), true);
    if (s) saveSetup(s);
    patchPrefs({ draft: null });
    loadState(g);
    edits.record(graph.toJSON(), Date.now(), "restore" + Math.random());
    syncUndo();
  };
  const importFile = (f: File) => { void f.text().then((t) => { const p = parseCe(t); if (p.ok) restore(p.graph, p.setup, "Before import"); else notify(p.error, [], "warn", { title: "Couldn't import file", details: [`File: ${f.name}`, "Chess Experience files are .json files exported from this app (Backups → Export file).", "Your current workflow was not changed."] }); }); };
  const panel = () => openBackupPanel({
    list: listBackups,
    restore: (b) => restore(b.graph, b.setup, "Before restore"),
    remove: (b) => deleteBackup(b.id),
    backupNow: () => { addBackup("Manual backup", graph.toJSON(), loadSetup(), false); },
    exportFile: doExport,
    importFile,
  });
  document.getElementById("backups")!.onclick = panel;
  installContextMenus(); registerContextMenu(document.body, appMenu);
  // ---- menu actions: File, Edit, View, Tools. The Edit menu follows the editor's selection.
  const wfApi = { registry, current: () => graph.toJSON(), apply: restore, openFile: importFile };
  const openInput = document.createElement("input"); openInput.type = "file"; openInput.accept = `${CE_EXTENSION},application/json,.json`; openInput.hidden = true;
  openInput.onchange = () => { const f = openInput.files?.[0]; openInput.value = ""; if (f) importFile(f); };
  document.body.append(openInput);
  document.getElementById("openfile")!.onclick = () => openInput.click();
  document.getElementById("workflows")!.onclick = () => openWorkflowPanel({ ...wfApi, playBot: () => openPlayNow(wfApi, () => go({ page: "table" })) });
  document.getElementById("aiwiz")!.onclick = () => openAiWizard(wfApi);
  document.getElementById("backupnow")!.onclick = () => { addBackup("Manual backup", graph.toJSON(), loadSetup(), false); };
  document.getElementById("addsec")!.onclick = () => editor.addGroup();
  document.getElementById("organize")!.onclick = () => editor.organize();
  document.getElementById("seldup")!.onclick = () => { for (const id of editor.selection()) editor.duplicate(id); };
  document.getElementById("selbypass")!.onclick = () => {
    const selected = editor.selection();
    const bypass = selected.some((id) => !graph.nodes.get(id)?.bypass);
    for (const id of selected) {
      if (!!graph.nodes.get(id)?.bypass !== bypass) editor.toggleBypass(id);
    }
  };
  document.getElementById("seldel")!.onclick = () => { for (const id of editor.selection()) editor.removeNode(id); };
  /** Show the selection actions only while nodes are selected; check Bypass when all of them are bypassed; dot the File menu while there are unsaved changes. */
  function syncRibbon() {
    const sel = editor.selection(), n = sel.length;
    for (const el of app.querySelectorAll<HTMLElement>('[data-group="sel"]')) el.hidden = n === 0;
    setChecked(document.getElementById("selbypass"), n > 0 && sel.every((id) => !!graph.nodes.get(id)?.bypass));
    for (const id of ["menu-file", "export"]) document.getElementById(id)!.classList.toggle("attn", dirty);
  }
  editor.onSelect = () => syncRibbon();
  editor.onChange = () => { persist(); syncRibbon(); };
  syncRibbon();
  window.addEventListener("pagehide", () => { if (dirty) addBackup("On exit", graph.toJSON(), loadSetup(), true); closeSession(); });
  if (prefs.sound === true) { // restore sound only when explicitly enabled previously
    const arm = (e: Event) => {
      const t = e.target as HTMLElement | null;
      if (t?.closest?.("#audio,#mixer,#mixmute")) return; // those controls toggle sound themselves; arming here would mute them again
      window.removeEventListener("pointerdown", arm, true); window.removeEventListener("keydown", arm, true);
      if (!soundOn) doSound();
    };
    window.addEventListener("pointerdown", arm, true); window.addEventListener("keydown", arm, true);
  }
  if (recovered) notify(`Your saved workflow could not be read, so the backup from ${ago(recovered.t)} was restored.`, [{ label: "Open backups", run: panel }], "warn", { title: "Saved workflow restored from backup", details: ["The autosaved copy was unreadable, so the most recent backup was loaded instead.", "Edits made after that backup may be missing."] });
  else if (crashed) { addBackup("Recovered after crash", graph.toJSON(), loadSetup(), true); notify("CE did not close cleanly last time. Everything up to your last edit was autosaved.", [{ label: "Open backups", run: panel }], "warn", { title: "Recovered after unexpected exit", details: ["A recovery backup was just created from your last autosave.", "Open backups if something looks wrong."] }); }

  const hud = document.getElementById("hud")!, sub = document.getElementById("sub")!;
  // ---- top bar: healthy readings live under ⋯; the Pause button holds a running scenario
  const hudMore = document.getElementById("hudmore") as HTMLButtonElement, hudMenu = document.getElementById("hudmenu")!;
  const setHudMenu = (open: boolean) => { hudMenu.hidden = !open; hudMore.setAttribute("aria-expanded", String(open)); };
  let hudTechOpen = false; // survives the 250 ms menu rewrite
  hudMenu.addEventListener("toggle", (e) => { const d = e.target as HTMLElement; if (d.classList?.contains("hud-tech")) hudTechOpen = (d as HTMLDetailsElement).open; }, true);
  hudMore.onclick = (e) => { e.stopPropagation(); setHudMenu(hudMenu.hidden === true); };
  document.addEventListener("click", () => setHudMenu(false));
  document.addEventListener("keydown", (e) => { if (e.key === "Escape") setHudMenu(false); });
  const scenPause = document.getElementById("scenpause") as HTMLButtonElement;
  /** A scenario is "playing" while any Scenario Player node has Play on. Pause is only offered then. */
  const scenarioPlaying = () => [...graph.nodes.values()].some((n) => n.type === "sim.scenario" && !!n.params.play);
  const syncScenarioPause = () => {
    const playing = scenarioPlaying();
    if (!playing) bus.scenarioPaused = false;
    scenPause.disabled = !playing; scenPause.hidden = !playing;
    scenPause.classList.toggle("on", bus.scenarioPaused);
    const label = scenPause.querySelector(".lbl")!;
    const text = bus.scenarioPaused ? "Resume" : "Pause";
    if (label.textContent !== text) { label.textContent = text; scenPause.querySelector(".ic")!.outerHTML = icon(bus.scenarioPaused ? "play" : "pause", 16); }
  };
  scenPause.onclick = () => { bus.scenarioPaused = !bus.scenarioPaused; syncScenarioPause(); };
  // ---- clicking the table while two AI players are playing: pause, ask, then swap the AI player for a Desktop Controller
  const takeControl = (color: "w" | "b") => {
    const old = [...graph.nodes.values()].find((n) => n.type === "sim.player" && n.params.color === color);
    const targets = old ? graph.edges.filter((e) => e.from.node === old.id).map((e) => ({ ...e.to })) : [];
    const ctl = graph.addNode("sim.desktop", old?.x ?? 330, old?.y ?? 1620, { color });
    if (old) graph.removeNode(old.id);
    for (const to of targets) graph.connect({ node: ctl.id, port: "player" }, to);
    for (const n of graph.nodes.values()) if (n.type === "sim.scenario") n.params.play = false; // the mouse owns the game now: the script no longer feeds moves
    bus.scenarioPaused = false; syncScenarioPause();
    editor.rebuild(); persist();
  };
  table.takeover = () => {
    if (!scenarioPlaying()) return false;
    if (!bus.scenarioPaused) { bus.scenarioPaused = true; syncScenarioPause(); }
    if (document.querySelector(".notice")) return true; // already asking
    const color = virtualTable.game.turn() as "w" | "b", name = color === "w" ? "White" : "Black";
    notify(`Two AI players are playing and the game is paused. Replace the ${name} AI player with a Desktop Controller so you play ${name} with the mouse?`, [{ label: `Take control of ${name}`, run: () => takeControl(color) }], "info", {
      title: "Do you want to take control?",
      details: ["The scenario stops; the other AI player will not move on its own.", "Undo (Ctrl+Z) puts the AI player back."],
      onDismiss: () => { bus.scenarioPaused = false; syncScenarioPause(); },
    });
    return true;
  };
  let lastTick = 0, lastHud = 0, lastPost = 0, lastLine = "", lastFrame = 0, frameMs = 16.7, worstMs = 0, slowSince = 0;
  let lastPostedBoardLighting = false;
  let lastBackup = 0, lastBeat = 0;
  let hudBarHtml = "", hudMenuHtml = "";
  let calShown: { el: Element | null; on: boolean } = { el: null, on: false };
  // ---- phone remote: publishes the game to the relay in the dev server and plays the moves a phone sends
  const camFrames = () => [...graph.nodes.values()].flatMap((n) => {
    if (n.type !== "vision.boardReader" && n.type !== "vision.flatten") return [];
    const f = registry.get(n.type)?.frameOf?.(graph.states.get(n.id)) as GrayFrame | null | undefined;
    const cam = n.type === "vision.flatten" ? String(n.params.cam ?? "A") : (graph.states.get(n.id) as { sampler?: { cam?: string } } | undefined)?.sampler?.cam;
    return f && cam ? [{ id: cam, frame: f }] : [];
  });
  const virtualBoard = () => {
    const on = (t: string) => [...graph.nodes.values()].some((n) => n.type === t && n.params.online !== false);
    return on("source.synthetic") && !camFrames().some((c) => [...graph.nodes.values()].some((n) => n.type === "source.webcam" && n.params.online !== false && graph.states.get(n.id)?.frame));
  };
  const calibrate = new Calibrate(graph, persist);
  const calibrationDialog = document.createElement("dialog"); calibrationDialog.className = "calibrate-dialog"; calibrationDialog.setAttribute("aria-label", "Calibrate piece detection");
  const calibrationPanel = document.createElement("div"); calibrationDialog.append(calibrationPanel); document.body.append(calibrationDialog);
  let calibrationSignature = "";
  const drawCalibration = () => {
    const signature = JSON.stringify(calibrate.view);
    if (signature === calibrationSignature) return;
    calibrationSignature = signature;
    renderCalibration(calibrationPanel, calibrate.view, c => { const answer = calibrate.command(c); if (!answer.ok) notify(answer.text); calibrationSignature = ""; drawCalibration(); });
  };
  document.getElementById("calibrate")!.onclick = () => { calibrationSignature = ""; drawCalibration(); calibrationDialog.showModal(); };
  const remote = new RemoteHost({
    cloud: import.meta.env.PROD,
    base: `${import.meta.env.BASE_URL}remote/`,
    build: (framed, notice, now) => {
      const s = snapshot(bus, { now, virtualBoard: virtualBoard(), framed, notice });
      s.calibration = calibrate.view ? { ...calibrate.view, results: calibrate.view.results.map(r => ({ ...r, errors: r.errors.slice(0, 12) })) } : null;
      if (calibrate.view) s.play = "off";
      if (virtualTable.over) {
        s.over = true; s.play = "off";
        const e = virtualTable.ended;
        if (e) s.result = e.kind === "draw" ? "Draw agreed." : `${e.color === "w" ? "White" : "Black"} resigns. ${e.color === "w" ? "Black" : "White"} wins.`;
      }
      return s;
    },
    frames: camFrames,
    command: (c, now) => c.type === "calibrate" ? calibrate.command(c) : calibrate.view ? { ok: false, text: "Close Calibrate before playing." } : applyRemoteCommand(c, { mode: playMode(bus, virtualBoard()), fen: bus.game?.fen ?? virtualTable.game.fen(), bus, table: virtualTable, now: now, botTurn: !!bus.botColor && bus.botColor === bus.game?.turn }),
  });
  document.getElementById("alignall")!.onclick = async (e) => {
    const btn = e.currentTarget as HTMLButtonElement; if (btn.disabled) return;
    const label = btn.querySelector(".lbl")!, was = label.textContent; btn.disabled = true;
    const panel = new AlignProgressPanel(document.getElementById("menu-tools") ?? btn); panel.start();
    try {
      const r = await alignAllBoards(graph, (d, t, info) => { label.textContent = `Aligning ${d}/${t}`; panel.update(d, t, info); });
      if (r.aligned) { editor.rebuild(); persist(); }
      notify(r.total ? `Aligned ${r.aligned} of ${r.total} board${r.total === 1 ? "" : "s"}, up to ${alignConcurrency()} at a time.` : "No camera with a live picture and a board grid was found.", [], r.aligned === r.total && r.total ? "info" : "warn", { title: "Align boards" });
    } finally { panel.stop(); label.textContent = was; btn.disabled = false; }
  };
  document.getElementById("phone")!.onclick = () => {
    if (remote.available === false) notify("The phone connection could not be opened. Reload this page to retry. If it still fails, the server’s phone bridge may be unavailable.", [], "warn", { title: "Phone remote is not running" });
    else if (remote.available === null) notify("Still checking for the phone connection. Try again in a second.", [], "info", { title: "Phone remote" });
    else {
      const away = remote.urls.some((u) => u.includes("alderoberge.com"));
      const lead = away
        ? `On a phone, open an address below and enter the join code ${remote.code} if asked. The alderoberge.com address works from anywhere; a local address needs the same Wi-Fi.`
        : `On a phone using the same Wi-Fi, open the address below and enter the join code ${remote.code} if asked.`;
      const address = remote.urls.find((u) => u.includes("alderoberge.com")) ?? remote.urls[0] ?? "";
      notify(`${lead} ${remote.clients ? `${remote.clients} phone${remote.clients === 1 ? " is" : "s are"} connected now.` : "No phone is connected yet."}`,
        [{ label: "Copy address", run: () => { void navigator.clipboard?.writeText(address).catch(() => {}); } }], "info",
        { title: `This PC’s join code: ${remote.code}`, qr: address || undefined, details:remote.urls.length ? remote.urls : ["No network address found. Connect this computer to Wi-Fi, then open this window again."] });
    }
  };
  const calWin = new CalibrationOverlay(() => { bus.calibrationDismiss = true; }, document.getElementById("notifications")!, () => { bus.calibrationAccept = true; });
  installJoinBadge(remote, () => document.getElementById("buildchips"));
  // ---- every status chip on the top bar opens a menu of what you can do about it
  {
    const click = (id: string) => () => document.getElementById(id)?.click();
    const toPage = (page: (typeof PAGES)[number], label: string, ic: string): CtxItem => ({ kind: "action", icon: ic, label, run: () => go({ page }) });
    const toStep = (step: string, label: string): CtxItem => ({ kind: "action", icon: "setup", label, run: () => go({ page: "settings", step }) });
    const undoRows = (): CtxItem[] => [
      { kind: "action", label: "Undo", disabled: !edits.canUndo, run: undo },
      { kind: "action", label: "Redo", disabled: !edits.canRedo, run: redo },
    ];
    const perfRow = toPage("perf", "Open Performance", "perf");
    const reading = (chip: HTMLElement): CtxItem[] => (chip.dataset.tipRows ?? "").split("|").filter(Boolean).map((r) => { const [k, v] = r.split(":"); return { kind: "info", label: k, value: v ?? "" }; });
    const withReading = (chip: HTMLElement, rows: CtxItem[]) => joinGroups([reading(chip), rows]);
    const applySetup = (cfg: SetupConfig) => {
      const done = { ...cfg, completed: loadSetup()?.completed ?? cfg.completed };
      saveSetup(done); buildGraphFromConfig(graph, done); editor.rebuild(); persist();
    };
    const camMenu = async (): Promise<CtxItem[]> => {
      const [devices, permission] = await Promise.all([quickDevices(), cameraPermission()]);
      const reopen = () => { const c = document.querySelector<HTMLElement>('[data-menu="cam"]'); if (c) c.click(); };
      return cameraMenu({
        setup: loadSetup(), live: bus.cameras.length, devices, permission,
        apply: applySetup,
        allow: () => { void openStream({ video: true }, 8000).then((st) => st.getTracks().forEach((t) => t.stop()), () => {}).then(() => setTimeout(reopen, 50)); },
        rescan: () => { void listCameras().then(() => setTimeout(reopen, 50)); },
        openSettings: () => go({ page: "settings", step: "cameras" }),
      });
    };
    installChipMenus(app.querySelector("header")!, {
      cam: camMenu,
      board: (c) => withReading(c, [
        { kind: "action", icon: "target", label: "Calibrate…", run: click("calibrate") },
        { kind: "action", icon: "board", label: "Align boards on all cameras…", run: click("alignall") },
        toStep("board", "Board corners…"),
      ]),
      move: (c) => withReading(c, [toPage("log", "Open game log", "log"), { kind: "action", icon: "target", label: "Calibrate…", run: click("calibrate") }]),
      fps: (c) => withReading(c, [{ kind: "submenu", icon: "bolt", label: "Render quality", items: renderItems }, perfRow]),
      tick: (c) => withReading(c, [{ kind: "toggle", label: "Node timings", get: () => !!document.getElementById("heat")?.classList.contains("on"), set: click("heat") }, perfRow]),
      heap: (c) => withReading(c, [perfRow]),
      phase: () => [{ kind: "info", label: "Director", value: bus.director?.phase ?? "idle" }, { kind: "separator" }, toPage("log", "Open game log", "log"), toStep("narration", "Narration settings…"), toStep("scenes", "Scene settings…")],
      actions: (c) => withReading(c, undoRows()),
      hist: (c) => withReading(c, undoRows()),
      workflow: (c) => withReading(c, [{ kind: "action", label: "Workflows…", run: click("workflows") }, { kind: "action", label: "Save workflow to file", run: doExport }, { kind: "action", icon: "clock", label: "Backups…", run: panel }]),
      store: (c) => withReading(c, [{ kind: "action", icon: "clock", label: "Backups…", run: panel }, { kind: "action", label: "Save workflow to file", run: doExport }, { kind: "action", label: "Reset workflow…", danger: true, run: click("reset") }]),
      build: (c) => [...(c.dataset.tipBody ?? "Build").split(/(?<=\.)\s+/).map((t): CtxItem => ({ kind: "info", label: t, icon: "list" })), { kind: "separator" },
        { kind: "action", label: "Copy build info", run: () => void navigator.clipboard?.writeText(`${c.textContent ?? ""} ${c.dataset.tipBody ?? ""}`.trim()).catch(() => {}) },
        { kind: "action", icon: "refresh", label: "Check CI now", run: askCi },
        { kind: "action", icon: "refresh", label: "Reload page", run: () => {
          try { if (typeof BroadcastChannel !== "undefined") { const ch = openChannel(); ch.postMessage({ type: "reload" }); ch.close(); } } catch { /* ignore */ }
          if (typeof fetch === "function") void fetch(location.href, { cache: "reload" }).catch(() => {}).finally(() => location.reload());
          else location.reload();
        } }],
    });
  }
  let boardReadySince: number | null = null;
  let boardReady = false;
  document.addEventListener("pointerdown", unlockSpeechAudio, { capture: true });
  document.addEventListener("keydown", unlockSpeechAudio, { capture: true });
  const step = (now: number) => {
    const blocked = !!wiz || !loadSetup()?.completed || calibrationDialog.open || calibrationRuntime.active || bus.calibration?.phase === "running";
    if (blocked) { boardReady = false; boardReadySince = null; }
    else if (!boardReady) {
      const stable = !!bus.board && bus.board.cams > 0 && bus.board.settled && !bus.board.handOver && bus.game?.status === "synced";
      if (!stable) boardReadySince = null;
      else if (boardReadySince === null) boardReadySince = now;
      else if (now - boardReadySince >= 1000) boardReady = true;
    }
    setSpeechReady(boardReady && !blocked);
    remote.tick(now);
    if (bus.splitReaders) { bus.splitReaders = false; const g = splitBoardReaders(graph.toJSON()); if (g.nodes.length) { graph.load(g); editor.rebuild(); editor.organize(); persist(); } } // the Board Reader's "Split" button
    if (lastFrame) { const d = now - lastFrame; if (d < 1000) { frameMs += (d - frameMs) * 0.1; worstMs = Math.max(worstMs, d); } }
    lastFrame = now;
    profiler.beginFrame(now);
    if (now - lastBeat > 5000) { lastBeat = now; beatSession(); }
    if (now - lastBackup > 300000) { lastBackup = now; if (dirty) { dirty = false; addBackup("Autosave", graph.toJSON(), loadSetup(), true); } }
    if (now - lastTick >= 1000 / 15) { lastTick = now; profiler.span("graph.tick", () => graph.tick(now)); }
    calWin.render(bus.calibration);
    if (!document.body.classList.contains("simple")) { profiler.span("editor", () => editor.frame(now)); }
    if (calibrationDialog.open) drawCalibration();
    { // the toggle's pressed state is written only when it changes (or its element was replaced), not every frame
      const calEl = document.getElementById("calibrate")!, calOn = !!calibrate.view;
      if (calEl !== calShown.el || calOn !== calShown.on) { calShown = { el: calEl, on: calOn }; setPressed(calEl, calOn); }
    }
    wiz?.frame(now);
    assistant.frame(now); // keeps watching for things worth mentioning, whichever tab is open
    profiler.span(["table", "world", "log", "perf", "assistant"][active], () => {
      if (active === 0) {
        table.frame(now);
        if (document.body.classList.contains("simple")) {
          const { source } = inputSource();
          const state = source ? graph.states.get(source.id) as { frame?: GrayFrame | null; err?: string } | undefined : undefined;
          const ctx = inputCanvas.getContext("2d");
          const shown = source?.params.online === false ? null : state?.frame;
          paintCamCard(cameraProblem(!!source, source?.params.online !== false, !!shown, state?.err ?? ""));
          if (ctx && camCard.hidden) drawFrame(ctx, 480, 360, shown, "Starting the camera…");
        }
      }
      else if (active === 1) world.frame(now);
      else if (active === 2) log.frame();
      else if (active === 3) perf.frame(now);
    });
    const boardLighting = !!(bus.boardOutline || bus.boardLight);
    if (now - lastPost > 15 && (bus.scene || boardLighting || lastPostedBoardLighting)) { // one display frame at 60 Hz
      lastPost = now;
      lastPostedBoardLighting = boardLighting;
      const g = bus.game;
      profiler.span("scene.post", () => world.post({ type: "state", scene: bus.scene ?? defaultScene, overlay: { game: g ? { last: g.last, lifted: g.lifted, diff: g.diff, status: g.status } : null, director: bus.director, hint: bus.engineHint, insight: bus.insight, clock: bus.clockView, pieces: bus.pieceView, players: bus.playersView, elo: bus.projectorElo, trackerPreview: bus.trackerPreview, pieceHighlight: bus.pieceHighlight, outline: bus.outline || !!bus.boardOutline, boardLight: bus.boardLight?.intensity, reconcile: bus.reconcile }, fx: bus.fxSpawns.splice(0) }));
    }
    if (now - lastHud > 250) {
      profiler.begin("hud");
      lastHud = now; worstMs = 0;      const g = bus.game, b = bus.board;
      syncInputCam();
      const tot = [...graph.stats.values()].reduce((a, s) => a + s.ms, 0);
      const boardPending = !b || b.settled === false || !!b.handOver; // missing, still warming up, or a hand over the board: not a failed calibration
      const boardT = boardPending ? "" : chipTone.board(b.fidelity), moveT = chipTone.move(g ? g.moveFidelity : 0), fpsT = chipTone.fps(1000 / frameMs), camT = chipTone.cam(bus.cameras.length), tickT = chipTone.tick(tot / 66);
      const boardPct = boardPending ? "…" : `${Math.round(b.fidelity * 100)}%`;
      const items: Hud[] = [
        { tone: boardT, issue: "Board unclear", html: `<span class="chip${boardT}" ${chipMenuAttrs("board")} data-tip="Board fidelity" data-tip-body="${boardPending ? "The board reading is still settling, or a hand is covering it." : "How sure the fused cameras are about all 64 squares."}" data-tip-rows="Reading:${boardPct}:${b ? b.fidelity : 0}|Healthy:above 80%">${chipIcons.board(b ? b.fidelity : 0)}board ${boardPct}</span>` },
        { tone: moveT, issue: "Last move unsure", html: `<span class="chip${moveT}" ${chipMenuAttrs("move")} data-tip="Move confidence" data-tip-body="How sure the tracker is that the last move really happened." data-tip-rows="Reading:${g ? Math.round(g.moveFidelity * 100) : 0}%:${g ? g.moveFidelity : 0}|Healthy:above 80%">${chipIcons.move(g ? g.moveFidelity : 0)}move ${g ? Math.round(g.moveFidelity * 100) : 0}%</span>` },
        { tone: fpsT, issue: "Running slowly", html: `<span class="chip${fpsT}" ${chipMenuAttrs("fps")} data-tip="Frame rate" data-tip-body="How smoothly the page is drawing. Lag spikes mean something is hogging the main thread." data-tip-rows="Average:${frameMs.toFixed(1)} ms|Worst recently:${worstMs.toFixed(0)} ms">${chipIcons.fps(1000 / frameMs)}${Math.round(1000 / frameMs)} fps</span>` },
        { tone: camT, issue: "Camera off", html: `<span class="chip${camT}" ${chipMenuAttrs("cam")} data-tip="Cameras" data-tip-body="Cameras currently feeding the workflow." data-tip-rows="Active:${bus.cameras.length}">${chipIcons.cam(bus.cameras.length)}${bus.cameras.length} cam</span>` },
        { tone: "", html: `<span class="chip" ${chipMenuAttrs("phase")} data-tip="Director phase" data-tip-body="What the experience director is doing right now.">${chipIcons.phase(bus.director?.phase ?? "idle")}${bus.director?.phase ?? "idle"}</span>` },
        { tone: tickT, issue: "Running slowly", html: `<span class="chip${tickT}" ${chipMenuAttrs("tick")} data-tip="Tick cost" data-tip-body="Total time every node spent on the last graph tick. The graph runs at 15 ticks per second." data-tip-rows="Budget:66 ms|Used:${tot.toFixed(1)} ms:${tot / 66}">${chipIcons.tick(tot / 66)}${tot.toFixed(1)} ms/tick</span>` },
        ...editChips(),
      ];
      // One status pill says "Ready" or names the worst problem; every reading lives in its menu.
      const rank = (c: Hud) => "ryo".indexOf(c.tone.trim()[0] ?? "");
      // A passing stutter (a tab switch, a busy second) is not a problem: "Running slowly" needs 5 s of it in a row.
      const slowNow = /[yor]/.test(fpsT + tickT); slowSince = slowNow ? slowSince || now : 0;
      const slowLong = slowNow && now - slowSince >= 5000;
      const problems = items.filter((c) => /[yor]/.test(c.tone) && (c.issue !== "Running slowly" || slowLong)).sort((x, y) => (rank(x) < 0 ? 9 : rank(x)) - (rank(y) < 0 ? 9 : rank(y)));
      const worst = problems[0], pillTone = worst ? worst.tone.trim() : "g", pillText = worst ? worst.issue ?? "Check details" : "Ready";
      const pillHtml = `<i class="sdot"></i><span>${pillText}</span>`, pillCls = `chip status ${pillTone}`;
      if (hudMore.dataset.sig !== pillCls + pillText) { hudMore.dataset.sig = pillCls + pillText; hudMore.className = pillCls; hudMore.innerHTML = pillHtml; hudMore.dataset.tipBody = problems.length ? problems.map((c) => c.issue ?? "Check details").filter((v, i, a) => a.indexOf(v) === i).join(", ") + ". Open for the readings." : "Everything is running normally. Open for the readings."; }
      // Rewrite only when the markup changed: replacing it every 250 ms would rebuild the chips under the pointer and drop their tooltips.
      // Board, move and camera readings stay up front; speed, memory and build facts fold into "Technical details".
      const front = [items[0], items[1], items[3]], tech = items.filter((c) => !front.includes(c));
      const menuHtml = front.map((c) => c.html).join("") + `<details class="hud-tech"${hudTechOpen ? " open" : ""}><summary>Technical details</summary>${tech.map((c) => c.html).join("")}<span id="hudtechbuild"></span></details>`;
      if (menuHtml !== hudMenuHtml) { hudMenuHtml = menuHtml; hudMenu.innerHTML = menuHtml; hudMenu.querySelector("#hudtechbuild")!.replaceWith(buildChips); }
      syncHistChips(); syncScenarioPause();
      const l = bus.lines[bus.lines.length - 1];
      const text = l ? `${l.name}: ${l.text}` : "";
      if (text !== lastLine) { lastLine = text; sub.textContent = text; sub.className = l ? `A${l.speaker}` : ""; }
      profiler.end();
    }
    profiler.endFrame();
  };
  const start = () => { const loop = (now: number) => { step(now); requestAnimationFrame(loop); }; requestAnimationFrame(loop); };

  // ---- routing: the URL hash always mirrors the page (and setup step) on screen
  const stepIds = STEPS.map((x) => x.id);
  let route: Route = { page: "table" };
  /** Show `r` without touching the URL. */
  function apply(r: Route) {
    route = r;
    if (r.page === "settings") { openWizard(); if (r.step) wiz?.setStep(r.step); }
    else { if (wiz && (loadSetup()?.completed || r.page === "assistant")) closeWizard(); show(PAGES.indexOf(r.page)); }
    document.title = routeTitle(r, r.page === "settings" ? STEPS.find((x) => x.id === r.step)?.title : undefined);
    document.body.dataset.page = r.page;
  }
  /** Navigate: show it and push a history entry so Back works. */
  function go(r: Route, replace = false) {
    if (r.page !== "settings" && r.page !== "assistant" && !loadSetup()?.completed) r = { page: "settings", step: wiz?.stepId ?? stepIds[loadPrefs().draft?.step ?? 0] ?? stepIds[0] };
    if (sameRoute(r, route) && location.hash === formatRoute(r)) return;
    apply(r);
    const h = formatRoute(r);
    if (location.hash !== h) {
      try { (replace ? history.replaceState : history.pushState).call(history, null, "", h); } catch { location.hash = h; }
    }
  }
  const fromUrl = () => {
    const done = !!loadSetup()?.completed, p = loadPrefs();
    const tab = p.tab !== undefined && p.tab >= 0 && p.tab < PAGES.length ? p.tab : 0;
    go(location.hash ? parseRoute(location.hash, stepIds) : done ? { page: PAGES[tab] } : { page: "settings", step: stepIds[p.draft?.step ?? 0] ?? stepIds[0] }, true);
  };
  const onUrl = () => { const r = parseRoute(location.hash, stepIds); if (!sameRoute(r, route)) go(r, true); };
  window.addEventListener("popstate", onUrl);
  window.addEventListener("hashchange", onUrl);
  window.addEventListener("keydown", (e) => {
    const t = e.target as HTMLElement | null;
    if (e.ctrlKey || e.metaKey || e.altKey || wiz || (t && /^(INPUT|SELECT|TEXTAREA)$/.test(t.tagName))) return;
    const i = ["1", "2", "3", "4", "5"].indexOf(e.key);
    if (i >= 0) { e.preventDefault(); go({ page: PAGES[i] }); }
    else if (e.key === ",") { e.preventDefault(); go({ page: "settings", step: stepIds[0] }); }
  });

  // ---- guided setup (first run, or reopened from the top bar)
  const sfx = new Sfx(), audio = new AudioEngine();
  let wiz: SetupWizard | null = null;
  /** Auto-save: rebuild the workflow behind the dialog whenever the setup changes, so edits show up live. */
  let liveTimer: ReturnType<typeof setTimeout> | undefined, liveKey = JSON.stringify(setup ?? null);
  const liveApply = (c: SetupConfig) => {
    const k = JSON.stringify(c);
    if (k === liveKey) return;
    liveKey = k;
    clearTimeout(liveTimer);
    liveTimer = setTimeout(() => {
      if (!wiz) return;
      const snap = structuredClone(c);
      saveSetup({ ...snap, completed: loadSetup()?.completed ?? false });
      buildGraphFromConfig(graph, snap); editor.rebuild(); persist(); // an undo step, so a setup change can be taken back
    }, 250);
  };
  const openWizard = () => {
    if (wiz) return;
    const draft = loadPrefs().draft;
    const cfg = withDefaults(structuredClone(draft?.cfg ?? loadSetup() ?? defaultSetup()));
    wiz = new SetupWizard(cfg, {
      onProgress: (c, step) => { patchPrefs({ draft: { cfg: c, step } }); liveApply(c); },
      listCameras, openCamera, detectEnv, sfx, speak: speakLine,
      thunder: () => { audio.start(); audio.play({ do: "thunder", strength: 0.8 }); },
      onFinish: (done: SetupConfig) => { patchPrefs({ draft: null }); addBackup("Before setup", graph.toJSON(), loadSetup(), true); saveSetup(done); buildGraphFromConfig(graph, done); editor.rebuild(); persist(); closeWizard(); go({ page: "table" }); },
      onStep: (id) => { if (!wiz || (route.page === "settings" && route.step === id)) return; go({ page: "settings", step: id }); },
      canCancel: () => !!loadSetup()?.completed,
      onCancel: () => { if (loadSetup()?.completed) { patchPrefs({ draft: null }); closeWizard(); go({ page: "table" }); } },
      getCameraSource: () => {
        const camId = [...graph.nodes.values()].find((n) => n.type === "source.webcam" && n.params.online)?.id;
        if (!camId) return null;
        return {
          readFrame: () => graph.outputs.get(camId)?.frame ?? null,
          boardSeed: (frame) => boardSeedForCamera(graph, camId, frame),
        };
      },
    }, draft?.step ?? 0);
    wiz.mount(document.body);
  };
  const closeWizard = () => { wiz?.destroy(); wiz = null; };

  const search = new AppSearch({
    entries: (scope) => {
      const everywhere = scope === "everywhere", hits: SearchHit[] = [];
      const modal = document.querySelector<HTMLDialogElement>("dialog[open]");
      if (!everywhere && modal) return domSearchEntries(modal, modal.getAttribute("aria-label") ?? "This dialog");
      const revealEditor = () => { if (wiz) closeWizard(); setSimple(false); };
      if (!wiz || everywhere) {
        const header = root.querySelector<HTMLElement>("header")!;
        hits.push(...domSearchEntries(header, "Top menu"));
        for (let i = 0; i < panels.length; i++) {
          if (!everywhere && i !== active) continue;
          hits.push(...domSearchEntries(panels[i][1].root, panels[i][0], () => go({ page: PAGES[i] })));
        }
      }
      if (everywhere || (!wiz && !document.body.classList.contains("simple"))) {
        for (const node of graph.nodes.values()) {
          const spec = registry.get(node.type); if (!spec) continue;
          hits.push({ id: `node:${node.id}`, label: spec.title, location: `Workflow / ${node.id}`, text: `${spec.type} ${spec.category} ${spec.desc ?? ""}`, reveal: () => { revealEditor(); return editor.reveal(node.id); } });
          for (const param of spec.params ?? []) if (param.kind !== "separator") hits.push({ id: `param:${node.id}:${param.id}`, label: param.label, location: `Workflow / ${spec.title} / ${node.id}`, text: param.id, reveal: () => { revealEditor(); return editor.reveal(node.id, param.id); } });
          const card = [...editor.root.querySelectorAll<HTMLElement>(".ne-node")].find(el => el.dataset.id === node.id);
          for (const [i, section] of [...card?.querySelectorAll<HTMLElement>(".ne-section-label strong") ?? []].entries()) {
            const title = section.textContent ?? "";
            hits.push({ id: `section:${node.id}:${i}`, label: title, location: `Workflow / ${spec.title} / ${node.id}`, text: "section settings", reveal: () => { revealEditor(); return editor.reveal(node.id, `section:${title}`); } });
          }
        }
        for (const group of graph.groups) hits.push({ id: `group:${group.id}`, label: group.title, location: "Workflow / Region", text: "section group region", reveal: () => { revealEditor(); return editor.revealGroup(group.id); } });
      }
      if (everywhere || wiz) {
        const extra = wiz?.root.querySelector<HTMLElement>(".halo-extra");
        if (extra) hits.push(...domSearchEntries(extra, `Settings / ${wiz?.stepId}`));
        for (const entry of settingSearchEntries(wiz?.cfg ?? loadSetup() ?? defaultSetup(), wiz?.state)) {
          if (!everywhere && entry.step !== wiz?.stepId) continue;
          hits.push({ ...entry, id: `settings:${entry.step}:${entry.path.join(".")}`, reveal: () => { go({ page: "settings", step: entry.step }); return wiz?.revealSearch(entry.step, entry.path); } });
        }
      }
      return hits;
    },
    ask: (query, scope, hits) => {
      document.querySelectorAll<HTMLDialogElement>("dialog[open]").forEach(dialog => dialog.close());
      go({ page: "assistant" });
      assistant.submit(`Search ${scope === "window" ? "the window I was viewing" : "everywhere in this app"} for: ${query}\n\nLocal matches:\n${hits.slice(0, 30).map(h => `- ${h.label} (${h.location})`).join("\n") || "No exact local matches."}\n\nUse the app context and available tools to find relevant items. Explain where they are and how to get to them. Do not change settings unless I ask.`);
    },
  });
  const searchButton = document.createElement("button"); searchButton.type = "button"; searchButton.className = "chip";
  searchButton.textContent = "Search"; searchButton.title = "Search (Ctrl+F)"; searchButton.onclick = () => search.open();
  document.getElementById("notifications")!.before(searchButton);
  document.getElementById("home")!.onclick = (e) => { e.preventDefault(); go({ page: PAGES[0] }); };
  document.getElementById("settings")!.onclick = () => go({ page: "settings", step: wiz?.stepId ?? stepIds[0] });
  fromUrl();

  return { graph, editor, go, route: () => route, step, start, openWizard, wizard: () => wiz };
}

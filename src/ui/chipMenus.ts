import { openContextMenu, type CtxItem } from "./contextMenu";

/** Builds the rows for one chip. May be async (a camera list, a permission check). */
export type ChipMenu = (chip: HTMLElement) => CtxItem[] | Promise<CtxItem[]>;

/** Attributes that turn a top-bar status chip into a menu button. Paste into the chip's markup. */
export const chipMenuAttrs = (id: string) => `data-menu="${id}" role="button" tabindex="0" aria-haspopup="menu"`;

/**
 * One delegated listener: a click (or Enter / Space) on any `[data-menu]` chip inside `host` opens that chip's menu
 * right under it. Chips are re-rendered as HTML every few hundred milliseconds, so nothing is bound to them directly.
 * A second click on the same chip closes its menu.
 */
export function installChipMenus(host: HTMLElement, menus: Record<string, ChipMenu>) {
  let seq = 0, closed = { id: "", at: -1e9 };
  const open = async (chip: HTMLElement) => {
    const id = chip.dataset.menu!, make = menus[id];
    if (!make) return;
    const mine = ++seq;
    const r = chip.getBoundingClientRect();
    const items = await make(chip);
    if (mine !== seq) return; // another chip was clicked while this one was loading
    const m = openContextMenu(r.left, r.bottom + 4, items);
    if (!m) return;
    chip.setAttribute("aria-expanded", "true");
    // Clear the pressed state once the menu leaves the page, and note when, so a second tap on the chip closes it instead of reopening.
    const mo = new MutationObserver(() => { if (!m.root.isConnected) { mo.disconnect(); chip.removeAttribute("aria-expanded"); closed = { id, at: performance.now() }; } });
    mo.observe(document.body, { childList: true });
  };
  const target = (e: Event) => (e.target as HTMLElement | null)?.closest?.<HTMLElement>("[data-menu]") ?? null;
  host.addEventListener("click", (e) => {
    const c = target(e); if (!c || !host.contains(c)) return;
    e.preventDefault(); e.stopPropagation();
    // The open menu closes itself on pointerdown outside it, just before this click: that tap was meant to close it.
    if (closed.id === c.dataset.menu && performance.now() - closed.at < 500) { closed = { id: "", at: -1e9 }; return; }
    void open(c);
  });
  host.addEventListener("keydown", (e) => {
    if (e.key !== "Enter" && e.key !== " ") return;
    const c = target(e); if (!c) return;
    e.preventDefault(); void open(c);
  });
}

// Read-only preview of every reply (swipe) on any floor, plus light editing:
// select, edit, reorder, delete, mark (name/favorite/note) and branch.
// Ideas from "SillyTavern Swipe Previewer" (qianzhuowo); written from scratch here.

export const MARK_KEY = "story_branch_plus_mark";
const VARIANT_KEY = "story_branch_plus_variant_id";
const SETTINGS_KEY = "storyBranchPlusSwipePreview";
const BUTTON_CLASS = "story-branch-plus__swipe-preview-button";
const MODAL_ID = "story-branch-plus-swipes";

const escapeHtml = value => String(value ?? "").replace(/[&<>"']/gu, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

/* ---------- pure data helpers (unit tested) ---------- */

function normalize(message) {
  if (!Array.isArray(message.swipes) || !message.swipes.length) message.swipes = [message.mes ?? ""];
  if (!Array.isArray(message.swipe_info)) message.swipe_info = [];
  for (let i = 0; i < message.swipes.length; i++) {
    const info = message.swipe_info[i];
    message.swipe_info[i] = info && typeof info === "object" && !Array.isArray(info) ? info : { send_date: message.send_date, extra: {} };
    if (!message.swipe_info[i].extra || typeof message.swipe_info[i].extra !== "object") message.swipe_info[i].extra = {};
  }
  message.swipe_info.length = message.swipes.length;
  if (!Number.isInteger(message.swipe_id) || message.swipe_id < 0 || message.swipe_id >= message.swipes.length) message.swipe_id = 0;
  // The shown text is authoritative for the selected reply.
  if (typeof message.mes === "string") message.swipes[message.swipe_id] = message.mes;
  return message;
}

export function swipeText(message, index) {
  return index === (message.swipe_id ?? 0) && typeof message.mes === "string" ? message.mes : String(message.swipes?.[index] ?? "");
}

export function readMark(message, index) {
  const own = index === (message.swipe_id ?? 0) ? message.extra?.[MARK_KEY] : null;
  const mark = own ?? message.swipe_info?.[index]?.extra?.[MARK_KEY];
  return { name: String(mark?.name ?? ""), favorite: Boolean(mark?.favorite), note: String(mark?.note ?? "") };
}

export function writeMark(message, index, mark) {
  normalize(message);
  const value = { name: String(mark.name ?? "").trim().slice(0, 60), favorite: Boolean(mark.favorite), note: String(mark.note ?? "").trim().slice(0, 2000) };
  const empty = !value.name && !value.favorite && !value.note;
  const targets = [message.swipe_info[index].extra];
  if (index === message.swipe_id) targets.push(message.extra ??= {});
  for (const extra of targets) {
    if (empty) delete extra[MARK_KEY];
    else extra[MARK_KEY] = { ...value };
  }
}

export function editSwipe(message, index, text) {
  normalize(message);
  message.swipes[index] = String(text);
  if (index === message.swipe_id) message.mes = message.swipes[index];
}

/** Moves a reply; the selected reply stays selected. Returns the new index. */
export function moveSwipe(message, index, delta) {
  normalize(message);
  const target = index + delta;
  if (target < 0 || target >= message.swipes.length || index === target) return index;
  const current = message.swipe_id;
  for (const list of [message.swipes, message.swipe_info]) [list[index], list[target]] = [list[target], list[index]];
  if (current === index) message.swipe_id = target;
  else if (current === target) message.swipe_id = index;
  return target;
}

/**
 * Deletes replies, keeping at least one. When the selected reply goes, the
 * nearest surviving reply is selected through `select(message, newIndex)`.
 */
export function deleteSwipes(message, indexes, select) {
  normalize(message);
  const drop = new Set([...indexes].filter(i => Number.isInteger(i) && i >= 0 && i < message.swipes.length));
  if (!drop.size) return { removed: 0 };
  if (drop.size >= message.swipes.length) throw Error("至少要保留一个回复。");
  const current = message.swipe_id;
  const keep = message.swipes.map((_, i) => i).filter(i => !drop.has(i));
  let nextCurrent = keep.indexOf(current);
  const replacement = nextCurrent >= 0 ? null : keep.reduce((best, i) => Math.abs(i - current) < Math.abs(best - current) ? i : best, keep[0]);
  message.swipes = keep.map(i => message.swipes[i]);
  message.swipe_info = keep.map(i => message.swipe_info[i]);
  if (replacement === null) message.swipe_id = nextCurrent;
  else {
    nextCurrent = keep.indexOf(replacement);
    message.swipe_id = 0;
    if (!select(message, nextCurrent)) {
      message.swipe_id = nextCurrent;
      message.mes = message.swipes[nextCurrent];
    }
  }
  return { removed: drop.size, currentChanged: replacement !== null };
}

/* ---------- UI ---------- */

export function createSwipePreview({ getContext, selectSwipe, branchFromSwipe, routesForSwipe = () => [], storyKind = () => null,
  isBusy = () => false, toast = () => {}, afterChange = () => {}, loadRegex = async () => null }) {
  const state = { index: null, view: 0, selecting: false, selected: new Set(), listOpen: true, editing: false, confirm: null };
  let modal = null;
  let clickHandler = null;
  let keyHandler = null;

  const settings = () => {
    const all = getContext()?.extensionSettings;
    const value = all ? (all[SETTINGS_KEY] ??= {}) : {};
    return { enabled: value.enabled !== false, inMenu: Boolean(value.inMenu), regex: value.regex !== false, render: Boolean(value.render) };
  };
  const setSetting = (key, value) => {
    const ctx = getContext();
    if (!ctx?.extensionSettings) return;
    (ctx.extensionSettings[SETTINGS_KEY] ??= {})[key] = value;
    ctx.saveSettingsDebounced?.();
  };
  const message = () => getContext()?.chat?.[state.index];
  const swipeCount = msg => Array.isArray(msg?.swipes) ? msg.swipes.length : 0;
  const eligible = msg => msg && !msg.is_user && !msg.is_system && !msg.extra?.isSmallSys && swipeCount(msg) > 1;

  function decorate() {
    const ctx = getContext();
    const { enabled, inMenu } = settings();
    for (const block of document.querySelectorAll("#chat .mes[mesid]")) {
      const msg = ctx?.chat?.[Number(block.getAttribute("mesid"))];
      const show = enabled && ctx?.groupId == null && eligible(msg);
      const host = inMenu ? block.querySelector(".extraMesButtons") ?? block.querySelector(".mes_buttons") : block.querySelector(".mes_buttons");
      let button = block.querySelector(`.${BUTTON_CLASS}`);
      if (!show || !host) { button?.remove(); continue; }
      if (button && button.parentElement !== host) { button.remove(); button = null; }
      if (!button) {
        button = document.createElement("div");
        button.className = `${BUTTON_CLASS} mes_button fa-solid fa-layer-group interactable`;
        button.tabIndex = 0;
        button.setAttribute("role", "button");
        if (inMenu) host.prepend(button); else host.insertBefore(button, host.querySelector(".extraMesButtonsHint, .mes_edit") ?? null);
      }
      const label = `预览这一楼的全部 ${swipeCount(msg)} 个回复`;
      button.title = label;
      button.setAttribute("aria-label", label);
    }
  }

  function install() {
    clickHandler = event => {
      const button = event.target.closest?.(`.${BUTTON_CLASS}`);
      if (!button) return;
      event.preventDefault();
      event.stopPropagation();
      const index = Number(button.closest(".mes[mesid]")?.getAttribute("mesid"));
      try { open(index); } catch (error) { toast("warning", error.message); }
    };
    document.addEventListener("click", clickHandler, true);
    decorate();
  }

  function dispose() {
    if (clickHandler) document.removeEventListener("click", clickHandler, true);
    clickHandler = null;
    document.querySelectorAll(`.${BUTTON_CLASS}`).forEach(button => button.remove());
    close();
  }

  function open(index, view) {
    const msg = getContext()?.chat?.[index];
    if (!eligible(msg)) throw Error("这一楼没有多个回复可预览。");
    Object.assign(state, { index, view: Number.isInteger(view) ? view : msg.swipe_id ?? 0, selecting: false, editing: false, confirm: null });
    state.selected.clear();
    state.chat = getContext().chat;
    state.message = msg;
    if (!modal) {
      modal = document.createElement("div");
      modal.id = MODAL_ID;
      modal.className = "story-branch-plus__swipes";
      modal.setAttribute("role", "dialog");
      modal.setAttribute("aria-modal", "true");
      modal.addEventListener("click", onModalClick);
      document.body.append(modal);
      // Capture on the document: the host binds its hotkeys there, and with this
      // window open an arrow key must not swipe (or regenerate) the last message.
      keyHandler = onKeyDown;
      document.addEventListener("keydown", keyHandler, true);
    }
    modal.hidden = false;
    render();
  }

  function close() {
    if (state.confirm) resolveConfirm(false);
    if (keyHandler) document.removeEventListener("keydown", keyHandler, true);
    keyHandler = null;
    modal?.remove();
    modal = null;
    state.index = null;
    state.editing = false;
  }

  function onKeyDown(event) {
    if (!modal) return;
    const typing = modal.contains(event.target) && event.target.matches?.("input, textarea, select");
    const plain = !event.ctrlKey && !event.altKey && !event.metaKey && !event.shiftKey;
    event.stopPropagation();
    if (event.key === "Escape") {
      event.preventDefault();
      if (state.confirm) resolveConfirm(false);
      else if (state.editing) { state.editing = false; render(); }
      else close();
      return;
    }
    if (!modal.contains(event.target)) {
      // Focus slipped back to the page: keep typing and hotkeys out of the chat behind.
      focusCard();
    }
    if (plain && !typing && !state.confirm && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
      event.preventDefault();
      try { go(state.view + (event.key === "ArrowRight" ? 1 : -1)); } catch (error) { toast("warning", error.message); }
    }
  }

  function focusCard() {
    if (!modal) return;
    const target = state.confirm ? modal.querySelector('[data-sp="confirm-no"]')
      : state.editing ? modal.querySelector('[data-sp-field="text"]') : modal.querySelector(".story-branch-plus__swipes-card");
    target?.focus({ preventScroll: true });
  }

  function checked() {
    const ctx = getContext();
    const msg = message();
    if (!msg || ctx.chat !== state.chat || msg !== state.message) { close(); throw Error("聊天已改变，请重新打开预览。"); }
    return msg;
  }

  function go(view) {
    const msg = checked();
    const count = swipeCount(msg);
    state.view = ((view % count) + count) % count;
    state.editing = false;
    render();
  }

  function ask(text, accept = "确定") {
    return new Promise(resolve => { state.confirm = { text, accept, resolve }; render(); });
  }
  function resolveConfirm(value) {
    const pending = state.confirm;
    state.confirm = null;
    pending?.resolve(value);
    if (modal) render();
  }

  async function bodyHtml(msg, text) {
    const { regex, render: iframe } = settings();
    const ctx = getContext();
    let html = null;
    if (regex) {
      try {
        if (typeof ctx.messageFormatting === "function") html = ctx.messageFormatting(text, msg.name, false, false, state.index);
        else {
          const engine = await loadRegex();
          const formatted = engine ? engine.getRegexedString(text, engine.regex_placement.AI_OUTPUT, { isMarkdown: true }) : text;
          html = escapeHtml(formatted).replace(/\n/gu, "<br>");
        }
      } catch (error) { console.warn("[StoryBranchPlus] swipe formatting failed", error); }
    }
    if (html === null) return `<pre class="story-branch-plus__swipes-raw">${escapeHtml(text)}</pre>`;
    if (!iframe) return `<div class="mes_text story-branch-plus__swipes-text">${globalThis.DOMPurify ? globalThis.DOMPurify.sanitize(html) : html}</div>`;
    const color = getComputedStyle(document.body).color;
    const doc = `<!doctype html><meta charset="utf-8"><style>html,body{margin:0;padding:8px;color:${color};background:transparent;font:14px/1.6 sans-serif;word-break:break-word}img{max-width:100%}</style>${html}`
      + `<script>new ResizeObserver(()=>parent.postMessage({sbpSwipeHeight:document.documentElement.scrollHeight},"*")).observe(document.documentElement)<\/script>`;
    return `<iframe class="story-branch-plus__swipes-frame" sandbox="allow-scripts" srcdoc="${escapeHtml(doc)}"></iframe>`;
  }

  async function render() {
    if (!modal) return;
    const msg = state.message;
    const count = swipeCount(msg);
    const current = msg.swipe_id ?? 0;
    const view = state.view;
    const mark = readMark(msg, view);
    const kind = storyKind();
    const locked = kind === "single";
    const s = settings();
    const chips = msg.swipes.map((_, i) => {
      const m = readMark(msg, i);
      const cls = ["story-branch-plus__swipes-chip", i === view && "is-view", i === current && "is-current", state.selected.has(i) && "is-selected"].filter(Boolean).join(" ");
      return `<button type="button" class="${cls}" data-sp="chip" data-i="${i}" title="${escapeHtml(`回复 ${i + 1}${i === current ? "（当前选中）" : ""}${m.name ? `：${m.name}` : ""}`)}">${m.favorite ? "★" : ""}${i + 1}${m.name ? `<small>${escapeHtml(Array.from(m.name).slice(0, 6).join(""))}</small>` : ""}</button>`;
    }).join("");
    const text = swipeText(msg, view);
    const routes = routesForSwipe(state.index, view);
    modal.innerHTML = `<div class="story-branch-plus__swipes-card" tabindex="-1">
      <header class="story-branch-plus__swipes-header">
        <strong>#${state.index} 楼 · 回复 ${view + 1}/${count}${view === current ? " · 当前选中" : ""}</strong>
        <div class="story-branch-plus__swipes-tools">
          <button type="button" data-sp="list" aria-pressed="${state.listOpen}" title="展开或收起编号列表">123</button>
          <button type="button" data-sp="regex" aria-pressed="${s.regex}" title="预览时套用酒馆正则和格式">正则</button>
          <button type="button" data-sp="render" aria-pressed="${s.render}" title="用独立框架渲染 HTML（状态栏等）">渲染</button>
          <button type="button" data-sp="menu" aria-pressed="${s.inMenu}" title="预览按钮放进楼层的 … 菜单">收进菜单</button>
          <button type="button" data-sp="select" aria-pressed="${state.selecting}" ${locked ? "disabled" : ""} title="多选删除"><i class="fa-solid fa-trash-can"></i></button>
          <button type="button" data-sp="close" aria-label="关闭">×</button>
        </div>
      </header>
      ${state.listOpen ? `<nav class="story-branch-plus__swipes-chips">${chips}</nav>` : ""}
      ${state.selecting ? `<div class="story-branch-plus__swipes-bar">已选 ${state.selected.size} 个
        <button type="button" data-sp="sel-all">全选</button><button type="button" data-sp="sel-invert">反选</button>
        <button type="button" data-sp="sel-others">选非当前</button><button type="button" data-sp="sel-none">取消选择</button>
        <button type="button" data-sp="sel-delete" class="is-danger" ${state.selected.size ? "" : "disabled"}>删除所选</button></div>` : ""}
      <div class="story-branch-plus__swipes-mark">
        <button type="button" data-sp="favorite" aria-pressed="${mark.favorite}" title="收藏">${mark.favorite ? "★" : "☆"}</button>
        <input type="text" data-sp-field="name" maxlength="60" placeholder="给这个回复起个名字" value="${escapeHtml(mark.name)}">
        <textarea data-sp-field="note" rows="1" placeholder="备注（随聊天保存）">${escapeHtml(mark.note)}</textarea>
        <button type="button" data-sp="save-mark">保存标记</button>
      </div>
      ${routes.length ? `<p class="story-branch-plus__swipes-routes">已有路线使用这个回复：${routes.map(escapeHtml).join("、")}</p>` : ""}
      <div class="story-branch-plus__swipes-body" data-sp-body>${state.editing
        ? `<textarea class="story-branch-plus__swipes-editor" data-sp-field="text">${escapeHtml(text)}</textarea>` : "<p>正在载入…</p>"}</div>
      <footer class="story-branch-plus__swipes-actions">
        <button type="button" data-sp="prev">‹ 上一个</button><button type="button" data-sp="next">下一个 ›</button>
        ${state.editing ? `<button type="button" data-sp="edit-save">保存编辑</button><button type="button" data-sp="edit-cancel">取消</button>` : `
        <button type="button" data-sp="use" ${view === current || locked ? "disabled" : ""} title="${state.index === getContext().chat.length - 1 ? "跳到这个回复" : "把这一楼换成这个回复，后面的楼层不变"}">${state.index === getContext().chat.length - 1 ? "设为当前" : "替换为这个回复"}</button>
        <button type="button" data-sp="branch">从这里开分支</button>
        <button type="button" data-sp="edit" ${locked ? "disabled" : ""}>编辑</button>
        <button type="button" data-sp="up" ${view === 0 || locked ? "disabled" : ""} title="上移">↑</button>
        <button type="button" data-sp="down" ${view === count - 1 || locked ? "disabled" : ""} title="下移">↓</button>
        <button type="button" data-sp="delete" class="is-danger" ${locked ? "disabled" : ""}>删除</button>`}
      </footer>
      ${locked ? '<p class="story-branch-plus__swipes-hint">单聊天模式故事中只能预览和标记，调整回复请用原生分支模式或普通聊天。</p>' : ""}
      ${state.confirm ? `<div class="story-branch-plus__swipes-confirm" role="alertdialog"><p>${escapeHtml(state.confirm.text)}</p>
        <button type="button" data-sp="confirm-yes" class="is-danger">${escapeHtml(state.confirm.accept)}</button><button type="button" data-sp="confirm-no">取消</button></div>` : ""}
    </div>`;
    focusCard();
    if (!state.editing) {
      const body = modal.querySelector("[data-sp-body]");
      const html = await bodyHtml(msg, text);
      if (modal && modal.contains(body) && state.view === view) body.innerHTML = html;
    }
  }

  async function persist(msg, { swiped = false } = {}) {
    const ctx = getContext();
    await ctx.saveChat?.();
    try {
      if (typeof ctx.updateMessageBlock === "function") ctx.updateMessageBlock(state.index, msg);
      else await ctx.reloadCurrentChat?.();
    } catch (error) { console.warn("[StoryBranchPlus] could not redraw message", error); }
    const types = ctx.eventTypes ?? ctx.event_types ?? {};
    if (swiped && state.index === ctx.chat.length - 1 && types.MESSAGE_SWIPED) await ctx.eventSource?.emit?.(types.MESSAGE_SWIPED, state.index);
    // The host's own arrows and "2/5" counter must follow the changed reply list.
    try { ctx.swipe?.refresh?.(true); } catch (error) { console.warn("[StoryBranchPlus] could not refresh swipe counters", error); }
    afterChange();
    decorate();
  }

  function guard() {
    if (isBusy()) throw Error("请等当前生成或分支操作结束。");
    if (storyKind() === "single") throw Error("单聊天模式故事中不能调整回复。");
    return checked();
  }

  async function onModalClick(event) {
    if (event.target === modal) { close(); return; }
    const button = event.target.closest("[data-sp]");
    if (!button || button.disabled) return;
    const action = button.dataset.sp;
    try {
      if (action === "confirm-yes" || action === "confirm-no") { resolveConfirm(action === "confirm-yes"); return; }
      if (state.confirm) return;
      if (action === "close") return close();
      if (action === "prev") return go(state.view - 1);
      if (action === "next") return go(state.view + 1);
      if (action === "list") { state.listOpen = !state.listOpen; return render(); }
      if (action === "regex" || action === "render" || action === "menu") {
        const key = { regex: "regex", render: "render", menu: "inMenu" }[action];
        setSetting(key, !settings()[key]);
        if (action === "menu") decorate();
        return render();
      }
      if (action === "chip") {
        const i = Number(button.dataset.i);
        if (state.selecting) { state.selected.has(i) ? state.selected.delete(i) : state.selected.add(i); return render(); }
        return go(i);
      }
      if (action === "select") { state.selecting = !state.selecting; state.selected.clear(); return render(); }
      const msg = checked();
      const count = swipeCount(msg);
      if (action === "sel-all") { msg.swipes.forEach((_, i) => state.selected.add(i)); return render(); }
      if (action === "sel-none") { state.selected.clear(); return render(); }
      if (action === "sel-invert") { msg.swipes.forEach((_, i) => state.selected.has(i) ? state.selected.delete(i) : state.selected.add(i)); return render(); }
      if (action === "sel-others") { state.selected.clear(); msg.swipes.forEach((_, i) => i !== (msg.swipe_id ?? 0) && state.selected.add(i)); return render(); }
      if (action === "favorite" || action === "save-mark") {
        const mark = readMark(msg, state.view);
        const name = modal.querySelector('[data-sp-field="name"]')?.value ?? mark.name;
        const note = modal.querySelector('[data-sp-field="note"]')?.value ?? mark.note;
        writeMark(msg, state.view, { name, note, favorite: action === "favorite" ? !mark.favorite : mark.favorite });
        await getContext().saveChat?.();
        toast("success", "标记已保存。");
        return render();
      }
      if (action === "edit") { guard(); state.editing = true; return render(); }
      if (action === "edit-cancel") { state.editing = false; return render(); }
      if (action === "edit-save") {
        guard();
        editSwipe(msg, state.view, modal.querySelector('[data-sp-field="text"]').value);
        state.editing = false;
        await persist(msg);
        return render();
      }
      if (action === "up" || action === "down") {
        guard();
        state.view = moveSwipe(msg, state.view, action === "up" ? -1 : 1);
        await persist(msg);
        return render();
      }
      if (action === "use") {
        guard();
        const last = state.index === getContext().chat.length - 1;
        if (!last && storyKind() === "native" && !await ask("这是原生故事里的历史楼层。替换后当前路线的这一楼会变成这个回复，后面的楼层不会重新生成。如果想保留原样，请改用「从这里开分支」。确定替换吗？", "替换")) return;
        normalize(msg);
        const info = msg.swipe_info[msg.swipe_id];
        info.extra = structuredClone(msg.extra ?? {});
        for (const key of ["send_date", "gen_started", "gen_finished"]) if (msg[key] !== undefined) info[key] = msg[key];
        if (!selectSwipe(msg, state.view)) { msg.swipe_id = state.view; msg.mes = msg.swipes[state.view]; }
        await persist(msg, { swiped: true });
        return render();
      }
      if (action === "delete" || action === "sel-delete") {
        guard();
        const targets = action === "delete" ? [state.view] : [...state.selected];
        if (targets.length >= count) throw Error("至少要保留一个回复。");
        const used = targets.flatMap(i => routesForSwipe(state.index, i).map(title => `回复 ${i + 1}（${title}）`));
        if (used.length) throw Error(`这些回复已被路线使用，不能删除：${used.join("、")}`);
        if (!await ask(`删除 ${targets.map(i => `回复 ${i + 1}`).join("、")}？删除后无法恢复。`, "删除")) return;
        const viewed = msg.swipe_info?.[state.view];
        deleteSwipes(msg, targets, selectSwipe);
        const kept = msg.swipe_info.indexOf(viewed);
        state.view = kept >= 0 ? kept : msg.swipe_id ?? 0;
        state.selected.clear();
        state.selecting = false;
        await persist(msg, { swiped: true });
        if (swipeCount(msg) < 2) { close(); toast("info", "只剩一个回复了，已关闭预览。"); return; }
        return render();
      }
      if (action === "branch") {
        if (isBusy()) throw Error("请等当前生成或分支操作结束。");
        if (!await ask(`从 #${state.index} 楼的回复 ${state.view + 1} 新建一条分支并切换过去吗？原聊天不变。`, "开分支")) return;
        const index = state.index, view = state.view;
        close();
        await branchFromSwipe(index, view);
        return;
      }
    } catch (error) {
      toast("warning", error.message);
    }
  }

  return { install, dispose, decorate, open, close, settings };
}

export const SWIPE_VARIANT_KEY = VARIANT_KEY;

if (typeof window !== "undefined") {
  window.addEventListener("message", event => {
    const height = event.data?.sbpSwipeHeight;
    if (!Number.isFinite(height)) return;
    for (const frame of document.querySelectorAll(".story-branch-plus__swipes-frame")) {
      if (frame.contentWindow === event.source) frame.style.height = `${Math.min(Math.max(height + 4, 80), 4000)}px`;
    }
  });
}

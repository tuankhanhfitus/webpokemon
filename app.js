// ============================================================================
// VGC TACTICS STUDIO — CORE ENGINE (CHAMPIONS REGULATION M-D)
// ============================================================================

const STORAGE_KEY_TEAMS = "vgc_mc_teams_v2";
const STORAGE_KEY_ACTIVE_TEAM = "vgc_mc_active_team_v2";
const STORAGE_KEY_GEMINI_KEY = "vgc_mc_gemini_key";
const GEMINI_AI_MODEL = "gemini-3.5-flash-lite";
const GEMINI_FALLBACK_MODELS = [GEMINI_AI_MODEL, "gemini-3.8-flash"];
const STORAGE_KEY_WORKSPACE = "vgc_studio_workspace_v1";
let activeMainTab = "builder";
let isRestoringWorkspace = false;
let workspaceSaveTimer = null;

const STAT_KEYS = ["hp", "atk", "def", "spa", "spd", "spe"];
const STAT_LABELS = {
  hp: "HP",
  atk: "Atk",
  def: "Def",
  spa: "SpA",
  spd: "SpD",
  spe: "Spe"
};

let currentLang = "vi";
let teams = [];
let activeTeamId = null;
let hasUnsavedTeamChanges = false;
let activeSlotIndex = 0;
let modalMode = "ranked"; // 'ranked' | 'ots' | 'import'
// Keep up to three screenshots for a single Gemini request. A pending queue
// reserves each upload slot so rapid multi-file choices cannot exceed the limit.
const AI_MAX_IMAGES = 3;
let aiSelectedImages = [];
let aiQueuedImageCount = 0;
let aiImageAddQueue = Promise.resolve();
let aiImageNextId = 1;
let aiImageGeneration = 0;
let aiScanBusy = false;
let activeMoveDropdownId = null;

// Visual Pokémon Picker State
let pickerTarget = null; // { mode: 'builder' } | { mode: 'calc', side: 'p1'|'p2' } | { mode: 'speed', slotIdx: 0|1|2 }
let pickerFilterTab = "all"; // 'all' | 'mega' | 'team'

// Damage Calculator State
let calcState = {
  activeSide: "p1",
  field: {
    isDoubles: true,
    weather: "None",
    terrain: "None"
  },
  // Both damage slots start empty. A profile is created only after selecting a Pokémon.
  p1: null,
  p2: null
};

// 3-Slot Speed Comparison State (Starts empty with 3 "+ Chọn Pokémon" slots)
let speedSlots = [null, null, null];

// ============================================================================
// UI COLOR THEME + IMAGE-ENABLED ITEM SELECTORS
// ============================================================================
const THEME_STORAGE_KEY = "vgc_studio_theme";
let activeItemPicker = null;

function applyAppTheme(theme) {
  const mode = theme === "light" ? "light" : "dark";
  document.documentElement.classList.toggle("light", mode === "light");
  document.documentElement.classList.toggle("dark", mode === "dark");
  const button = document.getElementById("theme-toggle");
  if (button) {
    button.setAttribute("aria-label", mode === "light" ? "Chuyển sang giao diện tối" : "Chuyển sang giao diện sáng");
    button.setAttribute("aria-pressed", String(mode === "light"));
  }
  const label = document.getElementById("theme-toggle-label");
  if (label) label.textContent = mode === "light" ? "Tối" : "Sáng";
  const meta = document.getElementById("app-theme-color");
  if (meta) meta.content = mode === "light" ? "#f1f5fc" : "#060911";
}

function toggleAppTheme() {
  const next = document.documentElement.classList.contains("light") ? "dark" : "light";
  applyAppTheme(next);
  try { localStorage.setItem(THEME_STORAGE_KEY, next); } catch (_) { /* optional */ }
}

// Regulation M-C item icon source, including all 85 held items and 81 Mega Stones:
// https://github.com/KevinToodlepoot/pokemon-champions-sprites
// Unlike Showdown's /itemicons/ directory, this archive includes the four
// Terrain Seeds, new Mega Stones and other Champions-specific artwork.
const ITEM_IMAGE_REPO = "https://raw.githubusercontent.com/KevinToodlepoot/pokemon-champions-sprites/main/items/";
const ITEM_IMAGE_POKEAPI = "https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/items/";
const ITEM_IMAGE_POKEMONDB = "https://img.pokemondb.net/sprites/items/";
const ITEM_IMAGE_RESOLVED = new Map();
const ITEM_IMAGE_ALIASES = Object.freeze({
  "King's Rock": "kings-rock"
});
const ITEM_IMAGE_ALTERNATIVE_SLUGS = Object.freeze({
  "Black Glasses": "blackglasses", "Bright Powder": "brightpowder",
  "Never-Melt Ice": "nevermeltice", "Silver Powder": "silverpowder",
  "Twisted Spoon": "twistedspoon"
});

function getItemImageSlug(item) {
  if (ITEM_IMAGE_ALIASES[item]) return ITEM_IMAGE_ALIASES[item];
  return String(item).toLowerCase()
    .replace(/['’]/g, "")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
}

function getItemIconCandidates(item) {
  if (!item || item === "None") return ["assets/no-item.svg"];
  const slug = getItemImageSlug(item);
  const isMega = REG_MC_MEGA_STONES.includes(item);
  const urls = [ITEM_IMAGE_REPO + slug + ".png"];
  // A small number of older sprite collections use alternate item IDs.
  const alias = ITEM_IMAGE_ALTERNATIVE_SLUGS[item];
  if (alias && alias !== slug) urls.push(ITEM_IMAGE_REPO + alias + ".png");
  if (!isMega) {
    urls.push(ITEM_IMAGE_POKEAPI + (alias || slug) + ".png");
    if (alias && alias !== slug) urls.push(ITEM_IMAGE_POKEAPI + slug + ".png");
    urls.push(ITEM_IMAGE_POKEMONDB + slug + ".png");
  }
  // Guaranteed on-site, per-item local illustration if external sources fail.
  // These SVGs are labelled illustrations, not official artwork.
  urls.push(`assets/item-icons-fallback/${slug}.svg`);
  return [...new Set(urls)];
}

function getItemIconUrl(item) {
  return ITEM_IMAGE_RESOLVED.get(item) || getItemIconCandidates(item)[0];
}

function itemIconFallback(item) {
  if (!item || item === "None") return "assets/no-item.svg";
  return `assets/item-icons-fallback/${getItemImageSlug(item)}.svg`;
}

function makeItemIcon(item, sizeClass = "") {
  const img = document.createElement("img");
  img.className = "item-sprite " + sizeClass;
  img.alt = ""; // The adjacent text already provides the item's accessible name.
  img.loading = "lazy";
  img.decoding = "async";
  const candidates = getItemIconCandidates(item);
  const cached = ITEM_IMAGE_RESOLVED.get(item);
  let currentIndex = cached ? candidates.indexOf(cached) : 0;
  if (currentIndex < 0) currentIndex = 0;
  img.onerror = () => {
    currentIndex++;
    if (currentIndex < candidates.length) {
      img.src = candidates[currentIndex];
    } else {
      img.onerror = null;
      img.src = itemIconFallback(item);
    }
  };
  img.onload = () => {
    if (img.naturalWidth > 0) ITEM_IMAGE_RESOLVED.set(item, candidates[currentIndex]);
  };
  img.src = candidates[currentIndex];
  return img;
}

function syncItemPicker(selectOrId) {
  const select = typeof selectOrId === "string" ? document.getElementById(selectOrId) : selectOrId;
  if (!select) return;
  const host = select.closest(".item-picker-host");
  if (!host) return;
  const title = host.querySelector(".item-picker-label");
  const iconBox = host.querySelector(".item-picker-icon");
  const value = select.value || "None";
  if (title) title.textContent = value === "None" ? "Không có vật phẩm" : value;
  if (iconBox) iconBox.replaceChildren(makeItemIcon(value));
  host.querySelector(".item-picker-trigger")?.setAttribute("title", value);
}

function setupItemImagePickers() {
  ["sel-item", "calc-p1-item", "calc-p2-item"].forEach((id) => {
    const select = document.getElementById(id);
    if (!select || select.closest(".item-picker-host")) return;
    const host = document.createElement("div");
    host.className = "item-picker-host" + (id === "sel-item" ? " item-picker-builder" : " item-picker-calc");
    select.parentNode.insertBefore(host, select);
    host.appendChild(select);
    select.classList.add("item-picker-native");
    select.tabIndex = -1;
    select.setAttribute("aria-hidden", "true");
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "item-picker-trigger";
    btn.setAttribute("aria-haspopup", "dialog");
    btn.setAttribute("aria-expanded", "false");
    btn.setAttribute("aria-label", id === "sel-item" ? "Chọn vật phẩm Pokémon" : "Chọn vật phẩm tính sát thương");
    btn.innerHTML = '<span class="item-picker-icon"></span><span class="item-picker-label"></span><span class="item-picker-chevron" aria-hidden="true">▾</span>';
    host.appendChild(btn);
    btn.addEventListener("click", () => openItemImagePicker(select));
    syncItemPicker(select);
  });
}

function closeItemImagePicker(restoreFocus = false) {
  if (!activeItemPicker) return;
  const { dialog, trigger } = activeItemPicker;
  dialog.remove();
  if (trigger) trigger.setAttribute("aria-expanded", "false");
  activeItemPicker = null;
  if (restoreFocus && trigger) trigger.focus();
}

function positionItemImagePicker() {
  if (!activeItemPicker) return;
  const { trigger, dialog } = activeItemPicker;
  const rect = trigger.getBoundingClientRect();
  const width = Math.min(390, window.innerWidth - 24);
  const height = Math.min(410, window.innerHeight - 28);
  const left = Math.min(Math.max(12, rect.left), window.innerWidth - width - 12);
  const below = window.innerHeight - rect.bottom;
  const above = rect.top;
  const showAbove = below < Math.min(270, height) && above > below;
  dialog.style.width = width + "px";
  dialog.style.maxHeight = height + "px";
  dialog.style.left = left + "px";
  dialog.style.top = showAbove ? Math.max(12, rect.top - height - 8) + "px" : Math.min(window.innerHeight - height - 12, rect.bottom + 8) + "px";
}

function openItemImagePicker(select) {
  if (activeItemPicker && activeItemPicker.select === select) {
    closeItemImagePicker();
    return;
  }
  closeItemImagePicker();
  const trigger = select.closest(".item-picker-host").querySelector(".item-picker-trigger");
  const dialog = document.createElement("div");
  dialog.className = "item-picker-dialog";
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-label", "Chọn vật phẩm");
  dialog.innerHTML = '<div class="item-picker-dialog-header"><strong>Vật phẩm · Regulation M-D</strong><button type="button" class="item-picker-close" aria-label="Đóng danh sách">✕</button></div><input type="search" class="item-picker-search" placeholder="Tìm vật phẩm hoặc Mega Stone..." aria-label="Tìm vật phẩm" autocomplete="off"/><div class="item-picker-options" role="listbox" aria-label="Danh sách vật phẩm"></div>';
  document.body.appendChild(dialog);
  activeItemPicker = { select, trigger, dialog };
  trigger.setAttribute("aria-expanded", "true");
  positionItemImagePicker();
  const search = dialog.querySelector(".item-picker-search");
  const list = dialog.querySelector(".item-picker-options");
  function render(query = "") {
    list.replaceChildren();
    const q = query.trim().toLocaleLowerCase("vi");
    const groups = [
      ["Không trang bị", ["None"]],
      ["Vật phẩm", REG_MC_HELD_ITEMS],
      ["Mega Stone", REG_MC_MEGA_STONES]
    ];
    let count = 0;
    groups.forEach(([label, items]) => {
      const filtered = items.filter((item) => (item === "None" ? "none không có vật phẩm" : item.toLocaleLowerCase("vi")).includes(q));
      if (!filtered.length) return;
      const header = document.createElement("div");
      header.className = "item-picker-group-label";
      header.textContent = label + " (" + filtered.length + ")";
      list.appendChild(header);
      filtered.forEach((item) => {
        const opt = document.createElement("button");
        opt.type = "button";
        opt.className = "item-picker-option" + (item === select.value ? " is-selected" : "");
        opt.setAttribute("role", "option");
        opt.setAttribute("aria-selected", String(item === select.value));
        opt.appendChild(makeItemIcon(item));
        const name = document.createElement("span");
        name.textContent = item === "None" ? "Không có vật phẩm" : item;
        opt.appendChild(name);
        if (item === select.value) {
          const check = document.createElement("span");
          check.textContent = "✓";
          check.className = "item-picker-check";
          opt.appendChild(check);
        }
        opt.addEventListener("click", () => {
          select.value = item;
          closeItemImagePicker();
          select.dispatchEvent(new Event("change", { bubbles: true }));
          syncItemPicker(select);
        });
        list.appendChild(opt);
        count++;
      });
    });
    if (!count) {
      const msg = document.createElement("div");
      msg.className = "item-picker-empty";
      msg.textContent = "Không tìm thấy vật phẩm phù hợp.";
      list.appendChild(msg);
    }
  }
  render();
  search.addEventListener("input", () => render(search.value));
  search.addEventListener("keydown", (e) => {
    if (e.key === "Escape") { e.preventDefault(); closeItemImagePicker(true); }
    if (e.key === "Enter" || e.key === "ArrowDown") {
      const first = list.querySelector(".item-picker-option");
      if (first) { e.preventDefault(); if (e.key === "Enter") first.click(); else first.focus(); }
    }
  });
  list.addEventListener("keydown", (e) => {
    const opts = [...list.querySelectorAll(".item-picker-option")];
    const idx = opts.indexOf(document.activeElement);
    if (e.key === "Escape") { e.preventDefault(); closeItemImagePicker(true); }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      (opts[(idx + (e.key === "ArrowDown" ? 1 : -1) + opts.length) % opts.length] || opts[0])?.focus();
    }
  });
  dialog.querySelector(".item-picker-close").addEventListener("click", () => closeItemImagePicker(true));
  search.focus();
}

document.addEventListener("pointerdown", (e) => {
  if (activeItemPicker && !activeItemPicker.dialog.contains(e.target) && !activeItemPicker.trigger.contains(e.target)) closeItemImagePicker();
});
window.addEventListener("resize", positionItemImagePicker);
window.addEventListener("scroll", (e) => {
  if (activeItemPicker && !activeItemPicker.dialog.contains(e.target)) closeItemImagePicker();
}, true);


// ============================================================================
// REGULATION M-C META BUILDS (SHOWDOWN REPLAYS + SMOGON FALLBACK)
// ============================================================================
// Daily public statistics by jamesrcode/project-red-data. These are unofficial
// Pokemon Showdown replay statistics, not official Champions in-game usage.
// All UI paths use a bundled static 2026-10 selection/role fallback if offline.
// https://github.com/jamesrcode/project-red-data
const MC_META_URLS = [
  "https://raw.githubusercontent.com/jamesrcode/project-red-data/main/stats.json",
  "https://cdn.jsdelivr.net/gh/jamesrcode/project-red-data@main/stats.json"
];
const MC_META_CACHE_KEY = "vgc_md_live_meta_v1";
let mcMetaEntries = new Map();
let mcMetaInfo = null;
let mcMetaMatchedCount = 0;

function mcMetaId(value) {
  return String(value || "").toLowerCase().replace(/[^a-z0-9]/g, "");
}

// Distributions in the public data are maps of name -> frequency, not arrays.
function mcMetaRanked(obj) {
  if (!obj || typeof obj !== "object") return [];
  const records = Array.isArray(obj)
    ? obj.map(x => Array.isArray(x) ? x : [x?.name || x?.key, x?.usage ?? x?.value])
    : Object.entries(obj);
  return records.filter(([k, v]) => k && Number.isFinite(Number(v)))
    .sort((a, b) => Number(b[1]) - Number(a[1]));
}

function mcMetaCanonical(raw, names) {
  const wanted = mcMetaId(raw);
  return names.find(name => mcMetaId(name) === wanted) || null;
}

function mcMetaParseSpread(raw) {
  // Smogon/Pokémon Showdown: "Adamant:2/32/0/0/0/32".
  const match = String(raw).match(/^([^:]+):\s*(\d+)\/(\d+)\/(\d+)\/(\d+)\/(\d+)\/(\d+)$/);
  if (!match) return null;
  const nature = mcMetaCanonical(match[1].trim(), Object.keys(NATURES));
  const points = match.slice(2).map(Number);
  if (!nature || points.some(x => x < 0 || x > 32) || points.reduce((a,b) => a+b,0) > 66) return null;
  return { nature, sp: Object.fromEntries(STAT_KEYS.map((key, i) => [key, points[i]])) };
}

function mcMetaSetIndex(payload) {
  if (!payload || typeof payload !== "object" ||
      !payload.pokemon || typeof payload.pokemon !== "object" ||
      payload.info?.regulation !== "M-D") return false;
  const entries = new Map();
  for (const [name, data] of Object.entries(payload.pokemon)) {
    if (!data || typeof data !== "object") continue;
    const id = mcMetaId(name);
    if (!id) continue;
    const previous = entries.get(id);
    if (!previous || (data.sheets || 0) > (previous.sheets || 0)) entries.set(id, data);
  }
  if (entries.size < 10) return false;
  mcMetaEntries = entries;
  mcMetaInfo = payload.info || {};
  mcMetaMatchedCount = 0;
  for (const [species, dex] of Object.entries(POKEDEX_MC)) {
    if (entries.has(mcMetaId(species))) mcMetaMatchedCount++;
    for (const mega of Object.values(dex.megas || {})) {
      if (entries.has(mcMetaId(mega.name))) mcMetaMatchedCount++;
    }
  }
  return true;
}

function mcMetaLoadCache() {
  try {
    const saved = JSON.parse(localStorage.getItem(MC_META_CACHE_KEY) || "null");
    if (saved && saved.raw && mcMetaSetIndex(saved.raw)) return true;
  } catch (error) { console.warn("Meta cache unreadable", error); }
  return false;
}

async function mcMetaRefresh() {
  for (const url of MC_META_URLS) {
    try {
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 8500);
      let response;
      try { response = await fetch(url, { signal: controller.signal, cache: "no-store" }); }
      finally { clearTimeout(timeout); }
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const data = await response.json();
      if (!mcMetaSetIndex(data)) throw new Error("Invalid/mismatched M-D meta payload");
      try { localStorage.setItem(MC_META_CACHE_KEY, JSON.stringify({ savedAt: Date.now(), raw: data })); }
      catch (_) { /* Private/incognito may not persist the cache. */ }
      mcMetaRefreshNotes();
      console.info(`Champions Reg M-D meta: ${mcMetaEntries.size} records, ${mcMetaMatchedCount} matched forms.`, mcMetaInfo);
      // Do not overwrite user's already selected/built Pokémon or unsaved team.
      return true;
    } catch (error) { console.warn("Meta feed unavailable:", url, error); }
  }
  mcMetaRefreshNotes();
  return false;
}

function mcMetaRefreshNotes() {
  const el = document.getElementById("mc-meta-source");
  if (!el) return;
  el.textContent = mcMetaEntries.size
    ? `Meta online: ${mcMetaMatchedCount} Pokémon/dạng · chọn lại hoặc bấm ↻ để áp dụng`
    : "Build gợi ý (chưa có thống kê M-D đủ tin cậy)";
  el.title = mcMetaEntries.size
    ? "Dữ liệu trận đấu Pokémon Showdown. Không phải số liệu thi đấu trong game."
    : "Dữ liệu dự phòng dùng khi thiếu kết nối đến nguồn thống kê.";
}

// Mega/other form names are matched by exact form (not just base species).
function mcMetaFindProfile(species, stone) {
  const dex = POKEDEX_MC[species];
  const mega = stone ? dex?.megas?.[stone] : null;
  if (mega) {
    const keys = [mega.name];
    // Some sources call the Eternal Flower form "Floette-Eternal-Mega".
    if (species === "Floette-Eternal") keys.push("Floette-Eternal-Mega");
    for (const k of keys) {
      const entry = mcMetaEntries.get(mcMetaId(k));
      if (entry) return entry;
    }
    return null; // Never assign base form stats/items to a Mega by accident.
  }
  return mcMetaEntries.get(mcMetaId(species)) || null;
}

// Extend the move metadata only for genuinely published popular moves.
// Pokémon Showdown's moves.js is already loaded by index.html.
function mcMetaVerifiedMove(rawName) {
  const known = mcMetaCanonical(rawName, Object.keys(MOVES_DB));
  if (known) return known;
  const source = (typeof BattleMovedex !== "undefined" && BattleMovedex) ||
    globalThis.BattleMovedex || globalThis.exports?.BattleMovedex || {};
  const data = source[mcMetaId(rawName)];
  if (!data || data.isNonstandard ||
      !ALL_TYPES.includes(data.type) ||
      !["Physical", "Special", "Status"].includes(data.category)) return null;
  const name = String(data.name || rawName);
  MOVES_DB[name] = {
    bp: Number(data.basePower || 0), type: data.type, cat: data.category,
    spread: ["allAdjacent", "allAdjacentFoes", "all"].includes(data.target),
    contact: Boolean(data.flags?.contact)
  };
  return name;
}

function mcMetaBuildSet(species, stone) {
  const dex = POKEDEX_MC[species];
  if (!dex) return null;
  const entry = mcMetaFindProfile(species, stone);
  if (!entry) return null;
  const mega = stone ? dex.megas?.[stone] : null;
  const rankedSpreads = mcMetaRanked(entry.spreads).map(([label, freq]) =>
    ({ details: mcMetaParseSpread(label), freq: Number(freq) })).filter(x => x.details);
  const topSpread = rankedSpreads[0]?.details || null;
  // A published move/item/ability marginal needn't belong to the same 4-move set.
  const popularMoves = mcMetaRanked(entry.moves)
    .map(([name]) => mcMetaVerifiedMove(name)).filter(Boolean);
  const candidates = [...popularMoves, ...(dex.defaultMoves || []), "Protect"];
  const moves = [...new Set(candidates)].filter(name => MOVES_DB[name]).slice(0, 4);
  while (moves.length < 4) moves.push("Protect");
  const item = mega ? stone : (mcMetaRanked(entry.items)
    .map(([name]) => mcMetaCanonical(name, ITEMS_MC)).find(Boolean) || "None");
  const allowedAbilities = (dex.abilities || []).slice();
  const commonAbility = mcMetaRanked(entry.abilities)
    .map(([name]) => mcMetaCanonical(name, allowedAbilities)).find(Boolean);
  const stats = mega ? mega.base : dex.base;
  const special = stats.spa > stats.atk;
  const fallbackNature = special ? "Modest" : "Adamant";
  const nature = topSpread?.nature || fallbackNature;
  const sp = topSpread?.sp || (special
    ? { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 }
    : { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 });
  return {
    item, ability: mega?.ability || commonAbility || allowedAbilities[0] || "Pressure",
    nature, sp, moves, isMega: Boolean(mega),
    source: "live", estimatedSp: Boolean(entry.spreadsEstimated || mcMetaInfo?.spreadsEstimated || !topSpread),
    formKey: stone ? `${species}::${stone}` : species
  };
}

// ============================================================================
// WORKSPACE SESSION PERSISTENCE (F5 / PAGE RELOAD)
// ============================================================================
// Team data and UI theme already have separate storage keys. Save ONLY the
// currently selected UI workspace here (never API keys, scanned images, etc.).
function getSavedWorkspace() {
  try {
    const data = JSON.parse(localStorage.getItem(STORAGE_KEY_WORKSPACE) || "null");
    return data && data.version === 1 && typeof data === "object" ? data : null;
  } catch (_) { return null; }
}

function clampWorkspaceNumber(value, min, max, fallback = 0) {
  const n = Number(value);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : fallback;
}

// Reload deliberately restores only the chosen tab and Builder's active slot.
// Damage Calculator and Speed Calc are temporary workspaces: both start blank
// after F5, even if older versions stored Pokémon / field conditions here.
function restoreWorkspaceState() {
  const saved = getSavedWorkspace();
  if (!saved) return null;
  isRestoringWorkspace = true;
  activeSlotIndex = clampWorkspaceNumber(saved.activeSlotIndex, 0, 5);
  activeMainTab = ["builder", "calc", "speed", "scanner"].includes(saved.tab)
    ? saved.tab : "builder";
  return saved;
}

function getWorkspaceState() {
  return {
    version: 1,
    tab: activeMainTab,
    activeSlotIndex,
    language: currentLang,
    scrollY: Math.max(0, Math.round(window.scrollY || 0))
    // Intentionally do not store calcState, sideFlags, speedSlots or Trick Room.
    // Team Builder has its own separate manual-save localStorage keys.
  };
}

function saveWorkspaceNow() {
  if (isRestoringWorkspace) return;
  clearTimeout(workspaceSaveTimer);
  workspaceSaveTimer = null;
  try { localStorage.setItem(STORAGE_KEY_WORKSPACE, JSON.stringify(getWorkspaceState())); }
  catch (_) { /* private browsing or disabled storage: the app remains usable */ }
}

function scheduleWorkspaceSave() {
  if (isRestoringWorkspace) return;
  clearTimeout(workspaceSaveTimer);
  workspaceSaveTimer = setTimeout(saveWorkspaceNow, 140);
}

function finishWorkspaceRestore(saved) {
  // Always reset both temporary calculators when the document loads.
  // Keeping their pages selected does not mean restoring their old Pokémon.
  calcState.activeSide = "p1";
  calcState.p1 = null;
  calcState.p2 = null;
  calcState.field = { isDoubles: true, weather: "None", terrain: "None" };
  speedSlots = [null, null, null];
  setCalcFormat(true);
  setFieldOption("weather", "None");
  setFieldOption("terrain", "None");
  document.querySelectorAll('#view-calc input[type="checkbox"][id^="side-"]')
    .forEach(el => { el.checked = false; });
  const trick = document.getElementById("speed-trick-room");
  if (trick) trick.checked = false;
  if (saved?.language === "en") setAppLanguage("en");

  renderCalcSideUI("p1");
  renderCalcSideUI("p2");
  switchMainTab(activeMainTab);
  runDamageCalculation();
  renderSpeedComparisonCards();
  isRestoringWorkspace = false;

  // The visible tab is restored before scrolling to its prior position.
  if (saved && Number.isFinite(Number(saved.scrollY))) {
    const y = Math.max(0, Number(saved.scrollY));
    try { if ('scrollRestoration' in history) history.scrollRestoration = 'manual'; } catch (_) {}
    requestAnimationFrame(() => requestAnimationFrame(() => window.scrollTo(0, y)));
    setTimeout(() => window.scrollTo(0, y), 180);
  }
}

function setupWorkspaceAutosave() {
  // Delegation survives repeated render of controls and drag sliders.
  document.addEventListener("click", scheduleWorkspaceSave);
  document.addEventListener("change", scheduleWorkspaceSave);
  document.addEventListener("input", (event) => {
    if (event.target.matches('input[type="range"],input[type="number"],select')) scheduleWorkspaceSave();
  });
  window.addEventListener("scroll", scheduleWorkspaceSave, { passive: true });
  window.addEventListener("pagehide", saveWorkspaceNow);
  document.addEventListener("visibilitychange", () => { if (document.hidden) saveWorkspaceNow(); });
}

// ============================================================================
// INITIALIZATION
// ============================================================================

document.addEventListener("DOMContentLoaded", () => {
  applyAppTheme(document.documentElement.classList.contains("light") ? "light" : "dark");
  mcMetaLoadCache();
  // Notify if the external dex is unreachable; never show fake base stats.
  const rosterReport = globalThis.CHAMPIONS_MC_ROSTER_REPORT;
  if (rosterReport && (rosterReport.missingSpecies.length || rosterReport.missingMegaStones.length)) {
    console.warn("Pokédex cũ loaded partially:", rosterReport);
    setTimeout(() => showToast(`Pokédex: ${rosterReport.selectableFormsLoaded}/${rosterReport.selectableFormsExpected} dạng có dữ liệu. Kiểm tra kết nối Showdown.`, "warn"), 1200);
  }
  loadTeamsFromStorage();
  const restoredWorkspace = restoreWorkspaceState();
  populateStaticDropdowns();
  setupItemImagePickers();
  setupAiImageDropZone();
  renderTeamSelector();
  renderTeamRibbon();
  renderActiveSlotEditor();
  syncTeamSaveStatus();

  // Initialize Damage Calc UI
  initCalcWorkspace();

  // Initialize 3-Slot Speed Workspace
  initSpeedWorkspace();
  finishWorkspaceRestore(restoredWorkspace);
  setupWorkspaceAutosave();
  mcMetaRefreshNotes();
  void mcMetaRefresh();

  // Load saved Gemini API Key
  const savedKey = localStorage.getItem(STORAGE_KEY_GEMINI_KEY);
  if (savedKey) {
    const keyInput = document.getElementById("ai-api-key");
    if (keyInput) keyInput.value = savedKey;
  }

  // Close custom move dropdown when clicking outside
  document.addEventListener("click", (e) => {
    if (!activeMoveDropdownId) return;
    if (!e.target.closest("[data-move-picker]")) {
      const prevSide = activeMoveDropdownId.split("-")[0];
      activeMoveDropdownId = null;
      if (prevSide === "p1" || prevSide === "p2") {
        renderCalcSideUI(prevSide);
      }
    }
  });

  // Keyboard shortcuts (Escape closes modals, Ctrl+V pastes image on AI Scanner)
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      activeMoveDropdownId = null;
      closePokemonPicker();
      closePasteModal();
      closeItemImagePicker();
    }
  });

  document.addEventListener("paste", (e) => {
    const scannerView = document.getElementById("view-scanner");
    if (!scannerView || scannerView.classList.contains("hidden")) return;
    const items = e.clipboardData?.items;
    if (!items) return;
    const pastedImages = [...items]
      .filter(item => item.type.startsWith("image/"))
      .map(item => item.getAsFile()).filter(Boolean);
    if (pastedImages.length) {
      e.preventDefault();
      processAiImageFiles(pastedImages);
    }
  });
});

// ============================================================================
// HELPERS: STATS, SPRITES (MEGA Z SUPPORT) & FORM RESOLUTION
// ============================================================================

// Verified Pokémon Champions artworks: the Showdown dex/gen5/home PNG paths
// do not expose these two forms. Using the correct URL directly prevents
// 8+ broken-image retries and visual blinking on every render.
const VERIFIED_CHAMPIONS_SPRITES = Object.freeze({
  "raichu-megax": "https://raw.githubusercontent.com/KevinToodlepoot/pokemon-champions-sprites/main/sprites/raichu-mega-x.png",
  "raichu-megay": "https://raw.githubusercontent.com/KevinToodlepoot/pokemon-champions-sprites/main/sprites/raichu-mega-y.png",
  "cobalion": "assets/regmd-sprites/cobalion.png",
  "cryogonal": "assets/regmd-sprites/cryogonal.png",
  "dondozo": "assets/regmd-sprites/dondozo.png",
  "flamigo": "assets/regmd-sprites/flamigo.png",
  "flygon": "assets/regmd-sprites/flygon.png",
  "grafaiai": "assets/regmd-sprites/grafaiai.png",
  "greninja-battle-bond": "assets/regmd-sprites/greninja-battle-bond.png",
  "grumpig": "assets/regmd-sprites/grumpig.png",
  "heatran-mega": "assets/regmd-sprites/heatran-mega.png",
  "heatran": "assets/regmd-sprites/heatran.png",
  "kecleon": "assets/regmd-sprites/kecleon.png",
  "latias-mega": "assets/regmd-sprites/latias-mega.png",
  "latias": "assets/regmd-sprites/latias.png",
  "latios-mega": "assets/regmd-sprites/latios-mega.png",
  "latios": "assets/regmd-sprites/latios.png",
  "porygon-z": "assets/regmd-sprites/porygon-z.png",
  "regice": "assets/regmd-sprites/regice.png",
  "regidrago": "assets/regmd-sprites/regidrago.png",
  "regieleki": "assets/regmd-sprites/regieleki.png",
  "regigigas": "assets/regmd-sprites/regigigas.png",
  "regirock": "assets/regmd-sprites/regirock.png",
  "registeel": "assets/regmd-sprites/registeel.png",
  "seviper": "assets/regmd-sprites/seviper.png",
  "tatsugiri-droopy-mega": "assets/regmd-sprites/tatsugiri-droopy-mega.png",
  "tatsugiri-droopy": "assets/regmd-sprites/tatsugiri-droopy.png",
  "tatsugiri-mega": "assets/regmd-sprites/tatsugiri-mega.png",
  "tatsugiri-stretchy-mega": "assets/regmd-sprites/tatsugiri-stretchy-mega.png",
  "tatsugiri-stretchy": "assets/regmd-sprites/tatsugiri-stretchy.png",
  "tatsugiri": "assets/regmd-sprites/tatsugiri.png",
  "terrakion": "assets/regmd-sprites/terrakion.png",
  "virizion": "assets/regmd-sprites/virizion.png",
  "zangoose": "assets/regmd-sprites/zangoose.png"
});

// Regulation M-D: prefer large transparent official artwork over the old 128px
// sprites. A local sprite is always the last fallback, including on offline PCs.
// IDs are Pokédex IDs, except the two established Mega-form IDs (10062/10063).
// Form-specific sprites are never substituted with their base form artwork.
const REG_MD_ARTWORK_IDS = Object.freeze({
  "cobalion": 638, "cryogonal": 615, "dondozo": 977,
  "flamigo": 973, "flygon": 330, "grafaiai": 945,
  "grumpig": 326, "heatran": 485, "kecleon": 352,
  "latias": 380, "latias-mega": 10062,
  "latios": 381, "latios-mega": 10063,
  "porygon-z": 474, "regice": 378, "regidrago": 895,
  "regieleki": 894, "regigigas": 486, "regirock": 377,
  "registeel": 379, "seviper": 336, "tatsugiri": 978,
  "terrakion": 639, "virizion": 640, "zangoose": 335
});
const REG_MD_FORM_ARTWORK = Object.freeze({
  "tatsugiri-droopy": "https://play.pokemonshowdown.com/sprites/home/tatsugiri-droopy.png",
  "tatsugiri-stretchy": "https://play.pokemonshowdown.com/sprites/home/tatsugiri-stretchy.png",
  "greninja-battle-bond": "https://play.pokemonshowdown.com/sprites/home/greninja-bond.png"
});
const REG_MD_ARTWORK_URLS = Object.freeze({
  ...Object.fromEntries(Object.entries(REG_MD_ARTWORK_IDS).map(([slug, id]) => [
    slug, `https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${id}.png`
  ])),
  ...REG_MD_FORM_ARTWORK
});

// Sprite fallback: several verified image libraries before a neutral placeholder.
// Do not silently replace Mega or patterned forms with the artwork of a DIFFERENT form.
function getSpriteUrl(spriteSlug) {
  if (REG_MD_ARTWORK_URLS[spriteSlug]) return REG_MD_ARTWORK_URLS[spriteSlug];
  if (VERIFIED_CHAMPIONS_SPRITES[spriteSlug]) return VERIFIED_CHAMPIONS_SPRITES[spriteSlug];
  const folder = /-megaz$/.test(spriteSlug) ? "gen5" : "dex";
  return `https://play.pokemonshowdown.com/sprites/${folder}/${spriteSlug}.png`;
}
function buildSpriteCandidates(primarySlug) {
  if (REG_MD_ARTWORK_URLS[primarySlug]) {
    const localFallback = VERIFIED_CHAMPIONS_SPRITES[primarySlug];
    // If the official-artwork host fails, use Pokémon HOME's art, then the
    // bundled local PNG. Preserve each species and form on every fallback.
    const alias = { "greninja-battle-bond": "greninja-bond" }[primarySlug] || primarySlug;
    return [...new Set([
      REG_MD_ARTWORK_URLS[primarySlug],
      `https://play.pokemonshowdown.com/sprites/home/${alias}.png`,
      localFallback
    ].filter(Boolean))];
  }
  // Mega Raichu and the new Heatran / Tatsugiri Mega images use exact known
  // assets. Do not show artwork from the wrong form when no HD file exists.
  if (VERIFIED_CHAMPIONS_SPRITES[primarySlug]) {
    return [VERIFIED_CHAMPIONS_SPRITES[primarySlug]];
  }
  const slugs = [primarySlug];
  // Different sprite hosts use -mega-z/-megaz and -mega-x/-megax.
  if (primarySlug.endsWith('-mega-z')) slugs.push(primarySlug.replace(/-mega-z$/, '-megaz'));
  if (primarySlug.endsWith('-megaz')) slugs.push(primarySlug.replace(/-megaz$/, '-mega-z'));
  if (/-mega-[xy]$/.test(primarySlug)) slugs.push(primarySlug.replace(/-mega-([xy])$/, '-mega$1'));
  if (/-mega[xy]$/.test(primarySlug)) slugs.push(primarySlug.replace(/-mega([xy])$/, '-mega-$1'));
  // Showdown short aliases vs Champions sprite pack's name slugs.
  const repoAlias = {
    'mrmime':'mr-mime','mrrime':'mr-rime',
    'tauros-paldeacombat':'tauros-paldea-combat',
    'tauros-paldeablaze':'tauros-paldea-blaze',
    'tauros-paldeaaqua':'tauros-paldea-aqua',
    'kommoo':'kommo-o'
  };
  const candidates = [];
  const folders = /-mega(?:-?[xyz])?$/.test(primarySlug) || /-megaz$/.test(primarySlug)
    ? ['gen5', 'dex', 'home', 'home-centered']
    : ['dex', 'home', 'home-centered', 'gen5'];
  // The primary sprite URL is already used by the <img> src.
  for (const slug of slugs) for (const folder of folders) {
    candidates.push(`https://play.pokemonshowdown.com/sprites/${folder}/${slug}.png`);
  }
  // Pokémon Champions-specific artwork (including additional Mega forms).
  const repo = 'https://raw.githubusercontent.com/KevinToodlepoot/pokemon-champions-sprites/main/sprites/';
  const repoSlugs = [...new Set([...slugs.map(slug => repoAlias[slug] || slug), ...slugs])];
  for (const slug of repoSlugs) candidates.push(repo + slug + '.png');
  // National Pokédex artwork is safe only for the unmodified base form.
  if (!primarySlug.includes('-')) {
    const mon = Object.values(POKEDEX_MC).find(p => p.sprite === primarySlug);
    if (mon && mon.dex > 0) {
      candidates.push(`https://raw.githubusercontent.com/PokeAPI/sprites/master/sprites/pokemon/other/official-artwork/${mon.dex}.png`);
    }
  }
  return [...new Set(candidates)];
}

function handleSpriteError(imgEl, primarySlug, fallbackSlug, baseSlug) {
  if (!imgEl.dataset.spriteCandidates) {
    imgEl.dataset.spriteCandidates = JSON.stringify(buildSpriteCandidates(primarySlug));
    imgEl.dataset.spriteCandidateIndex = '0';
  }
  const candidates = JSON.parse(imgEl.dataset.spriteCandidates);
  const next = Number(imgEl.dataset.spriteCandidateIndex || 0) + 1;
  if (next < candidates.length) {
    imgEl.dataset.spriteCandidateIndex = String(next);
    imgEl.src = candidates[next];
    return;
  }
  imgEl.onerror = null;
  imgEl.src = 'assets/pokemon-placeholder.svg';
  imgEl.title = `Chưa tìm thấy ảnh đúng dạng: ${primarySlug}`;
}
function buildSpriteImgHtml(form, sizeClass = "w-16 h-16", extraClass = "") {
  return `<img src="${getSpriteUrl(form.sprite)}" alt="${escapeHtml(form.displayName)}"
    class="${sizeClass} object-contain ${extraClass}"
    onerror="handleSpriteError(this, '${form.sprite}', '${form.fallbackSprite || form.baseSprite}', '${form.baseSprite}')" />`;
}
function setImgElementForm(imgEl, form) {
  if (!imgEl || !form) return;
  const correctUrl = getSpriteUrl(form.sprite);
  // A normal re-render of the same Pokémon must NOT reset its loaded image.
  // Assigning src repeatedly can cause a blank frame or visible flicker.
  if (imgEl.dataset.spriteSlug === form.sprite &&
      imgEl.currentSrc === correctUrl && imgEl.complete && imgEl.naturalWidth > 0) {
    imgEl.title = form.displayName;
    return;
  }
  imgEl.dataset.spriteSlug = form.sprite;
  delete imgEl.dataset.spriteCandidates;
  delete imgEl.dataset.spriteCandidateIndex;
  imgEl.onerror = function () {
    handleSpriteError(this, form.sprite, form.fallbackSprite || form.baseSprite, form.baseSprite);
  };
  // Do not restart the same in-flight image request unnecessarily.
  if (imgEl.getAttribute("src") !== correctUrl) imgEl.src = correctUrl;
  imgEl.title = form.displayName;
}

function getEffectiveForm(species, isMega, item) {
  const baseData = POKEDEX_MC[species] || POKEDEX_MC["Garchomp"];
  if (isMega && baseData.megas) {
    const megaObj =
      (item && baseData.megas[item]) ||
      baseData.megas[baseData.defaultMegaStone] ||
      Object.values(baseData.megas)[0];
    if (megaObj) {
      return {
        displayName: megaObj.name,
        sprite: megaObj.sprite,
        fallbackSprite: megaObj.fallbackSprite || baseData.sprite,
        baseSprite: baseData.sprite,
        types: megaObj.types,
        base: megaObj.base,
        ability: megaObj.ability,
        isMegaActive: true
      };
    }
  }
  return {
    displayName: baseData.formLabel || species,
    sprite: baseData.sprite,
    fallbackSprite: baseData.sprite,
    baseSprite: baseData.sprite,
    types: baseData.types,
    base: baseData.base,
    ability: null,
    isMegaActive: false
  };
}

function getNatureMultiplier(natureName, statKey) {
  const nat = NATURES[natureName];
  if (!nat || statKey === "hp") return 1.0;
  if (nat.plus === statKey) return 1.1;
  if (nat.minus === statKey) return 0.9;
  return 1.0;
}

// Level 50 Stat Calculation with Fixed 31 IVs and Stat Points (0-32 SP)
function calculateLv50Stat(statKey, baseVal, spVal, natureName) {
  const sp = Math.max(0, Math.min(32, parseInt(spVal, 10) || 0));
  if (statKey === "hp") {
    if (baseVal === 1) return 1;
    return baseVal + 75 + sp;
  }
  const mult = getNatureMultiplier(natureName, statKey);
  return Math.floor((baseVal + 20 + sp) * mult);
}

function spToEvEquivalent(spVal) {
  const sp = Math.max(0, Math.min(32, parseInt(spVal, 10) || 0));
  return sp === 0 ? 0 : 4 + (sp - 1) * 8;
}

function evToSpEquivalent(evVal) {
  const ev = Math.max(0, Math.min(252, parseInt(evVal, 10) || 0));
  if (ev <= 0) return 0;
  return Math.min(32, Math.max(1, Math.floor((ev + 4) / 8)));
}

function getStageMultiplier(stage) {
  const s = Math.max(-6, Math.min(6, parseInt(stage, 10) || 0));
  if (s >= 0) return (2 + s) / 2;
  return 2 / (2 - s);
}

function renderTypeBadgesHtml(types) {
  return (types || [])
    .map((t) => `<span class="type-badge type-${t}">${t}</span>`)
    .join("");
}

function showToast(message, type = "info") {
  const container = document.getElementById("toast-container");
  if (!container) return;
  const colors = {
    info: "bg-slate-900/95 border-sky-500/50 text-sky-200",
    success: "bg-slate-900/95 border-emerald-500/50 text-emerald-300",
    warn: "bg-slate-900/95 border-amber-500/50 text-amber-300",
    error: "bg-slate-900/95 border-rose-500/50 text-rose-300"
  };
  const el = document.createElement("div");
  el.className = `toast-enter px-4 py-2.5 rounded-xl border text-xs font-semibold shadow-xl backdrop-blur-md ${colors[type] || colors.info}`;
  el.textContent = message;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = "0";
    el.style.transition = "opacity 0.25s ease";
    setTimeout(() => el.remove(), 260);
  }, 2600);
}

// ============================================================================
// VISUAL POKÉMON GRID PICKER MODAL (SHARED BY SPEED, DAMAGE CALC & BUILDER)
// ============================================================================

function openPokemonPicker(target) {
  pickerTarget = target;
  pickerFilterTab = "all";
  updatePickerFilterButtons();

  const modal = document.getElementById("pokemon-picker-modal");
  const searchInput = document.getElementById("picker-search-input");
  const showMegaChk = document.getElementById("picker-show-mega-forms");

  if (searchInput) searchInput.value = "";
  if (showMegaChk) showMegaChk.checked = false;

  const countAllEl = document.getElementById("picker-count-all");
  if (countAllEl) countAllEl.textContent = Object.keys(POKEDEX_MC).filter(n => n !== 'Aegislash-Blade').length;

  renderPokemonPickerGrid();
  modal.classList.remove("hidden");
  setTimeout(() => searchInput?.focus(), 40);
}

function closePokemonPicker() {
  const modal = document.getElementById("pokemon-picker-modal");
  if (modal) modal.classList.add("hidden");
  pickerTarget = null;
}

function setPickerFilter(tab) {
  pickerFilterTab = tab;
  updatePickerFilterButtons();
  renderPokemonPickerGrid();
}

function updatePickerFilterButtons() {
  ["all", "mega", "team", "md"].forEach((t) => {
    const btn = document.getElementById(`picker-tab-${t}`);
    if (!btn) return;
    if (t === pickerFilterTab) {
      btn.className = "px-3 py-1 rounded-full font-bold bg-sky-500 text-slate-950 transition";
    } else {
      btn.className = "px-3 py-1 rounded-full font-bold bg-slate-800 text-slate-300 hover:text-white transition";
    }
  });
}

function renderPokemonPickerGrid() {
  const grid = document.getElementById("picker-grid-container");
  if (!grid) return;

  const query = (document.getElementById("picker-search-input")?.value || "").trim().toLowerCase();
  const showMegaForms = document.getElementById("picker-show-mega-forms")?.checked || false;
  const teamSpeciesSet = new Set((getCurrentTeam()?.slots || []).filter(Boolean).map((s) => s.species));

  let entries = [];
  Object.keys(POKEDEX_MC)
    .sort()
    .forEach((species) => {
      if (species === 'Aegislash-Blade') return; // in-battle transformation, not a selectable team species
      const data = POKEDEX_MC[species];
      if (pickerFilterTab === "mega" && !data.megas) return;
      if (pickerFilterTab === "team" && !teamSpeciesSet.has(species)) return;
      if (pickerFilterTab === "md" && data.regulationAdded !== "M-D") return;

      entries.push({
        species,
        isMega: false,
        megaStone: null,
        displayName: data.formLabel || species,
        sprite: data.sprite,
        fallbackSprite: data.sprite,
        baseSprite: data.sprite,
        types: data.types,
        hasMega: Boolean(data.megas)
      });

      if ((showMegaForms || pickerFilterTab === "mega" || pickerFilterTab === "md" || query.includes("mega")) && data.megas) {
        Object.entries(data.megas).forEach(([stoneName, mObj]) => {
          entries.push({
            species,
            isMega: true,
            megaStone: stoneName,
            displayName: mObj.name,
            sprite: mObj.sprite,
            fallbackSprite: mObj.fallbackSprite || data.sprite,
            baseSprite: data.sprite,
            types: mObj.types,
            hasMega: true
          });
        });
      }
    });

  if (query) {
    entries = entries.filter(
      (e) =>
        e.displayName.toLowerCase().includes(query) ||
        e.species.toLowerCase().includes(query) ||
        e.types.some((t) => t.toLowerCase().includes(query))
    );
  }

  if (entries.length === 0) {
    grid.innerHTML = `<div class="col-span-full py-12 text-center text-sm text-slate-400">Không tìm thấy Pokémon phù hợp với từ khóa "${escapeHtml(query)}".</div>`;
    return;
  }

  grid.innerHTML = entries
    .map((item) => {
      const stoneArg = item.megaStone ? `'${item.megaStone.replace(/'/g, "\\'")}'` : "null";
      return `
        <button type="button"
          onclick="selectPokemonFromPicker('${item.species.replace(/'/g, "\\'")}', ${item.isMega}, ${stoneArg})"
          class="group bg-slate-950/85 hover:bg-slate-800/95 border border-slate-800 hover:border-sky-400 rounded-2xl p-2.5 flex flex-col items-center text-center transition relative">
          ${
            item.isMega
              ? `<span class="absolute top-1.5 right-1.5 px-1.5 py-0.2 rounded bg-pink-500/20 border border-pink-500/40 text-[9px] font-extrabold text-pink-300">MEGA</span>`
              : item.hasMega
                ? `<span class="absolute top-1.5 right-1.5 w-2 h-2 rounded-full bg-pink-400/70" title="Có dạng Mega"></span>`
                : ""
          }
          <div class="w-16 h-16 flex items-center justify-center mb-1">
            ${buildSpriteImgHtml(item, "w-16 h-16", "group-hover:scale-105 transition-transform")}
          </div>
          ${POKEDEX_MC[item.species]?.outOfRegMC && POKEDEX_MC[item.species]?.regulationAdded !== 'M-D' ? '<span class="text-[9px] text-amber-400">Ngoài M-D · tham khảo</span>' : ''}
          <div class="text-xs font-bold text-slate-100 group-hover:text-white truncate w-full" title="${escapeHtml(item.displayName)}">
            ${escapeHtml(item.displayName)}
          </div>
        </button>
      `;
    })
    .join("");
}

function selectPokemonFromPicker(species, isMega, megaStone) {
  if (!pickerTarget) return;
  const target = { ...pickerTarget };
  closePokemonPicker();

  if (target.mode === "builder") {
    applyPopularBuilderSet(species, Boolean(isMega), megaStone);
  } else if (target.mode === "calc") {
    // Set the full species/form profile atomically so the old set cannot leak.
    applyPopularCalcSet(target.side || "p1", species, Boolean(isMega), megaStone);
  } else if (target.mode === "speed") {
    const slotIdx = target.slotIdx ?? 0;
    const dexData = POKEDEX_MC[species] || POKEDEX_MC["Arcanine"];
    speedSlots[slotIdx] = createSpeedCardObj(species, {
      isMega: Boolean(isMega && dexData.megas),
      megaStone: megaStone || dexData.defaultMegaStone || null,
      sp: 0,
      natureMode: "neutral",
      stage: 0
    });
    renderSpeedComparisonCards();
  }
}

// ============================================================================
// NAVIGATION & LANGUAGE
// ============================================================================

function switchMainTab(tabName) {
  if (!["builder", "calc", "speed", "scanner"].includes(tabName)) return;
  activeMainTab = tabName;
  activeMoveDropdownId = null;
  const tabs = ["builder", "calc", "speed", "scanner"];
  tabs.forEach((t) => {
    const view = document.getElementById(`view-${t}`);
    const btn = document.getElementById(`nav-${t}`);
    if (!view || !btn) return;
    if (t === tabName) {
      view.classList.remove("hidden");
      btn.classList.add("bg-sky-500", "text-slate-950", "shadow");
      btn.classList.remove("text-slate-300", "hover:text-white");
    } else {
      view.classList.add("hidden");
      btn.classList.remove("bg-sky-500", "text-slate-950", "shadow");
      btn.classList.add("text-slate-300", "hover:text-white");
    }
  });

  if (tabName === "calc") {
    runDamageCalculation();
  } else if (tabName === "speed") {
    renderSpeedComparisonCards();
  }
}

const I18N_DICT = {
  vi: {
    tabBuilder: "Team Builder",
    tabCalc: "Damage Calc",
    tabSpeed: "Đo Speed",
    tabScanner: "AI Quét Ảnh",
    currentTeam: "Đội hình:",
    btnNewTeam: "Tạo mới",
    btnSaveTeam: "Lưu",
    btnClone: "Nhân bản",
    btnImport: "Nhập Showdown",
    btnExportRank: "Xuất Rank (Full SP/EVs)",
    btnExportOTS: "Xuất Giải OTS (Giấu EVs)",
    lblItem: "Vật phẩm (Item)",
    lblAbility: "Đặc tính (Ability)",
    lblPreset: "Preset SP nhanh (Max 66)",
    lblMoves: "Bộ chiêu thức (4 Moves)",
    moveHint: "Chọn 4 chiêu cho Reg M-D (kiểm tra tính hợp lệ theo Pokémon)",
    btnClearSlot: "Đặt lại Slot",
    lblStatsTitle: "Chỉ số & Phân bổ Stat Points (SP)",
    lblStatsSub: "Tối đa 32 SP/chỉ số • Cố định 31 IVs (Lv.50)",
    lblNature: "Tính cách (Nature)"
  },
  en: {
    tabBuilder: "Team Builder",
    tabCalc: "Damage Calc",
    tabSpeed: "Speed Calc",
    tabScanner: "AI Team Scan",
    currentTeam: "Team:",
    btnNewTeam: "New",
    btnSaveTeam: "Save",
    btnClone: "Clone",
    btnImport: "Import Paste",
    btnExportRank: "Export Ranked (Full)",
    btnExportOTS: "Export OTS (No EVs)",
    lblItem: "Held Item",
    lblAbility: "Ability",
    lblPreset: "Quick SP Preset (Max 66)",
    lblMoves: "Moveset (4 Moves)",
    moveHint: "Select 4 moves for Regulation M-D",
    btnClearSlot: "Reset Slot",
    lblStatsTitle: "Stats & Stat Points (SP)",
    lblStatsSub: "Max 32 SP/stat • Fixed 31 IVs (Lv.50)",
    lblNature: "Nature"
  }
};

function setAppLanguage(lang) {
  currentLang = lang === "en" ? "en" : "vi";
  const dict = I18N_DICT[currentLang];
  document.querySelectorAll("[data-i18n]").forEach((el) => {
    const key = el.getAttribute("data-i18n");
    if (dict[key]) el.textContent = dict[key];
  });
}

function toggleLanguage() {
  setAppLanguage(currentLang === "vi" ? "en" : "vi");
  scheduleWorkspaceSave();
  showToast(currentLang === "vi" ? "Đã chuyển sang Tiếng Việt" : "Switched to English");
}

// ============================================================================
// TEAM STORAGE & CRUD
// ============================================================================

function cloneDeep(obj) {
  return JSON.parse(JSON.stringify(obj));
}

function createEmptySlot() {
  return {
    species: "Incineroar",
    gender: "M",
    item: "Sitrus Berry",
    ability: "Intimidate",
    nature: "Careful",
    isMega: false,
    sp: { hp: 32, atk: 0, def: 14, spa: 0, spd: 20, spe: 0 },
    moves: ["Fake Out", "Flare Blitz", "Knock Off", "Parting Shot"]
  };
}

const REG_MC_ITEM_ALIASES = Object.freeze({
  Chimechonite: "Chimechite",
  Excadrillite: "Excadrite",
  Golisopodite: "Golisopite"
});

function migrateSavedRegMcItems(teamList) {
  let changed = 0;
  for (const team of teamList) {
    for (const mon of team.slots || []) {
      if (!mon) continue;
      // Old builds could have items from Scarlet/Violet not obtainable in Champions M-C.
      const original = mon.item || "None";
      const corrected = REG_MC_ITEM_ALIASES[original] || original;
      const next = ITEMS_MC.includes(corrected) ? corrected : "None";
      if (mon.item !== next) {
        mon.item = next;
        changed++;
      }
      // Preserve the intended Mega form whenever its legacy stone was renamed.
      const dex = POKEDEX_MC[mon.species];
      if (mon.isMega && dex?.megas && !dex.megas[mon.item]) {
        mon.item = dex.defaultMegaStone;
        changed++;
      }
    }
  }
  return changed;
}

function loadTeamsFromStorage() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY_TEAMS);
    const savedActive = localStorage.getItem(STORAGE_KEY_ACTIVE_TEAM);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed) && parsed.length > 0) {
        teams = parsed;
        activeTeamId = teams.some((t) => t.id === savedActive) ? savedActive : teams[0].id;
        const updatedItems = migrateSavedRegMcItems(teams);
        if (updatedItems) {
          saveTeamsToStorage();
          showToast(`Đã cập nhật ${updatedItems} vật phẩm sang danh sách M-D. Hãy kiểm tra lại đội hình.`, "warn");
        }
        return;
      }
    }
  } catch (err) {
    console.warn("Storage load failed:", err);
  }

  const defaultId = "team_" + Date.now();
  teams = [
    {
      id: defaultId,
      name: "Demo Mega Garchomp-Z Balance",
      slots: cloneDeep(DEFAULT_SAMPLE_TEAM)
    }
  ];
  activeTeamId = defaultId;
  saveTeamsToStorage();
}

// Editing changes only the in-memory draft. This function is called by every
// existing edit flow (Pokémon, moves, items, SP, import and team actions).
// It MUST NOT write team data to localStorage: only the Save button does that.
function saveTeamsToStorage() {
  hasUnsavedTeamChanges = true;
  syncTeamSaveStatus();
}

function syncTeamSaveStatus() {
  const status = document.getElementById("team-save-status");
  const button = document.getElementById("btn-save-team");
  if (status) {
    status.textContent = hasUnsavedTeamChanges ? "Chưa lưu" : "Đã lưu";
    status.className = hasUnsavedTeamChanges
      ? "text-[11px] font-bold text-amber-400 whitespace-nowrap"
      : "text-[11px] font-semibold text-emerald-400 whitespace-nowrap";
  }
  if (button) {
    button.disabled = !hasUnsavedTeamChanges;
    button.title = hasUnsavedTeamChanges ? "Lưu các thay đổi đội hình" : "Không có thay đổi mới";
  }
}

// Save is explicit: one click commits the draft list, including newly created,
// duplicated or removed teams. Other workspace settings keep their own autosave.
function saveCurrentTeam() {
  const current = getCurrentTeam();
  if (!current) return;
  const input = document.getElementById("team-name-input");
  const cleanName = (input?.value ?? current.name).trim() || "Untitled Reg M-D Team";
  if (current.name !== cleanName) current.name = cleanName;
  try {
    localStorage.setItem(STORAGE_KEY_TEAMS, JSON.stringify(teams));
    localStorage.setItem(STORAGE_KEY_ACTIVE_TEAM, activeTeamId);
    hasUnsavedTeamChanges = false;
    renderTeamSelector();
    syncTeamSaveStatus();
    showToast("Đã lưu đội hình!", "success");
  } catch (err) {
    console.warn("Team save failed:", err);
    hasUnsavedTeamChanges = true;
    syncTeamSaveStatus();
    showToast("Không lưu được đội hình trên trình duyệt.", "error");
  }
}

// Persist a tab/selection preference, but never unsaved team content.
function persistSavedTeamSelection(id) {
  try {
    const stored = JSON.parse(localStorage.getItem(STORAGE_KEY_TEAMS) || "[]");
    if (Array.isArray(stored) && stored.some(t => t.id === id)) {
      localStorage.setItem(STORAGE_KEY_ACTIVE_TEAM, id);
    }
  } catch (_) { /* optional preference */ }
}

window.addEventListener("beforeunload", event => {
  if (!hasUnsavedTeamChanges) return;
  event.preventDefault();
  event.returnValue = "";
});

function getCurrentTeam() {
  return teams.find((t) => t.id === activeTeamId) || teams[0];
}

function getCurrentPokemon() {
  const team = getCurrentTeam();
  return team?.slots?.[activeSlotIndex] || null;
}

function populateStaticDropdowns() {
  const toOptions = (items) => items.map(it => `<option value="${it}">${it}</option>`).join("");
  const itemsHtml = `<option value="None">— Không có vật phẩm —</option>` +
    `<optgroup label="Vật phẩm M-D (${REG_MC_HELD_ITEMS.length})">${toOptions(REG_MC_HELD_ITEMS)}</optgroup>` +
    `<optgroup label="Mega Stone M-D (${REG_MC_MEGA_STONES.length})">${toOptions(REG_MC_MEGA_STONES)}</optgroup>`;
  ["sel-item", "calc-p1-item", "calc-p2-item"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = itemsHtml;
  });

  const naturesHtml = Object.entries(NATURES)
    .map(([key, obj]) => `<option value="${key}">${obj.label}</option>`)
    .join("");
  ["sel-nature", "calc-p1-nature", "calc-p2-nature"].forEach((id) => {
    const el = document.getElementById(id);
    if (el) el.innerHTML = naturesHtml;
  });
}

function renderTeamSelector() {
  const sel = document.getElementById("team-selector");
  const nameInput = document.getElementById("team-name-input");
  const team = getCurrentTeam();
  if (!sel || !team) return;

  sel.innerHTML = teams
    .map((t) => `<option value="${t.id}" ${t.id === team.id ? "selected" : ""}>${escapeHtml(t.name)}</option>`)
    .join("");

  if (nameInput) nameInput.value = team.name;
}

function selectTeam(id) {
  if (!teams.some(t => t.id === id)) return;
  activeTeamId = id;
  activeSlotIndex = 0;
  persistSavedTeamSelection(id);
  renderTeamSelector();
  renderTeamRibbon();
  renderActiveSlotEditor();
}

function renameCurrentTeam(newName) {
  const team = getCurrentTeam();
  if (!team || team.name === newName) return;
  team.name = newName;
  saveTeamsToStorage();
  const selectedOption = document.querySelector("#team-selector option:checked");
  if (selectedOption) selectedOption.textContent = newName.trim() || "Đội hình chưa đặt tên";
}

function createNewTeam() {
  const newId = "team_" + Date.now();
  // New teams begin with six genuinely empty slots. The sample team is only
  // used for the initial demo, never when the user explicitly clicks New.
  const newSlots = Array(6).fill(null);
  teams.push({
    id: newId,
    name: `Team Reg M-D #${teams.length + 1}`,
    slots: newSlots
  });
  activeTeamId = newId;
  activeSlotIndex = 0;
  saveTeamsToStorage();
  renderTeamSelector();
  renderTeamRibbon();
  renderActiveSlotEditor();
  showToast("Đội hình mới đang chờ lưu. Nhấn Lưu để giữ lại khi F5.", "info");
}

function duplicateCurrentTeam() {
  const current = getCurrentTeam();
  if (!current) return;
  const copyId = "team_" + Date.now();
  teams.push({
    id: copyId,
    name: `${current.name} (Copy)`,
    slots: cloneDeep(current.slots)
  });
  activeTeamId = copyId;
  saveTeamsToStorage();
  renderTeamSelector();
  renderTeamRibbon();
  renderActiveSlotEditor();
  showToast("Đã nhân bản tạm thời. Nhấn Lưu để giữ lại.", "info");
}

function deleteCurrentTeam() {
  if (teams.length <= 1) {
    showToast("Phải giữ lại ít nhất 1 đội hình!", "warn");
    return;
  }
  teams = teams.filter((t) => t.id !== activeTeamId);
  activeTeamId = teams[0].id;
  activeSlotIndex = 0;
  saveTeamsToStorage();
  renderTeamSelector();
  renderTeamRibbon();
  renderActiveSlotEditor();
  showToast("Đã xóa trong bản nháp. Nhấn Lưu để xác nhận.", "info");
}

// ============================================================================
// TEAM BUILDER UI & SP ALLOCATION
// ============================================================================

function renderTeamRibbon() {
  const container = document.getElementById("team-slots-ribbon");
  const team = getCurrentTeam();
  if (!container || !team) return;

  container.innerHTML = team.slots
    .map((mon, idx) => {
      const isSelected = idx === activeSlotIndex;
      if (!mon) {
        return `
          <button type="button" onclick="selectSlot(${idx})"
            aria-label="Slot ${idx + 1}: Chọn Pokémon"
            class="slot-card slot-card-empty text-left p-2.5 rounded-2xl border ${isSelected ? "active-slot" : "border-slate-800 bg-slate-900/70 hover:border-slate-700"} flex flex-col justify-center items-center gap-1.5">
            <span class="text-[10px] font-semibold text-slate-500">#${idx + 1}</span>
            <span class="text-xs font-bold text-slate-300">+ Chọn Pokémon</span>
          </button>
        `;
      }
      const form = getEffectiveForm(mon.species, mon.isMega, mon.item);
      const usedSp = STAT_KEYS.reduce((acc, k) => acc + (mon.sp[k] || 0), 0);
      return `
        <button type="button" onclick="selectSlot(${idx})"
          class="slot-card text-left p-2.5 rounded-2xl border ${isSelected ? "active-slot" : "border-slate-800 bg-slate-900/70 hover:border-slate-700"} flex items-center gap-2.5">
          <div class="w-12 h-12 rounded-xl bg-slate-950/80 border border-slate-800 flex items-center justify-center shrink-0 relative">
            ${buildSpriteImgHtml(form, "w-10 h-10")}
            ${form.isMegaActive ? `<span class="absolute -top-1 -right-1 text-[9px] px-1 rounded bg-pink-500 text-white font-extrabold">M</span>` : ""}
          </div>
          <div class="min-w-0 flex-1">
            <div class="flex items-center justify-between gap-1">
              <span class="text-[10px] font-bold text-slate-500">#${idx + 1}</span>
              <span data-team-sp-usage class="text-[10px] font-mono ${usedSp === 66 ? "text-emerald-400" : "text-amber-400"}">${usedSp}/66 SP</span>
            </div>
            <div class="text-xs font-extrabold text-white truncate">${escapeHtml(form.displayName)}</div>
            <div class="text-[11px] text-slate-400 truncate">${escapeHtml(mon.item || "No Item")}</div>
          </div>
        </button>
      `;
    })
    .join("");
}

function selectSlot(idx) {
  if (!Number.isInteger(idx) || idx < 0 || idx > 5) return;
  const previous = activeSlotIndex;
  activeSlotIndex = idx;
  // Only change the selected border. Rebuilding the entire ribbon discarded
  // six <img> elements and caused Mega Raichu sprites to flash/reload.
  const cards = document.querySelectorAll("#team-slots-ribbon .slot-card");
  if (cards.length === 6 && cards[previous] && cards[idx]) {
    const idleClasses = ["border-slate-800", "bg-slate-900/70", "hover:border-slate-700"];
    cards[previous].classList.remove("active-slot");
    cards[previous].classList.add(...idleClasses);
    cards[idx].classList.remove(...idleClasses);
    cards[idx].classList.add("active-slot");
  } else {
    renderTeamRibbon();
  }
  renderActiveSlotEditor();
  if (!getCurrentPokemon()) openPokemonPicker({ mode: "builder" });
}

function renderActiveSlotEditor() {
  const mon = getCurrentPokemon();
  const editor = document.getElementById("active-slot-editor");
  const emptyPanel = document.getElementById("empty-slot-panel");
  if (editor) editor.classList.toggle("hidden", !mon);
  if (emptyPanel) emptyPanel.classList.toggle("hidden", Boolean(mon));
  const emptySlotNumber = document.getElementById("empty-slot-number");
  if (emptySlotNumber) emptySlotNumber.textContent = String(activeSlotIndex + 1);
  if (!mon) return;
  const dexData = POKEDEX_MC[mon.species] || POKEDEX_MC["Garchomp"];
  const form = getEffectiveForm(mon.species, mon.isMega, mon.item);

  document.getElementById("editor-slot-num").textContent = activeSlotIndex + 1;
  setImgElementForm(document.getElementById("editor-sprite"), form);
  document.getElementById("editor-types").innerHTML = renderTypeBadgesHtml(form.types);

  const speciesLabelEl = document.getElementById("builder-species-label");
  if (speciesLabelEl) speciesLabelEl.textContent = mon.species;
  const buildNote = document.getElementById("builder-preset-note");
  if (buildNote) {
    buildNote.textContent = mon.presetSource === "live" ? "Meta M-D · trận đấu Showdown"
      : mon.presetSource === "smogon" ? "Build tham khảo M-C 10/2026"
      : mon.presetSource === "suggested" ? "Build gợi ý theo chỉ số" : "Build tùy chỉnh";
  }

  document.getElementById("input-gender").value = mon.gender || "";
  document.getElementById("sel-item").value = mon.item || "None";
  syncItemPicker("sel-item");
  document.getElementById("sel-nature").value = mon.nature || "Serious";

  const selAbility = document.getElementById("sel-ability");
  const baseAbilities = dexData.abilities || ["Pressure"];
  if (!baseAbilities.includes(mon.ability)) {
    mon.ability = baseAbilities[0];
  }
  selAbility.innerHTML = baseAbilities
    .map((ab) => {
      const label = form.isMegaActive && form.ability
        ? `${ab} → [Mega: ${form.ability}]`
        : ab;
      return `<option value="${ab}" ${mon.ability === ab ? "selected" : ""}>${label}</option>`;
    })
    .join("");

  const btnMega = document.getElementById("btn-mega");
  if (dexData.megas) {
    btnMega.disabled = false;
    btnMega.className = `h-11 w-full justify-center px-2 rounded-xl border text-xs font-extrabold transition flex items-center gap-1 ${
      form.isMegaActive ? "mega-btn-active" : "mega-btn-ready"
    }`;
  } else {
    btnMega.disabled = true;
    btnMega.className = "h-11 w-full justify-center px-2 rounded-xl border text-xs font-extrabold transition flex items-center gap-1 mega-btn-disabled";
  }

  const movesContainer = document.getElementById("moves-inputs-container");
  const allMoveNames = Object.keys(MOVES_DB).sort();
  movesContainer.innerHTML = [0, 1, 2, 3]
    .map((mIdx) => {
      const currentMove = mon.moves[mIdx] ?? "";
      if (currentMove && !MOVES_DB[currentMove]) mcMetaVerifiedMove(currentMove);
      const moveMeta = MOVES_DB[currentMove] || { type: "Normal", bp: 0, cat: "Status" };
      const missingOption = !currentMove
        ? '<option value="" selected>— Chọn chiêu —</option>'
        : !MOVES_DB[currentMove]
          ? `<option value="${escapeHtml(currentMove)}" selected>⚠ ${escapeHtml(currentMove)} (chưa có dữ liệu)</option>`
          : "";
      const optionsHtml = missingOption + allMoveNames
        .map((mv) => `<option value="${escapeHtml(mv)}" ${mv === currentMove ? "selected" : ""}>${escapeHtml(mv)} (${MOVES_DB[mv].type} · ${MOVES_DB[mv].bp || "-"})</option>`)
        .join("");
      return `
        <div class="flex items-center gap-2 bg-slate-900/90 border border-slate-700/80 rounded-xl p-1.5">
          <span class="type-badge type-${moveMeta.type} shrink-0 w-16 text-center">${moveMeta.type}</span>
          <select onchange="updateActiveMove(${mIdx}, this.value)" class="w-full bg-transparent text-xs sm:text-sm font-semibold text-white focus:outline-none">
            ${optionsHtml}
          </select>
        </div>
      `;
    })
    .join("");

  renderBuilderStatsTable();
}

function renderBuilderStatsTable() {
  const mon = getCurrentPokemon();
  if (!mon) return;
  const form = getEffectiveForm(mon.species, mon.isMega, mon.item);
  const nat = NATURES[mon.nature] || NATURES.Serious;

  const totalUsed = STAT_KEYS.reduce((sum, k) => sum + (mon.sp[k] || 0), 0);
  const remaining = 66 - totalUsed;
  const badge = document.getElementById("sp-remaining-badge");
  if (badge) {
    badge.textContent = `${remaining} / 66`;
    badge.className = `font-mono text-sm font-bold ${
      remaining === 0 ? "text-emerald-400" : remaining > 0 ? "text-amber-400" : "text-rose-400"
    }`;
  }

  const container = document.getElementById("stats-rows-container");
  container.innerHTML = STAT_KEYS.map((k) => {
    const baseVal = form.base[k];
    const spVal = mon.sp[k] || 0;
    const evEq = spToEvEquivalent(spVal);
    const finalStat = calculateLv50Stat(k, baseVal, spVal, mon.nature);
    const natMark = nat.plus === k ? `<span class="text-rose-400 font-bold">+</span>` : nat.minus === k ? `<span class="text-sky-400 font-bold">-</span>` : "";

    return `
      <div data-builder-sp-row="${k}" class="grid grid-cols-12 gap-1.5 items-center bg-slate-900/60 px-2.5 py-1.5 rounded-xl border border-slate-800/80">
        <div class="col-span-2 text-xs font-bold text-slate-200">${STAT_LABELS[k]}${natMark}</div>
        <div class="col-span-1 text-center font-mono text-xs text-slate-400">${baseVal}</div>
        <div class="col-span-5 flex items-center gap-1.5">
          <input data-builder-sp-slider type="range" min="0" max="32" step="1" value="${spVal}"
            oninput="updateStatSP('${k}', this.value)"
            onpointerdown="beginBuilderSpDrag(event, '${k}')"
            onpointermove="moveBuilderSpDrag(event)"
            onpointerup="endBuilderSpDrag(event)"
            onpointercancel="endBuilderSpDrag(event)"
            class="sp-slider w-full builder-sp-drag-slider" aria-label="${STAT_LABELS[k]} Stat Points" />
          <input data-builder-sp-number type="number" min="0" max="32" step="1" value="${spVal}" onchange="updateStatSP('${k}', this.value)" class="w-11 bg-slate-950 border border-slate-700 rounded px-1 py-0.5 text-center font-mono text-xs font-bold text-sky-300" />
        </div>
        <div data-builder-ev-value class="col-span-2 text-center font-mono text-[11px] text-slate-400">${evEq}</div>
        <div data-builder-final-stat class="col-span-2 text-right font-mono text-sm font-extrabold text-white">${finalStat}</div>
      </div>
    `;
  }).join("");
  updateBuilderSpLive();
}

// Apply common M-C set when a species/form is chosen or when the user taps
// "↻ Build phổ biến". Does not overwrite other team slots or auto-save the team.
function applyPopularBuilderSet(species, isMega = false, megaStone = null) {
  const team = getCurrentTeam();
  const mon = getCurrentPokemon();
  const chosenSpecies = species || mon?.species;
  const dex = POKEDEX_MC[chosenSpecies];
  if (!team || !dex) return;
  const megaEnabled = Boolean(isMega && dex.megas);
  const stone = megaEnabled && dex.megas[megaStone] ? megaStone :
    megaEnabled ? dex.defaultMegaStone : null;
  const preset = getCalcSuggestedSet(chosenSpecies, Boolean(stone), stone);
  // In Team Builder the held Ability is the BASE ability. A Mega's effective
  // Ability is resolved automatically in getEffectiveForm, so don't store it here.
  const ability = (dex.abilities || []).includes(preset.ability)
    ? preset.ability : (dex.abilities?.[0] || "Pressure");
  team.slots[activeSlotIndex] = {
    species: chosenSpecies, gender: mon?.species === chosenSpecies ? (mon.gender || "") : "",
    item: stone || preset.item, ability, nature: preset.nature, isMega: Boolean(stone),
    sp: { ...preset.sp }, moves: [...preset.moves], presetSource: preset.source,
    presetEdited: false
  };
  saveTeamsToStorage(); // Manual Save remains required.
  renderTeamRibbon();
  renderActiveSlotEditor();
}

function restorePopularBuilderSet() {
  const mon = getCurrentPokemon();
  if (!mon) return;
  applyPopularBuilderSet(mon.species, Boolean(mon.isMega), mon.item);
  showToast("Đã nạp build gợi ý. Nhấn Lưu để ghi đội hình.", "info");
}

function changeActiveSpecies(newSpecies) {
  if (!POKEDEX_MC[newSpecies]) return;
  applyPopularBuilderSet(newSpecies, false, null);
}

function updateActivePokemon(key, value) {
  const mon = getCurrentPokemon();
  if (!mon) return;
  mon[key] = value;
  mon.presetEdited = true;

  if (key === "item") {
    const dexData = POKEDEX_MC[mon.species];
    if (dexData && dexData.megas && dexData.megas[value]) {
      mon.isMega = true;
    } else {
      mon.isMega = false;
    }
  }

  saveTeamsToStorage();
  renderTeamRibbon();
  renderActiveSlotEditor();
}

function updateActiveMove(moveIdx, moveName) {
  const mon = getCurrentPokemon();
  if (!mon) return;
  mon.moves[moveIdx] = moveName;
  mon.presetEdited = true;
  saveTeamsToStorage();
  renderActiveSlotEditor();
}

function toggleMegaForm() {
  const mon = getCurrentPokemon();
  const dexData = POKEDEX_MC[mon.species];
  if (!mon || !dexData || !dexData.megas) return;

  mon.isMega = !mon.isMega;
  if (mon.isMega && (!mon.item || !dexData.megas[mon.item])) {
    mon.item = dexData.defaultMegaStone;
  }
  saveTeamsToStorage();
  renderTeamRibbon();
  renderActiveSlotEditor();
}

// Builder sliders stay mounted throughout a drag. Recreating #stats-rows-container
// in oninput destroys the grabbed thumb, so Chrome only moves one step at a time.
// Update labels and the selected ribbon count IN PLACE instead.
function updateBuilderSpLive() {
  const mon = getCurrentPokemon();
  if (!mon) return;
  const form = getEffectiveForm(mon.species, mon.isMega, mon.item);
  const used = STAT_KEYS.reduce((sum, key) => sum + (mon.sp[key] || 0), 0);
  const remaining = 66 - used;

  const badge = document.getElementById("sp-remaining-badge");
  if (badge) {
    badge.textContent = `${remaining} / 66`;
    badge.className = `font-mono text-sm font-bold ${
      remaining === 0 ? "text-emerald-400" : remaining > 0 ? "text-amber-400" : "text-rose-400"
    }`;
  }

  STAT_KEYS.forEach((key) => {
    const row = document.querySelector(`[data-builder-sp-row="${key}"]`);
    if (!row) return;
    const sp = mon.sp[key] || 0;
    const slider = row.querySelector("[data-builder-sp-slider]");
    const number = row.querySelector("[data-builder-sp-number]");
    const ev = row.querySelector("[data-builder-ev-value]");
    const final = row.querySelector("[data-builder-final-stat]");
    if (slider) {
      if (slider.value !== String(sp)) slider.value = String(sp);
      const percentage = (sp / 32) * 100;
      const isLight = document.documentElement.classList.contains("light");
      const unfilled = isLight ? "#d8e2ee" : "#1e293b";
      slider.style.background = `linear-gradient(to right, #38bdf8 0%, #38bdf8 ${percentage}%, ${unfilled} ${percentage}%, ${unfilled} 100%)`;
    }
    if (number && number.value !== String(sp)) number.value = String(sp);
    if (ev) ev.textContent = String(spToEvEquivalent(sp));
    if (final) final.textContent = String(calculateLv50Stat(key, form.base[key], sp, mon.nature));
  });

  // Only the SP count in the active team slot needs changing — leave sprites alone.
  const ribbonCount = document.querySelector(`#team-slots-ribbon .slot-card:nth-child(${activeSlotIndex + 1}) [data-team-sp-usage]`);
  if (ribbonCount) {
    ribbonCount.textContent = `${used}/66 SP`;
    ribbonCount.classList.toggle("text-emerald-400", used === 66);
    ribbonCount.classList.toggle("text-amber-400", used !== 66);
  }
}

function updateStatSP(statKey, rawValue) {
  const mon = getCurrentPokemon();
  if (!mon || !STAT_KEYS.includes(statKey)) return;
  const parsed = Number(rawValue);
  let val = Number.isFinite(parsed) ? Math.round(parsed) : (mon.sp[statKey] || 0);
  val = Math.min(32, Math.max(0, val));
  const otherSum = STAT_KEYS.reduce((sum, key) => sum + (key === statKey ? 0 : (mon.sp[key] || 0)), 0);
  val = Math.min(val, Math.max(0, 66 - otherSum));
  mon.sp[statKey] = val;
  saveTeamsToStorage();
  updateBuilderSpLive();
}

// Full pointer capture also supports long mouse, pen and touch drags.
// Keyboard arrow keys continue to work through the range's native oninput.
let builderSpPointerDrag = null;

function setBuilderSpFromPointer(input, statKey, clientX) {
  const rect = input.getBoundingClientRect();
  const radius = 8;
  const width = Math.max(1, rect.width - 2 * radius);
  const ratio = Math.min(1, Math.max(0, (clientX - rect.left - radius) / width));
  updateStatSP(statKey, Math.round(ratio * 32));
}

function beginBuilderSpDrag(event, statKey) {
  if (event.pointerType === "mouse" && event.button !== 0) return;
  const input = event.currentTarget;
  event.preventDefault();
  builderSpPointerDrag = { input, statKey, pointerId: event.pointerId };
  input.setPointerCapture(event.pointerId);
  setBuilderSpFromPointer(input, statKey, event.clientX);
}

function moveBuilderSpDrag(event) {
  const drag = builderSpPointerDrag;
  if (!drag || drag.pointerId !== event.pointerId || drag.input !== event.currentTarget) return;
  event.preventDefault();
  setBuilderSpFromPointer(drag.input, drag.statKey, event.clientX);
}

function endBuilderSpDrag(event) {
  const drag = builderSpPointerDrag;
  if (!drag || drag.pointerId !== event.pointerId || drag.input !== event.currentTarget) return;
  builderSpPointerDrag = null;
  if (drag.input.hasPointerCapture(event.pointerId)) drag.input.releasePointerCapture(event.pointerId);
}

function applySpPreset(presetKey) {
  const mon = getCurrentPokemon();
  if (!mon || !presetKey) return;

  const presets = {
    phys_sweeper: { hp: 2, atk: 32, def: 0, spa: 0, spd: 0, spe: 32 },
    spec_sweeper: { hp: 2, atk: 0, def: 0, spa: 32, spd: 0, spe: 32 },
    bulky_phys:   { hp: 32, atk: 32, def: 2, spa: 0, spd: 0, spe: 0 },
    bulky_spec:   { hp: 32, atk: 0, def: 0, spa: 32, spd: 2, spe: 0 },
    support_bal:  { hp: 32, atk: 0, def: 20, spa: 0, spd: 14, spe: 0 },
    support_spd:  { hp: 32, atk: 0, def: 12, spa: 0, spd: 22, spe: 0 },
    reset:        { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 }
  };

  if (presets[presetKey]) {
    mon.sp = { ...presets[presetKey] };
    saveTeamsToStorage();
    renderTeamRibbon();
    renderBuilderStatsTable();
    showToast("Đã áp dụng phân bổ SP!", "success");
  }
}

function clearCurrentSlot() {
  const team = getCurrentTeam();
  team.slots[activeSlotIndex] = null;
  saveTeamsToStorage();
  renderTeamRibbon();
  renderActiveSlotEditor();
  showToast("Đã đặt lại Slot #" + (activeSlotIndex + 1));
}

// ============================================================================
// SHOWDOWN EXPORT & IMPORT (OTS KEEPS NATURE, HIDES EVs/SP)
// ============================================================================

function formatTeamToShowdown(team, mode = "ranked") {
  // Blank slots must not appear as Incineroar or crash Showdown export.
  return team.slots
    .filter(Boolean)
    .map((mon) => {
      const lines = [];
      const genderStr = mon.gender ? ` (${mon.gender})` : "";
      const nameStr = `${mon.species}${genderStr}`;
      const itemStr = mon.item && mon.item !== "None" ? ` @ ${mon.item}` : "";
      lines.push(`${nameStr}${itemStr}`);

      if (mon.ability) {
        lines.push(`Ability: ${mon.ability}`);
      }
      lines.push(`Level: 50`);

      if (mode === "ranked") {
        // Pokémon Champions team paste format: the user-facing "EVs" label
        // represents Champions STAT POINTS (0–32 per stat, 66 total).
        // Never multiply SP into traditional Showdown EV here: e.g.
        // 2 HP / 32 SpA / 32 Spe must export exactly those same numbers.
        // Standard 0–252 EVs are still accepted on import (below).
        const championsParts = STAT_KEYS
          .filter(k => (Number(mon.sp?.[k]) || 0) > 0)
          .map(k => `${mon.sp[k]} ${STAT_LABELS[k]}`);
        if (championsParts.length) lines.push(`EVs: ${championsParts.join(" / ")}`);
      }

      if (mon.nature) {
        lines.push(`${mon.nature} Nature`);
      }

      (mon.moves || []).forEach((mv) => {
        if (mv) lines.push(`- ${mv}`);
      });

      return lines.join("\n");
    })
    .join("\n\n");
}

// Showdown paste parser (Pokémon Champions). Preserve explicitly supplied sets;
// do not replace unsupported Pokémon/moves/items without telling the user.
let lastShowdownImportReport = { warnings: [], errors: [], count: 0 };
let pendingShowdownImport = null;

function importNameKey(value) {
  return String(value || "").normalize("NFKD").toLowerCase()
    .replace(/♀/g, "f").replace(/♂/g, "m").replace(/[’‘']/g, "").replace(/[^a-z0-9]/g, "");
}

function resolveImportedSpecies(rawName, heldItem, knownSpecies) {
  const raw = String(rawName || "").trim();
  const key = importNameKey(raw);
  const keyed = new Map(knownSpecies.map(name => [importNameKey(name), name]));
  // Eternal Flower Floette is the only Floette that can use Floettite.
  if (["floetteeternal", "floetteeternalflower", "floettemega", "megafloette",
       "floetteeternalmega", "megaeternalfloette"].includes(key) ||
       (key === "floette" && heldItem === "Floettite")) {
    return { species: "Floette-Eternal", forcedMega: key.includes("mega") || heldItem === "Floettite", megaStone: "Floettite" };
  }
  // Exact species (including regional variants) wins over nickname-like parsing.
  if (keyed.has(key)) return { species: keyed.get(key), forcedMega: false, megaStone: null };

  // Match the display name of EACH Mega form, not only its base species.
  // This prevents Raichu-Mega-X from silently becoming Raichu-Mega-Y.
  for (const species of knownSpecies) {
    const dex = POKEDEX_MC[species];
    for (const [stone, mega] of Object.entries(dex.megas || {})) {
      const megaName = importNameKey(mega.name);
      const alias = importNameKey("Mega " + mega.name.replace(/-Mega(?:-([XYZ]))?$/i, (_, form) => form ? ` ${form}` : ""));
      if (key === megaName || key === alias) {
        return { species, forcedMega: true, megaStone: stone };
      }
    }
  }
  // Accept other Showdown labels such as "Mega Garchomp Z", "Garchomp Mega Z".
  const bare = key.replace(/^mega/, "").replace(/mega(?:[xyz])?$/, "");
  if (keyed.has(bare)) {
    const species = keyed.get(bare);
    const dex = POKEDEX_MC[species];
    if (dex.megas && key.includes("mega")) {
      const suffix = key.match(/mega([xyz])$/)?.[1];
      const matchingStone = Object.entries(dex.megas).find(([stone, mega]) =>
        suffix && (importNameKey(mega.name).endsWith("mega" + suffix) || importNameKey(stone).endsWith(suffix)))?.[0];
      return { species, forcedMega: true, megaStone: matchingStone || dex.defaultMegaStone };
    }
  }
  // Showdown's formLabel is sometimes a pretty display name, not a dex key.
  const labelled = knownSpecies.find(name => importNameKey(POKEDEX_MC[name].formLabel) === key);
  return labelled ? { species: labelled, forcedMega: false, megaStone: null } : null;
}

function parseScannedStatParts(raw, scale) {
  const result = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
  const aliases = {
    hp: "hp", atk: "atk", attack: "atk", def: "def", defense: "def", defence: "def",
    spa: "spa", spatk: "spa", specialattack: "spa", spattack: "spa",
    spd: "spd", spdef: "spd", specialdefense: "spd", spdefense: "spd", specialdefence: "spd",
    spe: "spe", speed: "spe"
  };
  let count = 0;
  const issues = [];
  let evTotal = 0;
  for (const part of String(raw || "").split(/\s*[/,;|]\s*/)) {
    const segment = part.trim();
    if (!segment) continue;
    // 252 Atk, +26 HP, SpD: 4, Speed +32, Atk 252.
    const numFirst = segment.match(/^\+?(\d+)\s+([A-Za-z. ]+)$/);
    const nameFirst = segment.match(/^([A-Za-z. ]+?)\s*(?:[:=+]\s*|\s+)(\d+)$/);
    const amount = numFirst ? Number(numFirst[1]) : nameFirst ? Number(nameFirst[2]) : NaN;
    const label = numFirst?.[2] || nameFirst?.[1] || "";
    const stat = aliases[label.toLowerCase().replace(/[^a-z]/g, "")];
    if (!stat || !Number.isSafeInteger(amount) || amount < 0) {
      issues.push(`Không đọc được điểm chỉ số: ${segment}`);
      continue;
    }
    if ((scale === "ev" && amount > 252) || (scale === "sp" && amount > 32)) {
      issues.push(`${label.trim()}: ${amount} vượt giới hạn ${scale === "ev" ? "252 EV" : "32 SP"}`);
      continue;
    }
    if (result.__seen?.has(stat)) {
      issues.push(`Chỉ số ${label.trim()} xuất hiện hai lần`);
      continue;
    }
    if (!result.__seen) Object.defineProperty(result, '__seen', { value: new Set(), enumerable: false });
    result.__seen.add(stat);
    evTotal += scale === "ev" ? amount : 0;
    // At Lv.50 with 31 IV, EV 4–11 => 1 SP, 12–19 => 2 SP, etc.
    result[stat] = scale === "ev" ? evToSpEquivalent(amount) : amount;
    count++;
  }
  if (scale === "ev" && evTotal > 510) issues.push(`Tổng EV ${evTotal} vượt 510`);
  return { allocation: count ? result : null, issues };
}

function extractVisibleAllocation(lines, report = null, label = "Pokémon") {
  let fromEvs = null;
  let fromSp = null;
  for (const line of lines) {
    const ev = line.match(/^EVs?\s*:\s*(.+)$/i);
    const sp = line.match(/^(?:SPs?|Stat\s*Points?)\s*:\s*(.+)$/i);
    if (!ev && !sp) continue;
    // In the Pokémon Champions paste format, "EVs: 2 HP / 32 SpA / 32 Spe"
    // means SP, NOT classic Showdown EVs. Treat an EVs line as Champions SP
    // whenever every supplied value <= 32 and their sum <= 66, including
    // incomplete allocations (not only sets using 64–66 points).
    // A conventional Showdown EVs line containing e.g. 252 stays in EV scale.
    // To remove ambiguity for very small classic-EV spreads, use SPs:
    // explicitly for Champions, or a classic-EV spread with values > 32.
    let scale = sp ? "sp" : "ev";
    if (ev) {
      const championsCandidate = parseScannedStatParts(ev[1], "sp");
      const candidate = championsCandidate.allocation;
      // If all fields fit 0–32 but the total exceeds 66, keep the Champions
      // interpretation so the validation below reports an error rather than
      // silently treating an invalid SP build as classic EVs.
      if (candidate && championsCandidate.issues.length === 0) {
        scale = "sp";
        if (report) report.inferredSp = (report.inferredSp || 0) + 1;
      }
    }
    const parsed = parseScannedStatParts((sp || ev)[1], scale);
    if (parsed.issues.length && report) report.errors.push(...parsed.issues.map(issue => `${label}: ${issue}`));
    if (sp) fromSp = parsed.allocation;
    else fromEvs = parsed.allocation;
  }
  const allocation = fromSp || fromEvs;
  if (!allocation) return null;
  const total = STAT_KEYS.reduce((sum, k) => sum + allocation[k], 0);
  if (total > 66) {
    if (report) report.errors.push(`${label}: tổng ${total} SP vượt 66`);
    return null;
  }
  return allocation;
}

function parseShowdownHeader(header) {
  const at = header.indexOf("@");
  let name = (at < 0 ? header : header.slice(0, at)).trim();
  const item = at < 0 ? "" : header.slice(at + 1).trim();
  let gender = "";
  const genderMatch = name.match(/\s+\(([MF])\)$/i);
  if (genderMatch) {
    gender = genderMatch[1].toUpperCase();
    name = name.slice(0, genderMatch.index).trim();
  }
  // Showdown: Nickname (Species), e.g. "Champ (Garchomp) (M)".
  // Also accept the display form "Floette (Eternal Flower)".
  const inParen = name.match(/^(.+?)\s+\(([^)]+)\)$/);
  if (inParen) {
    const base = inParen[1].trim(), form = inParen[2].trim();
    const alternate = Object.keys(POKEDEX_MC).find(species =>
      importNameKey(species) === importNameKey(base + "-" + form));
    name = /^(?:Eternal(?: Flower)?)$/i.test(form) && /^Floette$/i.test(base)
      ? "Floette-Eternal" : alternate || form;
  }
  return { name, item, gender };
}

function parseShowdownPasteToSlots(pasteText) {
  const report = { warnings: [], errors: [], count: 0 };
  lastShowdownImportReport = report;
  const normalized = String(pasteText || "").replace(/^\uFEFF/, "")
    .replace(/\r\n?/g, "\n").replace(/\u00A0/g, " ").trim();
  if (!normalized) {
    report.errors.push("Chưa có nội dung Paste.");
    return null;
  }
  const blocks = normalized.split(/\n\s*\n/).filter(Boolean);
  if (blocks.length > 6) {
    report.errors.push(`Có ${blocks.length} khối Pokémon. Một đội hình chỉ chứa tối đa 6 Pokémon.`);
    return null;
  }
  const knownSpecies = Object.keys(POKEDEX_MC);
  const slots = [];
  for (let idx = 0; idx < blocks.length; idx++) {
    const lines = blocks[idx].split("\n").map(x => x.trim()).filter(Boolean);
    const header = parseShowdownHeader(lines[0]);
    const itemAlias = Object.entries(REG_MC_ITEM_ALIASES).find(([key]) => importNameKey(key) === importNameKey(header.item));
    const matchedItem = ITEMS_MC.find(name => importNameKey(name) === importNameKey(itemAlias ? itemAlias[1] : header.item));
    const item = matchedItem || "None";
    const resolved = resolveImportedSpecies(header.name, item, knownSpecies);
    if (!resolved) {
      report.errors.push(`Slot ${idx + 1}: không có Pokémon "${header.name}" trong Pokédex hiện tại.`);
      continue;
    }
    const dex = POKEDEX_MC[resolved.species];
    const slotName = `Slot ${idx + 1} (${resolved.species})`;
    if (header.item && !matchedItem) report.warnings.push(`${slotName}: Item "${header.item}" không có trong danh sách M-D → để trống Item.`);
    let chosenItem = item;
    let isMega = Boolean(dex.megas?.[chosenItem]);
    if (resolved.forcedMega) {
      const stone = resolved.megaStone || dex.defaultMegaStone;
      if (stone && dex.megas?.[stone]) {
        if (item !== stone) {
          report.warnings.push(`${slotName}: dạng Mega yêu cầu ${stone}; đã đổi Item từ ${header.item || "trống"} sang ${stone}.`);
        }
        chosenItem = stone;
        isMega = true;
      }
    }
    const slot = {
      species: resolved.species,
      gender: header.gender,
      item: chosenItem,
      isMega,
      ability: dex.abilities?.[0] || "",
      nature: "Serious",
      sp: { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 },
      moves: []
    };
    const allocation = extractVisibleAllocation(lines.slice(1), report, slotName);
    if (allocation) slot.sp = allocation;
    let sawAbility = false, sawNature = false;
    for (const line of lines.slice(1)) {
      const ability = line.match(/^Ability\s*:\s*(.+)$/i);
      const nature = line.match(/^(?:(.+?)\s+Nature|Nature\s*:\s*(.+))$/i);
      const move = line.match(/^-\s*(.+)$/);
      const ivs = line.match(/^IVs?\s*:\s*(.+)$/i);
      if (ability) {
        sawAbility = true;
        const abilityName = ability[1].trim();
        const baseAbility = dex.abilities?.find(ab => importNameKey(ab) === importNameKey(abilityName));
        if (baseAbility) slot.ability = baseAbility;
        else if (slot.isMega && importNameKey(dex.megas?.[slot.item]?.ability) === importNameKey(abilityName)) {
          report.warnings.push(`${slotName}: ${abilityName} là Ability sau Mega; đã dùng Ability gốc ${slot.ability}.`);
        } else {
          report.warnings.push(`${slotName}: Ability "${abilityName}" không hỗ trợ → dùng ${slot.ability || "mặc định"}.`);
        }
      } else if (nature) {
        sawNature = true;
        const nat = Object.keys(NATURES).find(n => importNameKey(n) === importNameKey(nature[1] || nature[2]));
        if (nat) slot.nature = nat;
        else report.warnings.push(`${slotName}: Nature "${nature[1] || nature[2]}" không hỗ trợ → Serious.`);
      } else if (move) {
        const name = move[1].trim();
        if (slot.moves.length >= 4) {
          report.warnings.push(`${slotName}: bỏ qua chiêu thứ 5 trở đi: ${name}.`);
          continue;
        }
        const found = Object.keys(MOVES_DB).find(m => importNameKey(m) === importNameKey(name)) ||
          (typeof mcMetaVerifiedMove === "function" ? mcMetaVerifiedMove(name) : null);
        if (!found) report.warnings.push(`${slotName}: chiêu "${name}" chưa có dữ liệu, vẫn giữ tên để bạn kiểm tra.`);
        slot.moves.push(found || name);
      } else if (ivs && /(?:^|\/)\s*(?!31\s)[0-9]+\s+(?:Atk|SpA|Spe|Def|SpD|HP)\b/i.test(ivs[1])) {
        report.warnings.push(`${slotName}: IVs không chuẩn 31; Champions Calculator đang cố định 31 IVs.`);
      } else if (/^Level\s*:\s*(\d+)/i.test(line) && Number(line.match(/\d+/)[0]) !== 50) {
        report.warnings.push(`${slotName}: Level trong Paste khác 50; công cụ tính chỉ số Lv.50.`);
      }
    }
    if (!sawAbility && dex.abilities?.length > 1) {
      report.warnings.push(`${slotName}: Paste không ghi Ability → dùng ${slot.ability}.`);
    }
    if (!sawNature) report.warnings.push(`${slotName}: Paste không ghi Nature → dùng Serious (trung tính).`);
    while (slot.moves.length < 4) slot.moves.push("");
    slots.push(slot);
    report.count++;
  }
  if (report.errors.length || slots.length === 0) return null;
  while (slots.length < 6) slots.push(null);
  return slots;
}

function showShowdownImportFeedback(messages, kind = "warn") {
  const el = document.getElementById("modal-import-feedback");
  if (!el) return;
  if (!messages.length) { el.textContent = ""; el.classList.add("hidden"); return; }
  el.textContent = messages.join("\n");
  el.className = `max-h-32 overflow-y-auto whitespace-pre-line rounded-xl border px-3 py-2 text-xs leading-relaxed ${
    kind === "error" ? "border-rose-500/50 bg-rose-500/10 text-rose-200" :
      "border-amber-500/50 bg-amber-500/10 text-amber-200"}`;
}

function openExportModal(mode = "ranked") {
  pendingShowdownImport = null;
  showShowdownImportFeedback([]);
  modalMode = mode;
  const modal = document.getElementById("paste-modal");
  const title = document.getElementById("modal-title");
  const subtitle = document.getElementById("modal-subtitle");
  const tabs = document.getElementById("modal-export-tabs");
  const btn = document.getElementById("modal-action-btn");

  tabs.classList.remove("hidden");
  title.textContent = mode === "ots"
    ? "Xuất Open Team Sheet (Đánh Giải OTS)"
    : "Xuất Team Showdown (Đấu Rank)";
  subtitle.textContent = mode === "ots"
    ? "Giữ nguyên Nature, Ability, Item, Moves — chỉ ẩn chỉ số EVs / SP"
    : "Đúng định dạng Champions: EVs ghi SP 0–32/chỉ số, tổng 66 · kèm Nature và Moves";
  btn.textContent = "Sao chép vào Clipboard";

  updateExportModalTabStyles(mode);
  document.getElementById("modal-paste-textarea").value = formatTeamToShowdown(getCurrentTeam(), mode);
  modal.classList.remove("hidden");
}

function switchExportModalMode(mode) {
  modalMode = mode;
  updateExportModalTabStyles(mode);
  const title = document.getElementById("modal-title");
  const subtitle = document.getElementById("modal-subtitle");
  title.textContent = mode === "ots"
    ? "Xuất Open Team Sheet (Đánh Giải OTS)"
    : "Xuất Team Showdown (Đấu Rank)";
  subtitle.textContent = mode === "ots"
    ? "Giữ nguyên Nature, Ability, Item, Moves — chỉ ẩn chỉ số EVs / SP"
    : "Đúng định dạng Champions: EVs ghi SP 0–32/chỉ số, tổng 66 · kèm Nature và Moves";
  document.getElementById("modal-paste-textarea").value = formatTeamToShowdown(getCurrentTeam(), mode);
}

function updateExportModalTabStyles(mode) {
  const tabRank = document.getElementById("modal-tab-ranked");
  const tabOts = document.getElementById("modal-tab-ots");
  if (mode === "ranked") {
    tabRank.className = "flex-1 py-1.5 rounded-lg text-xs font-bold transition bg-sky-500 text-slate-950";
    tabOts.className = "flex-1 py-1.5 rounded-lg text-xs font-bold transition text-slate-300 hover:text-white";
  } else {
    tabOts.className = "flex-1 py-1.5 rounded-lg text-xs font-bold transition bg-amber-500 text-slate-950";
    tabRank.className = "flex-1 py-1.5 rounded-lg text-xs font-bold transition text-slate-300 hover:text-white";
  }
}

function openImportModal() {
  pendingShowdownImport = null;
  showShowdownImportFeedback([]);
  modalMode = "import";
  const modal = document.getElementById("paste-modal");
  document.getElementById("modal-title").textContent = "Nhập Đội Hình Từ Showdown Paste";
  document.getElementById("modal-subtitle").textContent = "Dán 1–6 Pokémon như mẫu: Pokémon @ Item, Ability, Level, EVs, Nature, 4 Moves. EVs 0–32 được hiểu là SP Champions; EVs 252 được quy đổi. Sau đó nhấn Lưu.";
  document.getElementById("modal-export-tabs").classList.add("hidden");
  document.getElementById("modal-action-btn").textContent = "Nạp vào Đội Hình";
  const input = document.getElementById("modal-paste-textarea");
  input.value = "";
  input.oninput = () => {
    pendingShowdownImport = null;
    showShowdownImportFeedback([]);
    document.getElementById("modal-action-btn").textContent = "Nạp vào Đội Hình";
  };
  modal.classList.remove("hidden");
}

function closePasteModal() {
  pendingShowdownImport = null;
  showShowdownImportFeedback([]);
  document.getElementById("paste-modal").classList.add("hidden");
}

function handleModalPrimaryAction() {
  const textarea = document.getElementById("modal-paste-textarea");
  if (modalMode === "import") {
    const rawText = textarea.value;
    let slots;
    if (pendingShowdownImport && pendingShowdownImport.text === rawText) {
      slots = pendingShowdownImport.slots;
    } else {
      pendingShowdownImport = null;
      slots = parseShowdownPasteToSlots(rawText);
      const report = lastShowdownImportReport;
      if (!slots) {
        showShowdownImportFeedback(report.errors.length ? report.errors : ["Không đọc được đội hình."], "error");
        showToast("Dữ liệu chưa hợp lệ, xem thông báo trong cửa sổ nhập.", "error");
        return;
      }
      if (report.warnings.length) {
        pendingShowdownImport = { text: rawText, slots };
        showShowdownImportFeedback([
          `Đã đọc ${report.count} Pokémon, nhưng có ${report.warnings.length} điểm cần kiểm tra:`,
          ...report.warnings, "Nhấn 'Vẫn nhập đội hình' để xác nhận."
        ]);
        document.getElementById("modal-action-btn").textContent = "Vẫn nhập đội hình";
        return;
      }
    }
    const team = getCurrentTeam();
    if (!team) return;
    team.slots = slots;
    activeSlotIndex = 0;
    saveTeamsToStorage(); // draft only; manual Save button persists it
    renderTeamRibbon();
    renderActiveSlotEditor();
    closePasteModal();
    const recognizedSp = lastShowdownImportReport.inferredSp || 0;
    showToast(recognizedSp
      ? `Đã nhập ${recognizedSp} bộ EVs dạng SP Champions (giữ nguyên 66 điểm). Nhấn Lưu để lưu đội hình.`
      : "Đã nạp Paste vào bản nháp. Nhấn Lưu để giữ đội hình.", "success");
  } else {
    copyTextToClipboard(textarea.value);
  }
}

function copyTextToClipboard(text) {
  if (!text) return;
  navigator.clipboard.writeText(text).then(() => {
    showToast("Đã sao chép vào Clipboard!", "success");
  });
}

// ============================================================================
// CUSTOM DARK MOVE DROPDOWN (PREVENTS NATIVE WHITE POPUP MENU)
// ============================================================================

function toggleMoveDropdown(side, mIdx, event) {
  event.stopPropagation();
  const id = `${side}-${mIdx}`;
  activeMoveDropdownId = activeMoveDropdownId === id ? null : id;
  renderCalcSideUI(side);
  if (activeMoveDropdownId === id) {
    setTimeout(() => {
      const searchEl = document.getElementById(`move-search-${id}`);
      searchEl?.focus();
    }, 20);
  }
}

function filterMoveDropdownList(side, mIdx, query) {
  const q = (query || "").trim().toLowerCase();
  const listEl = document.getElementById(`move-options-${side}-${mIdx}`);
  if (!listEl) return;

  const currentMoveName = calcState[side]?.moves?.[mIdx]?.name || "";
  const filteredMoves = Object.keys(MOVES_DB)
    .sort()
    .filter((mv) => {
      const meta = MOVES_DB[mv];
      return (
        mv.toLowerCase().includes(q) ||
        meta.type.toLowerCase().includes(q) ||
        meta.cat.toLowerCase().includes(q)
      );
    });

  if (filteredMoves.length === 0) {
    listEl.innerHTML = `<div class="px-2.5 py-3 text-center text-xs text-slate-400">Không tìm thấy chiêu "${escapeHtml(query)}".</div>`;
    return;
  }

  listEl.innerHTML = filteredMoves
    .map((mv) => {
      const meta = MOVES_DB[mv];
      const isCur = mv === currentMoveName;
      return `
        <button type="button"
          onclick="pickMoveFromDropdown('${side}', ${mIdx}, '${mv.replace(/'/g, "\\'")}')"
          class="move-dropdown-item w-full px-2.5 py-1.5 text-left flex items-center justify-between gap-2 text-xs ${
            isCur ? "bg-sky-500/20 text-sky-300 font-bold" : "text-slate-200"
          } transition">
          <span class="truncate">${escapeHtml(mv)}</span>
          <span class="flex items-center gap-1.5 shrink-0">
            <span class="font-mono text-[10px] text-slate-400">${meta.bp || "-"}</span>
            <span class="type-badge type-${meta.type}">${meta.type}</span>
          </span>
        </button>
      `;
    })
    .join("");
}

function pickMoveFromDropdown(side, mIdx, moveName) {
  activeMoveDropdownId = null;
  updateCalcMove(side, mIdx, moveName);
}

// ============================================================================
// SHOWDOWN-STYLE DAMAGE CALCULATOR ENGINE
// ============================================================================


// Popular-set loader: the calculator uses Champions SP (0–32 / 66 total), not classic EVs.
function getCalcSuggestedSet(species, isMega, megaStone) {
  const dex = POKEDEX_MC[species] || POKEDEX_MC.Garchomp;
  const stone = isMega && dex.megas
    ? (megaStone && dex.megas[megaStone] ? megaStone : dex.defaultMegaStone)
    : null;
  const form = stone ? dex.megas[stone] : null;
  const key = stone ? `${species}::${stone}` : species;
  const live = mcMetaBuildSet(species, stone);
  if (live) return { ...live, sp: { ...live.sp }, moves: [...live.moves] };
  const popular = CALC_POPULAR_SETS_MC[key];
  const curated = typeof CALC_RECOMMENDED_SETS_MC !== "undefined" ? CALC_RECOMMENDED_SETS_MC[key] : null;
  if (curated && !popular) {
    return {
      ...curated, sp: { ...curated.sp }, moves: [...curated.moves],
      isMega: Boolean(stone), source: "suggested", formKey: key
    };
  }
  if (popular) {
    return {
      ...popular, sp: { ...popular.sp }, moves: [...popular.moves],
      isMega: Boolean(stone), source: 'smogon', formKey: key
    };
  }

  // Clear, non-statistical fallback for species/forms without published curated sets.
  // Apply 66 SP defensibly; do not present these as verified top usage builds.
  const stats = form ? form.base : dex.base;
  const defaultMoves = [...(dex.defaultMoves || ['Protect'])].slice(0, 4);
  // If both attacking stats are equal, use the actual attacking move categories.
  // Regieleki and Regidrago are special attackers despite equal base Atk/SpA.
  const physicalMoveCount = defaultMoves.filter(m => MOVES_DB[m]?.cat === 'Physical').length;
  const specialMoveCount = defaultMoves.filter(m => MOVES_DB[m]?.cat === 'Special').length;
  const special = specialMoveCount === physicalMoveCount ? stats.spa > stats.atk
    : (specialMoveCount > physicalMoveCount);
  const supportCount = defaultMoves.filter(m => MOVES_DB[m]?.cat === 'Status').length;
  const defensive = supportCount >= 2 && Math.max(stats.def, stats.spd) >= 100;
  const sp = { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
  let nature;
  if (defensive) {
    nature = stats.def >= stats.spd ? 'Bold' : 'Calm';
    sp.hp = 32;
    sp[stats.def >= stats.spd ? 'def' : 'spd'] = 32;
    sp[stats.def >= stats.spd ? 'spd' : 'def'] = 2;
  } else {
    const attackKey = special ? 'spa' : 'atk';
    const speedy = stats.spe >= 100;
    nature = special ? (speedy ? 'Timid' : 'Modest') : (speedy ? 'Jolly' : 'Adamant');
    sp.hp = 2;
    sp[attackKey] = 32;
    sp.spe = 32;
  }
  return {
    item: stone || (defensive ? 'Sitrus Berry' : 'Life Orb'),
    ability: form ? form.ability : dex.abilities[0],
    nature, sp,
    moves: [...defaultMoves, ...Array(4).fill('Protect')].slice(0, 4),
    isMega: Boolean(stone), source: 'suggested', formKey: key
  };
}

function applyPopularCalcSet(side, species, isMega, megaStone) {
  if (side !== "p1" && side !== "p2") return;
  // Selecting a Pokémon creates this side's stats/build for the first time.
  // Afterwards "Build phổ biến" can reset that existing profile.
  const st = calcState[side] || { item: "None", isMega: false };
  const selectedSpecies = species || st.species;
  const selectedMega = isMega === undefined ? st.isMega : Boolean(isMega);
  const dex = POKEDEX_MC[selectedSpecies];
  if (!dex) return;
  const selectedStone = selectedMega
    ? ((megaStone && dex.megas?.[megaStone]) ? megaStone :
       (dex.megas?.[st.item] ? st.item : dex.defaultMegaStone))
    : null;
  const preset = getCalcSuggestedSet(selectedSpecies, Boolean(selectedStone), selectedStone);
  calcState[side] = st;
  st.species = selectedSpecies;
  st.isMega = preset.isMega;
  st.item = preset.item;
  st.ability = preset.ability;
  st.nature = preset.nature;
  st.sp = { ...preset.sp };
  st.moves = preset.moves.map(name => ({ name, crit: false }));
  st.selectedMoveIdx = st.moves.findIndex(m => MOVES_DB[m.name]?.cat !== 'Status');
  if (st.selectedMoveIdx < 0) st.selectedMoveIdx = 0;
  st.stages = { atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
  st.status = 'Healthy';
  st.alliesFainted = 0;
  st.commanderActive = false;
  st.commanderForm = 'Curly';
  st.flashFireBoost = false;
  st.mdAbilityActive = false;
  st.mdItemActive = false;
  st.slowStartEnded = false;
  st.presetSource = preset.source;
  st.presetEdited = false;
  activeMoveDropdownId = null;
  renderCalcSideUI(side);
  runDamageCalculation();
}

function markCalcPresetEdited(side) {
  if (calcState[side]) calcState[side].presetEdited = true;
}

function initCalcWorkspace() {
  // Do not inject sample Pokémon. Restored selections (if any) are displayed;
  // both sides remain null until the user chooses a species.
  renderCalcSideUI("p1");
  renderCalcSideUI("p2");
  runDamageCalculation();
}

function clearCalcSide(side) {
  if (side !== "p1" && side !== "p2") return;
  activeMoveDropdownId = null;
  calcState[side] = null;
  renderCalcSideUI(side);
  runDamageCalculation();
  scheduleWorkspaceSave();
}

function updateCalcSide(side, key, value) {
  const st = calcState[side];
  if (!st) return;

  if (key === 'species') {
    // Choosing a species from the base list means base form, not automatic Mega.
    applyPopularCalcSet(side, value, false, null);
    return;
  }
  if (key === 'isMega') {
    applyPopularCalcSet(side, st.species, Boolean(value),
      value ? (POKEDEX_MC[st.species].megas?.[st.item] ? st.item : null) : null);
    return;
  }
  if (key === 'alliesFainted') {
    st.alliesFainted = Math.max(0, Math.min(5, Math.trunc(Number(value) || 0)));
    renderCalcSideUI(side);
    runDamageCalculation();
    return;
  }
  if (['commanderActive','flashFireBoost','mdAbilityActive','mdItemActive','slowStartEnded'].includes(key)) {
    st[key] = Boolean(value);
    renderCalcSideUI(side);
    runDamageCalculation();
    return;
  }
  if (key === 'commanderForm') {
    st.commanderForm = ['Curly', 'Droopy', 'Stretchy'].includes(value) ? value : 'Curly';
    renderCalcSideUI(side);
    runDamageCalculation();
    return;
  }
  if (key === 'metronomeCount') {
    st.metronomeCount = Math.max(1, Math.min(6, Number(value) || 1));
    renderCalcSideUI(side);
    runDamageCalculation();
    scheduleWorkspaceSave();
    return;
  }
  if (key === 'item') {
    const dex = POKEDEX_MC[st.species];
    const stone = Boolean(dex?.megas?.[value]);
    if (stone && (value !== st.item || !st.isMega)) {
      applyPopularCalcSet(side, st.species, true, value);
      return;
    }
    if (!stone && st.isMega) {
      // Non-Mega item switches the form back to base, but keep the chosen item.
      applyPopularCalcSet(side, st.species, false, null);
    }
    st.item = value;
    st.metronomeCount = 1;
  } else {
    st[key] = value;
  }

  markCalcPresetEdited(side);
  renderCalcSideUI(side);
  runDamageCalculation();
}

function updateCalcStatSP(side, statKey, rawVal) {
  const st = calcState[side];
  if (!st || !STAT_KEYS.includes(statKey)) return;

  // Champions: max 32 SP per stat AND max 66 SP across all six stats.
  // Clamp only the edited stat, preserving the other five allocations.
  const otherUsed = STAT_KEYS.reduce(
    (sum, key) => sum + (key === statKey ? 0 : (Number(st.sp[key]) || 0)), 0
  );
  const requested = Math.max(0, Math.min(32, parseInt(rawVal, 10) || 0));
  const available = Math.max(0, 66 - otherUsed);
  st.sp[statKey] = Math.min(requested, available);

  markCalcPresetEdited(side);
  renderCalcSideUI(side); // Refresh spent/remaining SP and computed stats.
  runDamageCalculation();
  scheduleWorkspaceSave();
}

function updateCalcStage(side, statKey, rawStage) {
  calcState[side].stages[statKey] = Math.max(-6, Math.min(6, parseInt(rawStage, 10) || 0));
  runDamageCalculation();
}

function updateCalcMove(side, mIdx, moveName) {
  calcState[side].moves[mIdx].name = moveName;
  markCalcPresetEdited(side);
  calcState.activeSide = side;
  calcState[side].selectedMoveIdx = mIdx;
  renderCalcSideUI(side);
  runDamageCalculation();
}

function toggleCalcMoveCrit(side, mIdx, isCrit) {
  calcState[side].moves[mIdx].crit = isCrit;
  calcState.activeSide = side;
  calcState[side].selectedMoveIdx = mIdx;
  runDamageCalculation();
}

function selectCalcActiveMove(side, mIdx) {
  calcState.activeSide = side;
  calcState[side].selectedMoveIdx = mIdx;
  runDamageCalculation();
}

function renderCalcSideUI(side) {
  const st = calcState[side];
  const panel = document.getElementById(`calc-${side}-panel`);
  panel?.classList.toggle("calc-side-empty", !st);
  if (!st) {
    // Clear stale content when removing a Pokémon; do not substitute Garchomp.
    const img = document.getElementById(`calc-${side}-sprite`);
    if (img) { img.onerror = null; img.removeAttribute("src"); }
    document.getElementById(`calc-${side}-species-label`).textContent = "+ Chọn Pokémon";
    document.getElementById(`calc-${side}-types`).replaceChildren();
    document.getElementById(`calc-${side}-preset-note`).textContent = "";
    document.getElementById(`calc-${side}-stats-table`).replaceChildren();
    document.getElementById(`calc-${side}-moves-editor`).replaceChildren();
    return;
  }
  const dexData = POKEDEX_MC[st.species] || POKEDEX_MC["Garchomp"];
  const form = getEffectiveForm(st.species, st.isMega, st.item);

  setImgElementForm(document.getElementById(`calc-${side}-sprite`), form);
  const spLabel = document.getElementById(`calc-${side}-species-label`);
  if (spLabel) spLabel.textContent = st.species;

  const presetLabel = document.getElementById(`calc-${side}-preset-note`);
  if (presetLabel) {
    const kind = st.presetSource === 'live'
      ? 'Meta M-C · trận đấu Showdown (SP có thể ước tính)'
      : st.presetSource === 'smogon' ? 'Build tham khảo M-C · Smogon 10/2026'
      : 'Build gợi ý · chưa đủ thống kê';
    presetLabel.textContent = kind + (st.presetEdited ? ' · đã chỉnh tay' : '');
    presetLabel.title = st.presetSource === 'live'
      ? 'Dữ liệu trận đấu cộng đồng (Item/chiêu theo tần suất, SP có thể ước tính). Không đảm bảo 4 chiêu thuộc cùng một đội hình.'
      : st.presetSource === 'smogon'
      ? 'Dữ liệu M-C tháng 10/2026 chỉ để tham khảo: chưa phải thống kê M-D.'
      : 'Dựa trên chỉ số/chiêu mặc định; không phải bộ phổ biến có đủ bằng chứng.';
  }

  const megaChk = document.getElementById(`calc-${side}-mega`);
  megaChk.checked = form.isMegaActive;
  megaChk.disabled = !dexData.megas;

  document.getElementById(`calc-${side}-types`).innerHTML = renderTypeBadgesHtml(form.types);
  document.getElementById(`calc-${side}-item`).value = st.item;
  syncItemPicker(`calc-${side}-item`);
  const metronomeBox = document.getElementById(`calc-${side}-metronome-control`);
  if (metronomeBox) {
    metronomeBox.classList.toggle("hidden", st.item !== "Metronome");
    const sel = metronomeBox.querySelector("select");
    if (sel) sel.value = String(Math.max(1, Math.min(6, st.metronomeCount || 1)));
  }
  const respectsBox = document.getElementById(`calc-${side}-last-respects-control`);
  if (respectsBox) {
    const hasLastRespects = st.moves.some(m => m.name === 'Last Respects');
    respectsBox.classList.toggle('hidden', !hasLastRespects);
    const input = respectsBox.querySelector('select');
    if (input) input.value = String(Math.max(0, Math.min(5, st.alliesFainted || 0)));
    const power = respectsBox.querySelector('[data-respects-bp]');
    if (power) power.textContent = `${50 + 50 * Math.max(0, Math.min(5, st.alliesFainted || 0))} BP`;
  }
  const commanderBox = document.getElementById(`calc-${side}-commander-control`);
  if (commanderBox) {
    commanderBox.classList.toggle('hidden', st.species !== 'Dondozo');
    commanderBox.querySelector('input').checked = Boolean(st.commanderActive);
    commanderBox.querySelector('select').value = st.commanderForm || 'Curly';
  }
  const flashBox = document.getElementById(`calc-${side}-flash-fire-control`);
  if (flashBox) {
    flashBox.classList.toggle('hidden', st.ability !== 'Flash Fire' && form.ability !== 'Flash Fire' && st.species !== 'Heatran');
    flashBox.querySelector('input').checked = Boolean(st.flashFireBoost);
  }
  const mdAbility = form.isMegaActive && form.ability ? form.ability : st.ability;
  const abilityContext = {
    'Battle Bond': 'Battle Bond: đã hạ 1 Pokémon (+1 Atk/SpA/Spe)',
    'Special Order': 'Special Order: đã vào sân (+1 SpA)',
    'Water Compaction': 'Water Compaction: đã trúng Water (+2 Def)',
    'Slow Start': 'Slow Start: đã qua 5 lượt (hết giảm Attack/Spe)'
  };
  const abilityBox = document.getElementById(`calc-${side}-md-ability-control`);
  if (abilityBox) {
    abilityBox.classList.toggle('hidden', !abilityContext[mdAbility]);
    abilityBox.querySelector('[data-md-ability-label]').textContent = abilityContext[mdAbility] || '';
    abilityBox.querySelector('input').checked = mdAbility === 'Slow Start' ? Boolean(st.slowStartEnded) : Boolean(st.mdAbilityActive);
    abilityBox.querySelector('input').setAttribute('onchange', `updateCalcSide('${side}', '${mdAbility === 'Slow Start' ? 'slowStartEnded' : 'mdAbilityActive'}', this.checked)`);
  }
  const itemBox = document.getElementById(`calc-${side}-md-item-control`);
  if (itemBox) {
    itemBox.classList.toggle('hidden', st.item !== 'Weakness Policy');
    itemBox.querySelector('input').checked = Boolean(st.mdItemActive);
  }
  const legalNote = document.getElementById(`calc-${side}-legality-note`);
  if (legalNote) legalNote.classList.toggle('hidden', !dexData.outOfRegMC || dexData.regulationAdded === 'M-D');
  document.getElementById(`calc-${side}-nature`).value = st.nature;
  document.getElementById(`calc-${side}-status`).value = st.status;

  const abSel = document.getElementById(`calc-${side}-ability`);
  const abilitiesPool = [...dexData.abilities];
  if (form.isMegaActive && form.ability && !abilitiesPool.includes(form.ability)) {
    abilitiesPool.unshift(form.ability);
    st.ability = form.ability;
  }
  abSel.innerHTML = abilitiesPool
    .map((ab) => `<option value="${ab}" ${st.ability === ab ? "selected" : ""}>${ab}</option>`)
    .join("");

  const usedSp = STAT_KEYS.reduce((sum, key) => sum + (Number(st.sp[key]) || 0), 0);
  const remainingSp = Math.max(0, 66 - usedSp);
  const budget = document.getElementById(`calc-${side}-sp-budget`);
  if (budget) {
    budget.textContent = `${usedSp}/66 SP · Còn ${remainingSp}`;
    budget.classList.toggle("calc-sp-complete", usedSp === 66);
  }
  const progress = document.getElementById(`calc-${side}-sp-progress`);
  if (progress) progress.style.width = `${Math.min(100, (usedSp / 66) * 100)}%`;

  const nat = NATURES[st.nature] || NATURES.Serious;
  const statsContainer = document.getElementById(`calc-${side}-stats-table`);
  statsContainer.innerHTML = STAT_KEYS.map((k) => {
    const baseVal = form.base[k];
    const spVal = st.sp[k] || 0;
    const finalStat = calculateLv50Stat(k, baseVal, spVal, st.nature);
    const natMark = nat.plus === k ? "+" : nat.minus === k ? "-" : "";
    const stageOptions = [6, 5, 4, 3, 2, 1, 0, -1, -2, -3, -4, -5, -6]
      .map((s) => `<option value="${s}" ${(st.stages[k] || 0) === s ? "selected" : ""}>${s > 0 ? "+" + s : s}</option>`)
      .join("");

    return `
      <div class="grid grid-cols-12 gap-1 items-center text-xs py-0.5">
        <div class="col-span-3 font-semibold text-slate-300">${STAT_LABELS[k]}${natMark}</div>
        <div class="col-span-2 text-center font-mono text-[11px] text-slate-400">${baseVal}</div>
        <div class="col-span-3 text-center">
          <input type="number" min="0" max="32" value="${spVal}" onchange="updateCalcStatSP('${side}', '${k}', this.value)"
            class="w-12 bg-slate-900 border border-slate-700 rounded px-1 py-0.5 text-center font-mono text-[11px] text-sky-300 font-bold" />
        </div>
        <div class="col-span-2 text-center font-mono font-bold text-white">${finalStat}</div>
        <div class="col-span-2 text-center">
          ${
            k === "hp"
              ? `<span class="text-[10px] text-slate-600">-</span>`
              : `<select onchange="updateCalcStage('${side}', '${k}', this.value)" class="bg-slate-900 border border-slate-700 rounded px-1 py-0.5 font-mono text-[10px] text-slate-200">${stageOptions}</select>`
          }
        </div>
      </div>
    `;
  }).join("");

  const allMoves = Object.keys(MOVES_DB).sort();
  const movesContainer = document.getElementById(`calc-${side}-moves-editor`);
  movesContainer.innerHTML = [0, 1, 2, 3]
    .map((mIdx) => {
      const mObj = st.moves[mIdx];
      const meta = MOVES_DB[mObj.name] || { bp: 0, type: "Normal", cat: "Status" };
      const dropdownId = `${side}-${mIdx}`;
      const isOpen = activeMoveDropdownId === dropdownId;

      return `
        <div data-move-picker class="relative flex items-center gap-1.5 bg-slate-950/80 border border-slate-800 rounded-lg px-2 py-1 text-xs">
          <button type="button" onclick="toggleMoveDropdown('${side}', ${mIdx}, event)"
            class="flex-1 flex items-center justify-between gap-1 text-left font-semibold text-white hover:text-sky-300 truncate min-w-0">
            <span class="truncate">${escapeHtml(mObj.name)}</span>
            <span class="text-slate-400 text-[10px] shrink-0">▾</span>
          </button>
          <span class="font-mono text-[11px] text-slate-400 w-7 text-right">${mObj.name === 'Last Respects' ? 50 + 50 * Math.max(0, Math.min(5, st.alliesFainted || 0)) : (meta.bp || "-")}</span>
          <span class="type-badge type-${meta.type} w-14 text-center">${meta.type}</span>
          <label class="flex items-center gap-0.5 text-[10px] text-amber-300 cursor-pointer shrink-0" title="Critical Hit">
            <input type="checkbox" ${mObj.crit ? "checked" : ""} onchange="toggleCalcMoveCrit('${side}', ${mIdx}, this.checked)" /> Crit
          </label>

          ${
            isOpen
              ? `
            <div onclick="event.stopPropagation()" class="move-dropdown-menu absolute left-0 right-0 top-full mt-1 z-40 rounded-xl overflow-hidden">
              <div class="p-1.5 border-b border-slate-800 bg-slate-900">
                <input id="move-search-${dropdownId}" type="text"
                  oninput="filterMoveDropdownList('${side}', ${mIdx}, this.value)"
                  placeholder="Gõ tên chiêu hoặc hệ..."
                  class="w-full bg-slate-950 border border-slate-700 focus:border-sky-500 rounded-lg px-2 py-1 text-xs text-white focus:outline-none" />
              </div>
              <div id="move-options-${dropdownId}" class="max-h-52 overflow-y-auto divide-y divide-slate-800/50">
                ${allMoves
                  .map((mv) => {
                    const mInfo = MOVES_DB[mv];
                    return `
                      <button type="button"
                        onclick="pickMoveFromDropdown('${side}', ${mIdx}, '${mv.replace(/'/g, "\\'")}')"
                        class="move-dropdown-item w-full px-2.5 py-1.5 text-left flex items-center justify-between gap-2 text-xs ${
                          mv === mObj.name ? "bg-sky-500/20 text-sky-300 font-bold" : "text-slate-200"
                        } transition">
                        <span class="truncate">${escapeHtml(mv)}</span>
                        <span class="flex items-center gap-1.5 shrink-0">
                          <span class="font-mono text-[10px] text-slate-400">${mInfo.bp || "-"}</span>
                          <span class="type-badge type-${mInfo.type}">${mInfo.type}</span>
                        </span>
                      </button>
                    `;
                  })
                  .join("")}
              </div>
            </div>
          `
              : ""
          }
        </div>
      `;
    })
    .join("");
}

function swapCalcSides() {
  activeMoveDropdownId = null;
  const temp = cloneDeep(calcState.p1);
  calcState.p1 = cloneDeep(calcState.p2);
  calcState.p2 = temp;
  calcState.activeSide = calcState.activeSide === "p1" ? "p2" : "p1";
  renderCalcSideUI("p1");
  renderCalcSideUI("p2");
  runDamageCalculation();
  showToast("Đã đổi vị trí Pokémon 1 và Pokémon 2!");
}

function setCalcFormat(isDoubles) {
  calcState.field.isDoubles = isDoubles;
  const btnSingles = document.getElementById("field-fmt-singles");
  const btnDoubles = document.getElementById("field-fmt-doubles");
  if (isDoubles) {
    btnDoubles.className = "py-1 rounded-lg text-[11px] font-bold bg-sky-500 text-slate-950";
    btnSingles.className = "py-1 rounded-lg text-[11px] font-bold text-slate-400";
  } else {
    btnSingles.className = "py-1 rounded-lg text-[11px] font-bold bg-sky-500 text-slate-950";
    btnDoubles.className = "py-1 rounded-lg text-[11px] font-bold text-slate-400";
  }
  runDamageCalculation();
}

function setFieldOption(fieldType, value) {
  calcState.field[fieldType] = value;
  const attr = fieldType === "weather" ? "data-field-weather" : "data-field-terrain";
  document.querySelectorAll(`[${attr}]`).forEach((btn) => {
    const isMatch = btn.getAttribute(attr) === value;
    const colSpan = btn.getAttribute(attr) === "None" ? "col-span-2 " : "";
    btn.className = isMatch
      ? `${colSpan}py-1 rounded bg-sky-500 text-slate-950 font-bold`
      : `${colSpan}py-1 rounded bg-slate-900 text-slate-300 border border-slate-800`;
  });
  runDamageCalculation();
}

function getTypeEffectiveness(moveType, defTypes) {
  let mult = 1;
  const chartRow = TYPE_CHART[moveType] || {};
  (defTypes || []).forEach((dt) => {
    if (chartRow[dt] !== undefined) {
      mult *= chartRow[dt];
    }
  });
  return mult;
}

// Round to nearest integer, breaking exact half ties down (Pokemon damage rounding).
function roundHalfDown(value) {
  const whole = Math.floor(value);
  return whole + (value - whole > 0.5000000001 ? 1 : 0);
}

// Chain Gen 5+ fixed-point final damage modifiers at 4096 precision.
function chainFinalModifiers(modifiers) {
  return modifiers.reduce((chained, multiplier) => {
    const next = Math.round(multiplier * 4096);
    return Math.floor((chained * next + 2048) / 4096);
  }, 4096);
}

// Champions M-C item effects that can change damage or multi-turn KO odds.
// Type items are +20%; resist berries activate only on the first qualifying hit.
const CALC_TYPE_ITEMS = Object.freeze({
  "Black Belt": "Fighting", "Black Glasses": "Dark", Charcoal: "Fire",
  "Dragon Fang": "Dragon", "Fairy Feather": "Fairy", "Hard Stone": "Rock",
  Magnet: "Electric", "Metal Coat": "Steel", "Miracle Seed": "Grass",
  "Mystic Water": "Water", "Never-Melt Ice": "Ice", "Poison Barb": "Poison",
  "Sharp Beak": "Flying", "Silk Scarf": "Normal", "Silver Powder": "Bug",
  "Soft Sand": "Ground", "Spell Tag": "Ghost", "Twisted Spoon": "Psychic"
});
const CALC_RESIST_BERRIES = Object.freeze({
  "Occa Berry": "Fire", "Passho Berry": "Water", "Wacan Berry": "Electric",
  "Rindo Berry": "Grass", "Yache Berry": "Ice", "Chople Berry": "Fighting",
  "Kebia Berry": "Poison", "Shuca Berry": "Ground", "Coba Berry": "Flying",
  "Payapa Berry": "Psychic", "Tanga Berry": "Bug", "Charti Berry": "Rock",
  "Kasib Berry": "Ghost", "Haban Berry": "Dragon", "Colbur Berry": "Dark",
  "Babiri Berry": "Steel", "Roseli Berry": "Fairy", "Chilan Berry": "Normal"
});
const CALC_TERRAIN_SEEDS = Object.freeze({
  "Electric Seed": { terrain: "Electric", stat: "def" },
  "Grassy Seed": { terrain: "Grassy", stat: "def" },
  "Misty Seed": { terrain: "Misty", stat: "spd" },
  "Psychic Seed": { terrain: "Psychic", stat: "spd" }
});
function isCalcItemWorking(pokemon) {
  return pokemon?.ability !== "Klutz";
}
function getCalcSeedBoost(pokemon, stat, terrain, grounded) {
  const seed = CALC_TERRAIN_SEEDS[pokemon.item];
  return isCalcItemWorking(pokemon) && grounded && seed && seed.terrain === terrain && seed.stat === stat ? 1 : 0;
}
function calcItemRecovery(item, maxHp, hp, used) {
  if (hp <= 0 || used) return { hp, used };
  if (item === "Sitrus Berry" && hp * 2 <= maxHp) {
    return { hp: Math.min(maxHp, hp + Math.floor(maxHp / 4)), used: true };
  }
  if (item === "Oran Berry" && hp * 2 <= maxHp) {
    return { hp: Math.min(maxHp, hp + 10), used: true };
  }
  return { hp, used };
}
// Exact 16×16 (and if needed 16×16×16) roll enumeration for the supplied
// deterministic battle settings. Each simulated hit uses its own first-use
// consumable state, not the first hit's damage for every subsequent hit.
function calcItemKoProbabilities(firstRolls, laterRolls, defPokemon, hpMax, extra = {}) {
  const item = isCalcItemWorking(defPokemon) ? defPokemon.item : "None";
  const thirdRolls = extra.thirdRolls || laterRolls;
  const applyHit = (hp, damage, hitNum, berryUsed) => {
    if (hp <= 0) return [{ hp: 0, used: berryUsed, weight: 1 }];
    // Focus Band is a 10% random survival check every time a lethal hit lands.
    // Focus Sash is a deterministic one-time survival from full HP only.
    if (item === "Focus Band" && damage >= hp) {
      return [
        { hp: 0, used: berryUsed, weight: 0.9 },
        { hp: 1, used: berryUsed, weight: 0.1 }
      ];
    }
    let remaining = item === "Focus Sash" && hitNum === 1 && hp === hpMax && damage >= hp
      ? 1 : Math.max(0, hp - damage);
    const recovered = calcItemRecovery(item, hpMax, remaining, berryUsed);
    return [{ ...recovered, weight: 1 }];
  };
  const afterTurn = (hp) => item === "Leftovers" && hp > 0
    ? Math.min(hpMax, hp + Math.max(1, Math.floor(hpMax / 16))) : hp;
  let ko1 = 0, ko2 = 0, ko3 = 0;
  const total2 = firstRolls.length * laterRolls.length;
  const total3 = total2 * thirdRolls.length;
  for (const d1 of firstRolls) {
    for (const first of applyHit(hpMax, d1, 1, false)) {
      if (first.hp <= 0) {
        ko1 += first.weight;
        ko2 += first.weight * laterRolls.length;
        ko3 += first.weight * laterRolls.length * thirdRolls.length;
        continue;
      }
      const firstEnd = afterTurn(first.hp);
      for (const d2 of laterRolls) {
        for (const second of applyHit(firstEnd, d2, 2, first.used)) {
          const weight2 = first.weight * second.weight;
          if (second.hp <= 0) {
            ko2 += weight2;
            ko3 += weight2 * thirdRolls.length;
            continue;
          }
          const secondEnd = afterTurn(second.hp);
          for (const d3 of thirdRolls) {
            for (const third of applyHit(secondEnd, d3, 3, second.used)) {
              if (third.hp <= 0) ko3 += weight2 * third.weight;
            }
          }
        }
      }
    }
  }
  const limit = n => Math.max(0, Math.min(1, n));
  return { ohko: limit(ko1 / firstRolls.length), two: limit(ko2 / total2), three: limit(ko3 / total3) };
}
function formatCalcKoProbability(p) {
  return (Math.round(p * 1000) / 10).toFixed(1).replace(/\.0$/, "") + "%";
}
function describeCalcItemEffect(item, role, result, pokemon, move) {
  if (!item || item === "None") return "";
  if (pokemon.ability === "Klutz") return `${item}: chưa phát huy hiệu ứng vì Pokémon có Klutz`;
  if (REG_MC_MEGA_STONES.includes(item)) return `${item}: dùng để Mega Evolution (thay đổi chỉ số/dạng), không cộng damage trực tiếp`;
  if (role === "atk") {
    if (item === 'Choice Band') return 'Choice Band: Attack ×1.5; khóa chiêu sau khi sử dụng';
    if (item === 'Choice Specs') return 'Choice Specs: Sp. Atk ×1.5; khóa chiêu sau khi sử dụng';
    if (item === 'Weakness Policy') return 'Weakness Policy: +2 Atk/SpA sau đòn siêu hiệu quả; dùng ô kích hoạt để tính';
    if (item === 'Toxic Orb') return 'Toxic Orb: gây Poison sau lượt; chọn Status Poisoned để tính Guts/Toxic Boost';
    if (item === 'Flame Orb') return 'Flame Orb: gây Burn sau lượt; chọn Status Burned để tính Guts/Facade';
    if (item === 'Adrenaline Orb') return 'Adrenaline Orb: +1 Speed sau Intimidate; không tăng damage trực tiếp';
    if (item === 'Mirror Herb') return 'Mirror Herb: sao chép bậc chỉ số của đối thủ; điền chỉ số Stage thủ công';
    if (item === "Choice Scarf") return "Choice Scarf: tăng Speed 50%, không tăng damage";
    if (item === "Normal Gem" && move && MOVES_DB[move.name]?.type !== "Normal") return "Normal Gem: chỉ kích hoạt với chiêu Normal";
    if (item === "Metronome") return `Metronome: đang tính lần dùng liên tiếp thứ ${Math.max(1, Math.min(6, pokemon.metronomeCount || 1))}`;
    if (item === "Life Orb") return "Life Orb: +30% damage, sau đòn đánh mất 10% HP tối đa (chưa tính HP người tấn công)";
    if (item === "Leek" || item === "Scope Lens") return `${item}: tăng tỉ lệ chí mạng; chỉ tính Crit khi bạn đánh dấu Crit`;
    if (["Wide Lens", "Zoom Lens", "Bright Powder"].includes(item)) return `${item}: ảnh hưởng độ chính xác/né tránh, không tăng damage khi đòn trúng`;
    if (item === "Shell Bell") return "Shell Bell: hồi 1/8 sát thương gây ra cho người tấn công, không cộng damage";
    if (item === "Big Root") return "Big Root: tăng HP hồi từ chiêu hút máu, không tăng damage";
  }
  if (role === "def") {
    if (item === 'Assault Vest') return 'Assault Vest: Sp. Def ×1.5; không thể chọn chiêu Status trong trận';
    if (item === "Focus Sash") return "Focus Sash: khi đầy HP, sống sót với 1 HP sau đòn chí tử; đã xét trong kết luận KO";
    if (item === "Focus Band") return "Focus Band: mỗi đòn chí tử có 10% cơ hội sống sót với 1 HP; đã tính xác suất ngẫu nhiên khi kết luận KO";
    if (item === "Leftovers") return "Leftovers: hồi 1/16 HP tối đa cuối lượt; đã xét khi tính xác suất 2HKO/3HKO";
    if (item === "Sitrus Berry" || item === "Oran Berry") return `${item}: hồi máu khi HP còn ≤50%; đã xét khi tính xác suất 2HKO/3HKO`;
    if (item === "Rocky Helmet") return "Rocky Helmet: người tấn công chịu sát thương phản đòn khi tiếp xúc, không giảm damage nhận";
    if (item === "Air Balloon") return "Air Balloon: miễn nhiễm Ground khi chưa bị phá, không giảm các hệ khác";
    if (item === "Iron Ball") return "Iron Ball: Pokémon bị kéo xuống đất, có thể bị chiêu Ground đánh trúng";
    if (CALC_RESIST_BERRIES[item]) return `${item}: chỉ giảm nửa damage của chiêu ${CALC_RESIST_BERRIES[item]} khi đủ điều kiện (một lần)`;
    if (CALC_TERRAIN_SEEDS[item]) return `${item}: cần ${CALC_TERRAIN_SEEDS[item].terrain} Terrain và Pokémon chạm đất để tăng chỉ số`;
  }
  return "";
}
function isGroundedForCalc(pokemon, form) {
  if (pokemon.item === "Iron Ball" && isCalcItemWorking(pokemon)) return true;
  return !form.types.includes("Flying") && pokemon.ability !== "Levitate" &&
    !(pokemon.item === "Air Balloon" && isCalcItemWorking(pokemon));
}

function computeSingleMoveDamage(atkSideKey, defSideKey, moveObj, options = {}) {
  const atk = calcState[atkSideKey];
  const def = calcState[defSideKey];
  const atkForm = getEffectiveForm(atk.species, atk.isMega, atk.item);
  const defForm = getEffectiveForm(def.species, def.isMega, def.item);
  const defMaxHp = calculateLv50Stat("hp", defForm.base.hp, def.sp.hp, def.nature);
  const moveMeta = MOVES_DB[moveObj.name] || { bp: 0, type: "Normal", cat: "Status", spread: false };

  const noDamage = (message) => ({
    rolls: Array(16).fill(0), min: 0, max: 0, minPct: 0, maxPct: 0,
    defMaxHp, koText: message, itemNotes: []
  });
  if (moveMeta.cat === "Status" || !moveMeta.bp || moveMeta.bp <= 0) {
    return noDamage("Status Move (0%)");
  }
  if (document.getElementById(`side-${defSideKey}-protect`)?.checked && moveObj.name !== "Feint") {
    return noDamage("Blocked by Protect");
  }

  const weather = calcState.field.weather;
  const terrain = calcState.field.terrain;
  let effType = moveMeta.type;
  let bp = moveObj.name === 'Last Respects'
    ? 50 + 50 * Math.max(0, Math.min(5, Math.trunc(Number(atk.alliesFainted) || 0)))
    : moveMeta.bp;
  const attackAbility = (atkForm.isMegaActive && atkForm.ability) || atk.ability;
  const defendAbility = (defForm.isMegaActive && defForm.ability) || def.ability;
  const attackerGrounded = isGroundedForCalc(atk, atkForm);
  const defenderGrounded = isGroundedForCalc(def, defForm);
  const ignoresDefAbility = ["Mold Breaker", "Teravolt", "Turboblaze"].includes(attackAbility);
  const defensiveAbility = ignoresDefAbility ? "" : defendAbility;
  const isPhys = moveMeta.cat === "Physical";
  const isBodyPress = moveObj.name === "Body Press";
  const itemNotes = [];
  const atkItem = isCalcItemWorking(atk) ? atk.item : "None";
  const defItem = isCalcItemWorking(def) ? def.item : "None";

  const bpModifiers = [];
  if (moveObj.name === 'Last Respects') {
    itemNotes.push(`Last Respects: ${Math.max(0, Math.min(5, atk.alliesFainted || 0))} đồng đội bị hạ → ${bp} BP`);
  }
  if (moveObj.name === 'Order Up' && atk.species === 'Dondozo' && atk.commanderActive) {
    const orderBonus = { Curly: 'Attack', Droopy: 'Defense', Stretchy: 'Speed' }[atk.commanderForm || 'Curly'];
    itemNotes.push(`Order Up: sau khi trúng, Dondozo +1 ${orderBonus}; lượt hiện tại chưa cộng thêm +1 này`);
  }
  if ((attackAbility === 'Flash Fire' || (atk.species === 'Heatran' && atkForm.isMegaActive)) && atk.flashFireBoost && effType === 'Fire') {
    bpModifiers.push(1.5);
    itemNotes.push('Flash Fire đã kích hoạt: chiêu Fire ×1.5 BP');
  }
  if (atkItem === "Normal Gem" && moveMeta.type === "Normal" && !options.skipAtkConsumables) {
    bpModifiers.push(1.3);
    itemNotes.push("Normal Gem: +30% Base Power (chỉ lần dùng đầu, sau đó tiêu thụ)");
  }
  if (moveObj.name === "Knock Off" && defItem !== "None" &&
      !REG_MC_MEGA_STONES.includes(defItem) && !options.skipDefConsumables) {
    bpModifiers.push(1.5);
    itemNotes.push("Knock Off: +50% sức mạnh khi mục tiêu vẫn đang giữ Item có thể bị đánh rơi");
  }
  if (effType === "Normal" && ["Pixilate", "Aerilate", "Refrigerate"].includes(attackAbility)) {
    effType = { Pixilate: "Fairy", Aerilate: "Flying", Refrigerate: "Ice" }[attackAbility];
    bpModifiers.push(1.2);
  }
  if (moveObj.name === "Weather Ball" && weather !== "None") {
    effType = { Sun: "Fire", Rain: "Water", Sand: "Rock", Snow: "Ice" }[weather] || "Normal";
    bp *= 2;
  }
  if (moveObj.name === "Facade" && atk.status !== "Healthy") bp *= 2;
  if (moveObj.name === "Acrobatics" && (!atk.item || atk.item === "None")) bp *= 2;
  if (moveObj.name === "Expanding Force" && terrain === "Psychic" && attackerGrounded) {
    bpModifiers.push(1.5);
  }
  if (attackAbility === 'Toxic Boost' && isPhys && atk.status === 'Poisoned') {
    // Pokémon Champions 1.3.0 wording: physical moves DOUBLE in power.
    bpModifiers.push(2);
    itemNotes.push('Toxic Boost: chiêu Physical ×2 khi bị Poison');
  }
  if (attackAbility === 'Transistor' && effType === 'Electric') {
    bpModifiers.push(1.3);
    itemNotes.push('Transistor: chiêu Electric ×1.3');
  }
  if (attackAbility === "Dragon's Maw" && effType === 'Dragon') {
    bpModifiers.push(1.5);
    itemNotes.push("Dragon's Maw: chiêu Dragon ×1.5");
  }
  if (attackAbility === "Tough Claws" && moveMeta.contact) bpModifiers.push(1.3);
  if (attackAbility === "Sharpness" && moveMeta.slicing) bpModifiers.push(1.5);
  if (attackAbility === "Water Bubble" && effType === "Water") bpModifiers.push(2);
  // Fairy Aura affects Fairy moves from both sides while the Mega form is active.
  if (effType === "Fairy" && [
    atkForm.isMegaActive ? atkForm.ability : attackAbility,
    defForm.isMegaActive ? defForm.ability : def.ability
  ].includes("Fairy Aura")) bpModifiers.push(1.33);
  if (attackAbility === "Technician" && bp <= 60) bpModifiers.push(1.5);
  if (attackAbility === "Mega Launcher" && ["Aura Sphere", "Water Pulse", "Dark Pulse", "Dragon Pulse"].includes(moveObj.name)) {
    bpModifiers.push(1.5);
  }
  if (attackerGrounded && (
    (terrain === "Electric" && effType === "Electric") ||
    (terrain === "Grassy" && effType === "Grass") ||
    (terrain === "Psychic" && effType === "Psychic")
  )) bpModifiers.push(1.3);
  if (defenderGrounded && terrain === "Grassy" && ["Earthquake", "Bulldoze", "Magnitude"].includes(moveObj.name)) {
    bpModifiers.push(0.5);
  }
  if (defenderGrounded && terrain === "Misty" && effType === "Dragon") bpModifiers.push(0.5);
  if (["Solar Beam", "Solar Blade"].includes(moveObj.name) && ["Rain", "Sand", "Snow"].includes(weather)) {
    bpModifiers.push(0.5);
  }
  // Chain BP multipliers first (fixed-point), then round the final power once.
  if (document.getElementById(`side-${atkSideKey}-hh`)?.checked) bpModifiers.push(1.5);
  if (bpModifiers.length) bp = Math.max(1, roundHalfDown(bp * chainFinalModifiers(bpModifiers) / 4096));

  // Ground/ability immunities (unless the attacker's ability suppresses them).
  if (effType === "Ground" && (defItem === "Air Balloon" ||
      (defensiveAbility === "Levitate" && defItem !== "Iron Ball"))) {
    return noDamage("Immune (Air Balloon / Levitate)");
  }
  const immunities = {
    Fire: ["Flash Fire", "Well-Baked Body"],
    Water: ["Water Absorb", "Storm Drain", "Dry Skin"],
    Electric: ["Volt Absorb", "Lightning Rod", "Motor Drive"],
    Grass: ["Sap Sipper"],
    Ground: ["Earth Eater"]
  };
  if ((immunities[effType] || []).includes(defensiveAbility)) return noDamage("Immune (Ability)");

  const defendingTypes = effType === "Ground" && defItem === "Iron Ball"
    ? defForm.types.filter(type => type !== "Flying") : defForm.types;
  let typeMult = getTypeEffectiveness(effType, defendingTypes);
  if (attackAbility === "Scrappy" && ["Normal", "Fighting"].includes(effType) && defForm.types.includes("Ghost")) {
    typeMult = getTypeEffectiveness(effType, defForm.types.filter((type) => type !== "Ghost"));
  }
  if (typeMult === 0) return noDamage("Immune (0x)");

  const atkStatKey = isBodyPress ? "def" : isPhys ? "atk" : "spa";
  const defStatKey = isPhys ? "def" : "spd";
  const rawA = calculateLv50Stat(atkStatKey, atkForm.base[atkStatKey], atk.sp[atkStatKey], atk.nature);
  const rawD = calculateLv50Stat(defStatKey, defForm.base[defStatKey], def.sp[defStatKey], def.nature);
  let atkStage = (defensiveAbility === 'Unaware' ? 0 : (atk.stages[atkStatKey] || 0) +
    (atk.species === 'Dondozo' && atk.commanderActive ? 2 : 0)) +
    (isBodyPress ? getCalcSeedBoost(atk, "def", terrain, attackerGrounded) : 0);
  if (isBodyPress && attackAbility === 'Water Compaction' && atk.mdAbilityActive) atkStage += 2;
  if (isBodyPress && getCalcSeedBoost(atk, "def", terrain, attackerGrounded)) {
    itemNotes.push(`${atkItem}: +1 Defense → tăng sức mạnh Body Press`);
  }
  let defStage = (attackAbility === 'Unaware' ? 0 : (def.stages[defStatKey] || 0) +
    (def.species === 'Dondozo' && def.commanderActive ? 2 : 0)) +
    getCalcSeedBoost(def, defStatKey, terrain, defenderGrounded);
  if (defStatKey === 'def' && defensiveAbility === 'Water Compaction' && def.mdAbilityActive) {
    defStage += 2;
    itemNotes.push('Water Compaction đã kích hoạt: +2 Defense (sau khi trúng Water trước đó)');
  }
  if (getCalcSeedBoost(def, defStatKey, terrain, defenderGrounded)) {
    itemNotes.push(`${defItem}: kích hoạt trên ${terrain} Terrain → +1 ${STAT_LABELS[defStatKey]}`);
  }
  if (atk.mdAbilityActive && attackAbility === 'Battle Bond' && ['atk','spa'].includes(atkStatKey)) {
    atkStage += 1;
    itemNotes.push('Battle Bond đã kích hoạt: +1 Attack/Sp. Atk/Speed sau KO (1 lần/trận)');
  }
  if (atk.mdAbilityActive && attackAbility === 'Special Order' && atkStatKey === 'spa') {
    atkStage += 1;
    itemNotes.push('Special Order: +1 Sp. Atk sau khi vào sân');
  }
  if (atk.mdItemActive && atkItem === 'Weakness Policy' && ['atk','spa'].includes(atkStatKey)) {
    atkStage += 2;
    itemNotes.push('Weakness Policy đã kích hoạt: +2 Attack/Sp. Atk (chỉ sau đòn siêu hiệu quả)');
  }
  if (moveObj.crit || MOVES_DB[moveObj.name]?.alwaysCrit) {
    atkStage = Math.max(0, atkStage);
    defStage = Math.min(0, defStage);
  }
  let A = Math.floor(rawA * getStageMultiplier(atkStage));
  let D = Math.floor(rawD * getStageMultiplier(defStage));

  if (attackAbility === "Slow Start" && !atk.slowStartEnded && isPhys && !isBodyPress) {
    A = Math.floor(A * 0.5);
    itemNotes.push("Slow Start: Attack ×0.5 trong 5 lượt đầu");
  }
  if (isPhys && atkItem === "Choice Band") A = Math.floor(A * 1.5);
  if (!isPhys && atkItem === "Choice Specs") A = Math.floor(A * 1.5);
  if (atkItem === "Light Ball" && atk.species === "Pikachu" && !isBodyPress) {
    A = A * 2;
    itemNotes.push("Light Ball: chỉ số tấn công của Pikachu ×2");
  }
  if (isPhys && ["Huge Power", "Pure Power"].includes(attackAbility)) A *= 2;
  if (isPhys && attackAbility === "Hustle") A = Math.floor(A * 1.5);
  if (isPhys && attackAbility === "Guts" && atk.status !== "Healthy") A = Math.floor(A * 1.5);
  if (!isPhys && attackAbility === "Solar Power" && weather === "Sun") A = Math.floor(A * 1.5);
  if (["Fire", "Ice"].includes(effType) && defensiveAbility === "Thick Fat") A = Math.floor(A * 0.5);

  if (!isPhys && defItem === "Assault Vest") {
    D = Math.floor(D * 1.5);
    itemNotes.push("Assault Vest: Sp. Def ×1.5, không thể sử dụng chiêu Status");
  }
  if (weather === "Sand" && defForm.types.includes("Rock") && !isPhys) D = Math.floor(D * 1.5);
  if (weather === "Snow" && defForm.types.includes("Ice") && isPhys) D = Math.floor(D * 1.5);
  if (isPhys && defensiveAbility === "Fur Coat") D *= 2;

  // Level 50 base damage; modifiers below must be applied in the correct order.
  let baseDamage = Math.floor(Math.floor(22 * bp * A / Math.max(1, D)) / 50) + 2;
  const isSpread = moveObj.name === "Expanding Force"
    ? terrain === "Psychic" && attackerGrounded
    : Boolean(moveMeta.spread);
  if (calcState.field.isDoubles && isSpread) baseDamage = roundHalfDown(baseDamage * 0.75);
  if (weather === "Sun") {
    if (effType === "Fire") baseDamage = roundHalfDown(baseDamage * 1.5);
    if (effType === "Water") baseDamage = roundHalfDown(baseDamage * 0.5);
  } else if (weather === "Rain") {
    if (effType === "Water") baseDamage = roundHalfDown(baseDamage * 1.5);
    if (effType === "Fire") baseDamage = roundHalfDown(baseDamage * 0.5);
  }
  if (moveObj.crit || MOVES_DB[moveObj.name]?.alwaysCrit) baseDamage = roundHalfDown(baseDamage * 1.5);

  const stabMult = atkForm.types.includes(effType)
    ? (attackAbility === "Adaptability" ? 2 : 1.5) : 1;
  if (attackAbility === 'Adaptability' && stabMult === 2) {
    itemNotes.push(`Adaptability: STAB chiêu ${effType} ×2 thay vì ×1.5`);
  }
  if (atk.species === 'Dondozo' && atk.commanderActive) {
    itemNotes.push('Commander: Dondozo +2 bậc Attack / Defense / SpA / SpD / Speed');
  }
  if (def.species === 'Dondozo' && def.commanderActive) {
    itemNotes.push('Commander: Dondozo phòng thủ +2 bậc các chỉ số (trừ HP)');
  }
  const isBurnedWeakened = isPhys && atk.status === "Burned" &&
    attackAbility !== "Guts" && moveObj.name !== "Facade";

  const finalMods = [];
  const reflectOn = document.getElementById(`side-${defSideKey}-reflect`)?.checked;
  const lsOn = document.getElementById(`side-${defSideKey}-lightscreen`)?.checked;
  const veilOn = document.getElementById(`side-${defSideKey}-auroraveil`)?.checked;
  if (!moveObj.crit && !MOVES_DB[moveObj.name]?.alwaysCrit && attackAbility !== "Infiltrator" &&
      ((isPhys && (reflectOn || veilOn)) || (!isPhys && (lsOn || veilOn)))) {
    finalMods.push(calcState.field.isDoubles ? 2732 / 4096 : 0.5);
  }
  if (document.getElementById(`side-${defSideKey}-friendguard`)?.checked) finalMods.push(0.75);
  if (atkItem === "Life Orb") finalMods.push(1.3);
  if (atkItem === "Expert Belt" && typeMult > 1) finalMods.push(1.2);
  if (atkItem === "Muscle Band" && isPhys) {
    finalMods.push(1.1);
    itemNotes.push("Muscle Band: ×1.1 sát thương Physical");
  }
  if (atkItem === "Wise Glasses" && !isPhys) {
    finalMods.push(1.1);
    itemNotes.push("Wise Glasses: ×1.1 sát thương Special");
  }
  if (CALC_TYPE_ITEMS[atkItem] === effType) {
    finalMods.push(1.2);
    itemNotes.push(`${atkItem}: ×1.2 chiêu hệ ${effType}`);
  }
  if (atkItem === "Metronome") {
    const uses = Math.max(1, Math.min(6, Number(atk.metronomeCount) || 1)) +
      (options.metronomeCountOffset || 0);
    const mult = Math.min(2, 1 + Math.max(0, uses - 1) * 0.1);
    finalMods.push(mult);
    itemNotes.push(`Metronome: lượt dùng liên tiếp thứ ${uses}, ×${mult.toFixed(1)} damage`);
  }
  const berryType = CALC_RESIST_BERRIES[defItem];
  const attackerStopsBerries = ["Unnerve", "As One"].includes(attackAbility);
  if (!options.skipDefConsumables && !attackerStopsBerries && berryType === effType &&
    (typeMult > 1 || defItem === "Chilan Berry")) {
    finalMods.push(0.5);
    itemNotes.push(`${defItem}: giảm 50% damage hệ ${effType} ở lần kích hoạt đầu`);
  }
  if (defensiveAbility === "Filter" && typeMult > 1) finalMods.push(0.75);
  if (defensiveAbility === "Solid Rock" && typeMult > 1) finalMods.push(0.75);
  if (defensiveAbility === "Multiscale" || defensiveAbility === "Shadow Shield") {
    finalMods.push(0.5); // assumes defender is at full HP in this calculator
  }
  if (defensiveAbility === "Heatproof" && effType === "Fire") finalMods.push(0.5);
  if (defensiveAbility === "Water Bubble" && effType === "Fire") finalMods.push(0.5);
  const finalModifier = chainFinalModifiers(finalMods);

  const rolls = [];
  for (let r = 85; r <= 100; r++) {
    let d = Math.floor(baseDamage * r / 100);
    if (stabMult !== 1) d = roundHalfDown(d * stabMult);
    d = Math.floor(d * typeMult);
    if (isBurnedWeakened) d = Math.floor(d * 0.5);
    d = roundHalfDown(d * finalModifier / 4096);
    rolls.push(Math.max(1, d));
  }

  const min = rolls[0], max = rolls[15];
  const minPct = Math.floor(min / defMaxHp * 1000) / 10;
  const maxPct = Math.floor(max / defMaxHp * 1000) / 10;
  if (options.skipKoCalculation) return { rolls, min, max, minPct, maxPct, defMaxHp, koText: "", itemNotes };
  // A type-resist Berry or Normal Gem is consumed on the first qualifying hit;
  // computing a multi-hit KO from the same 16 rolls would be incorrect.
  const laterRolls = computeSingleMoveDamage(atkSideKey, defSideKey, moveObj, {
    skipKoCalculation: true, skipDefConsumables: true, skipAtkConsumables: true,
    metronomeCountOffset: 1
  }).rolls;
  const thirdRolls = atkItem === "Metronome"
    ? computeSingleMoveDamage(atkSideKey, defSideKey, moveObj, {
        skipKoCalculation: true, skipDefConsumables: true,
        skipAtkConsumables: true, metronomeCountOffset: 2
      }).rolls
    : laterRolls;
  const chances = calcItemKoProbabilities(rolls, laterRolls, def, defMaxHp, { thirdRolls });
  let koText = "possible 4HKO+ (other effects not simulated)";
  if (chances.ohko >= 1) koText = "guaranteed OHKO";
  else if (chances.ohko > 0) koText = `${formatCalcKoProbability(chances.ohko)} chance to OHKO`;
  else if (chances.two >= 1) koText = "guaranteed 2HKO";
  else if (chances.two > 0) koText = `${formatCalcKoProbability(chances.two)} chance to 2HKO`;
  else if (chances.three >= 1) koText = "guaranteed 3HKO";
  else if (chances.three > 0) koText = `${formatCalcKoProbability(chances.three)} chance to 3HKO`;
  const itemDescriptions = [
    describeCalcItemEffect(atk.item, "atk", null, atk, moveObj),
    describeCalcItemEffect(def.item, "def", null, def, moveObj)
  ].filter(Boolean);
  // Keep only one explanation per item when the triggered modifier already
  // provides a more specific description.
  const notes = [...new Set([
    ...itemNotes,
    ...itemDescriptions.filter(note => !itemNotes.some(applied =>
      note.split(":")[0] === applied.split(":")[0]))
  ])];
  return { rolls, min, max, minPct, maxPct, defMaxHp, koText, itemNotes: notes };
}

function runDamageCalculation() {
  if (!calcState.p1 || !calcState.p2) {
    for (const side of ["p1", "p2"]) {
      const st = calcState[side];
      const nameEl = document.getElementById(`calc-top-${side}-name`);
      const moveEl = document.getElementById(`calc-top-${side}-moves`);
      if (nameEl) nameEl.textContent = st
        ? getEffectiveForm(st.species, st.isMega, st.item).displayName
        : (side === "p1" ? "Pokémon 1 chưa chọn" : "Pokémon 2 chưa chọn");
      if (moveEl) moveEl.innerHTML = st
        ? st.moves.map(m => `<div class="calc-pending-move"><span>${escapeHtml(m.name)}</span><span>—</span></div>`).join("")
        : `<button type="button" class="calc-pending-picker" onclick="openPokemonPicker({ mode: 'calc', side: '${side}' })">+ Chọn Pokémon</button>`;
    }
    document.getElementById("calc-headline").textContent = "Chọn Pokémon cho cả hai bên để tính sát thương";
    document.getElementById("calc-subline").textContent = "";
    const notesEl = document.getElementById("calc-item-effects");
    if (notesEl) { notesEl.textContent = ""; notesEl.classList.add("hidden"); }
    document.getElementById("calc-hp-range-text").textContent = "—";
    document.getElementById("calc-hp-bar-max").style.width = "0%";
    document.getElementById("calc-hp-bar-min").style.width = "0%";
    return;
  }
  const p1Form = getEffectiveForm(calcState.p1.species, calcState.p1.isMega, calcState.p1.item);
  const p2Form = getEffectiveForm(calcState.p2.species, calcState.p2.isMega, calcState.p2.item);

  document.getElementById("calc-top-p1-name").textContent = p1Form.displayName;
  document.getElementById("calc-top-p2-name").textContent = p2Form.displayName;

  const p1Results = calcState.p1.moves.map((m) => computeSingleMoveDamage("p1", "p2", m));
  const p2Results = calcState.p2.moves.map((m) => computeSingleMoveDamage("p2", "p1", m));

  document.getElementById("calc-top-p1-moves").innerHTML = calcState.p1.moves
    .map((m, idx) => {
      const res = p1Results[idx];
      const isSelected = calcState.activeSide === "p1" && calcState.p1.selectedMoveIdx === idx;
      return `
        <button type="button" onclick="selectCalcActiveMove('p1', ${idx})"
          class="calc-move-pill w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs ${
            isSelected ? "selected-move text-white font-bold" : "border-slate-800/80 bg-slate-900/50 text-slate-300 hover:border-slate-700"
          }">
          <span class="truncate">${escapeHtml(m.name)}</span>
          <span class="font-mono text-[11px] ${res.maxPct >= 100 ? "text-rose-400 font-bold" : "text-sky-300"}">
            ${res.minPct} - ${res.maxPct}%
          </span>
        </button>
      `;
    })
    .join("");

  document.getElementById("calc-top-p2-moves").innerHTML = calcState.p2.moves
    .map((m, idx) => {
      const res = p2Results[idx];
      const isSelected = calcState.activeSide === "p2" && calcState.p2.selectedMoveIdx === idx;
      return `
        <button type="button" onclick="selectCalcActiveMove('p2', ${idx})"
          class="calc-move-pill w-full flex items-center justify-between px-2.5 py-1.5 rounded-lg border text-xs ${
            isSelected ? "selected-move text-white font-bold" : "border-slate-800/80 bg-slate-900/50 text-slate-300 hover:border-slate-700"
          }">
          <span class="truncate">${escapeHtml(m.name)}</span>
          <span class="font-mono text-[11px] ${res.maxPct >= 100 ? "text-rose-400 font-bold" : "text-rose-300"}">
            ${res.minPct} - ${res.maxPct}%
          </span>
        </button>
      `;
    })
    .join("");

  const atkKey = calcState.activeSide;
  const defKey = atkKey === "p1" ? "p2" : "p1";
  const atk = calcState[atkKey];
  const def = calcState[defKey];
  const mIdx = atk.selectedMoveIdx;
  const activeMove = atk.moves[mIdx];
  const res = atkKey === "p1" ? p1Results[mIdx] : p2Results[mIdx];

  const aForm = atkKey === "p1" ? p1Form : p2Form;
  const dForm = defKey === "p1" ? p1Form : p2Form;
  const moveMeta = MOVES_DB[activeMove.name] || { cat: "Physical" };
  const atkStatUsed = activeMove.name === "Body Press" ? "def" : moveMeta.cat === "Physical" ? "atk" : "spa";
  const defStatUsed = moveMeta.cat === "Physical" ? "def" : "spd";

  const atkNatSign = NATURES[atk.nature]?.plus === atkStatUsed ? "+" : NATURES[atk.nature]?.minus === atkStatUsed ? "-" : "";
  const defNatSign = NATURES[def.nature]?.plus === defStatUsed ? "+" : NATURES[def.nature]?.minus === defStatUsed ? "-" : "";

  const headline = `${atk.sp[atkStatUsed]}${atkNatSign} ${STAT_LABELS[atkStatUsed]} ${aForm.displayName} ${activeMove.name} vs. ${def.sp.hp} HP / ${def.sp[defStatUsed]}${defNatSign} ${STAT_LABELS[defStatUsed]} ${dForm.displayName}: ${res.min} - ${res.max} (${res.minPct} - ${res.maxPct}%) -- ${res.koText}`;

  document.getElementById("calc-headline").textContent = headline;
  document.getElementById("calc-subline").textContent = `Possible damage amounts: (${res.rolls.join(", ")})`;
  const notesEl = document.getElementById("calc-item-effects");
  if (notesEl) {
    notesEl.textContent = res.itemNotes?.length ? "Hiệu ứng: " + res.itemNotes.join("  •  ") : "";
    notesEl.classList.toggle("hidden", !res.itemNotes?.length);
  }

  const remMinPct = Math.max(0, Number((100 - res.maxPct).toFixed(1)));
  const remMaxPct = Math.max(0, Number((100 - res.minPct).toFixed(1)));
  document.getElementById("calc-hp-range-text").textContent = `${remMinPct}% - ${remMaxPct}%`;
  document.getElementById("calc-hp-bar-max").style.width = `${remMaxPct}%`;
  document.getElementById("calc-hp-bar-min").style.width = `${remMinPct}%`;
}

// ============================================================================
// 3-SLOT VISUAL SPEED COMPARISON (WITH "+ Chọn Pokémon" EMPTY SLOTS)
// ============================================================================

function createSpeedCardObj(species = "Arcanine", overrides = {}) {
  const dexData = POKEDEX_MC[species] || POKEDEX_MC["Arcanine"];
  return {
    species,
    isMega: Boolean(overrides.isMega && dexData.megas),
    megaStone: overrides.megaStone || dexData.defaultMegaStone || null,
    sp: overrides.sp !== undefined ? overrides.sp : 0,
    natureMode: overrides.natureMode || "neutral", // 'minus' | 'neutral' | 'plus'
    stage: overrides.stage !== undefined ? overrides.stage : 0, // -6..+6
    weatherAbilityDouble: Boolean(overrides.weatherAbilityDouble),
    choiceScarf: Boolean(overrides.choiceScarf),
    tailwind: Boolean(overrides.tailwind)
  };
}

function initSpeedWorkspace() {
  speedSlots = [null, null, null];
  renderSpeedComparisonCards();
}

function clearAllSpeedSlots() {
  speedSlots = [null, null, null];
  renderSpeedComparisonCards();
  showToast("Đã xóa toàn bộ ô so sánh Speed.");
}

function removeSpeedSlot(slotIdx) {
  speedSlots[slotIdx] = null;
  renderSpeedComparisonCards();
}

function updateSpeedSlot(slotIdx, field, value) {
  const card = speedSlots[slotIdx];
  if (!card) return;

  if (field === "isMega") {
    const dexData = POKEDEX_MC[card.species];
    card.isMega = Boolean(value && dexData?.megas);
  } else if (field === "sp") {
    card.sp = Math.max(0, Math.min(32, parseInt(value, 10) || 0));
  } else if (field === "stage") {
    card.stage = Math.max(-6, Math.min(6, parseInt(value, 10) || 0));
  } else {
    card[field] = value;
  }

  // Updating an SP range input must NOT replace its DOM node during dragging.
  if (field === "sp") {
    updateSpeedComparisonLive();
    return;
  }

  renderSpeedComparisonCards();
}

// Capture the pointer for a full 0–32 SP drag even if the mouse leaves the thumb.
// We handle mouse, pen and touch with the same pointer events; keyboard still
// uses the range input's native `oninput` event.
let speedSpPointerDrag = null;

function setSpeedSpFromPointer(input, slotIdx, clientX) {
  const rect = input.getBoundingClientRect();
  // The thumb is ~16px wide, so its center moves inside these endpoints.
  const thumbRadius = 8;
  const usableWidth = Math.max(1, rect.width - thumbRadius * 2);
  const progress = Math.min(1, Math.max(0, (clientX - rect.left - thumbRadius) / usableWidth));
  const nextSp = Math.round(progress * 32);
  input.value = String(nextSp);
  if (speedSlots[slotIdx] && speedSlots[slotIdx].sp !== nextSp) {
    updateSpeedSlot(slotIdx, "sp", nextSp);
  }
}

function beginSpeedSpDrag(event, slotIdx) {
  if (event.pointerType === "mouse" && event.button !== 0) return;
  const input = event.currentTarget;
  event.preventDefault();
  speedSpPointerDrag = { input, slotIdx, pointerId: event.pointerId };
  input.setPointerCapture(event.pointerId);
  setSpeedSpFromPointer(input, slotIdx, event.clientX);
}

function moveSpeedSpDrag(event) {
  const active = speedSpPointerDrag;
  if (!active || active.input !== event.currentTarget || active.pointerId !== event.pointerId) return;
  event.preventDefault();
  setSpeedSpFromPointer(active.input, active.slotIdx, event.clientX);
}

function endSpeedSpDrag(event) {
  const active = speedSpPointerDrag;
  if (!active || active.input !== event.currentTarget || active.pointerId !== event.pointerId) return;
  speedSpPointerDrag = null;
  if (active.input.hasPointerCapture(event.pointerId)) {
    active.input.releasePointerCapture(event.pointerId);
  }
}

// Refresh only the output labels, winner badges and colors while dragging.
// Rebuilding #speed-cards-grid on every `input` releases the range thumb.
function updateSpeedComparisonLive() {
  const isTrickRoom = document.getElementById("speed-trick-room")?.checked || false;
  const active = speedSlots
    .map((card, slotIdx) => card ? { slotIdx, card, finalSpe: computeSpeedCardFinalValue(card).finalSpe } : null)
    .filter(Boolean);
  if (!active.length) return;

  const bestSpe = active.reduce((best, entry) =>
    isTrickRoom ? Math.min(best, entry.finalSpe) : Math.max(best, entry.finalSpe),
    isTrickRoom ? Infinity : -Infinity
  );

  active.forEach(({ slotIdx, card, finalSpe }) => {
    const cardEl = document.querySelector(`[data-speed-slot="${slotIdx}"]`);
    if (!cardEl) return;
    const isWinner = finalSpe === bestSpe;
    const valueEl = cardEl.querySelector("[data-speed-sp-value]");
    const speedEl = cardEl.querySelector("[data-speed-final-value]");
    const slider = cardEl.querySelector("[data-speed-sp-slider]");
    const badge = cardEl.querySelector("[data-speed-winner-badge]");
    const result = cardEl.querySelector("[data-speed-result-panel]");

    if (valueEl) valueEl.textContent = String(card.sp);
    if (speedEl) {
      speedEl.textContent = String(finalSpe);
      speedEl.classList.toggle("text-emerald-400", isWinner);
      speedEl.classList.toggle("text-white", !isWinner);
    }
    if (slider) {
      // Change the paint, not the input element or its current pointer capture.
      const percentage = (card.sp / 32) * 100;
      slider.style.background = `linear-gradient(to right, #38bdf8 0%, #38bdf8 ${percentage}%, #1e293b ${percentage}%, #1e293b 100%)`;
    }
    cardEl.classList.toggle("border-emerald-500", isWinner);
    cardEl.classList.toggle("border-slate-800", !isWinner);
    cardEl.classList.toggle("shadow-lg", isWinner);
    cardEl.classList.toggle("shadow-emerald-500/15", isWinner);

    if (result) {
      result.classList.toggle("bg-emerald-500/10", isWinner);
      result.classList.toggle("border-emerald-500/40", isWinner);
      result.classList.toggle("bg-slate-950/90", !isWinner);
      result.classList.toggle("border-slate-800", !isWinner);
    }
    if (badge) {
      badge.textContent = isWinner ? (isTrickRoom ? "Đi trước (TR)" : "Nhanh nhất") : `Slot #${slotIdx + 1}`;
      badge.className = isWinner
        ? "inline-flex items-center px-2.5 py-0.5 rounded-full bg-emerald-500 text-slate-950 text-[11px] font-extrabold tracking-wide shadow"
        : "text-[11px] font-semibold text-slate-500";
    }
  });
}

function computeSpeedCardFinalValue(card) {
  const form = getEffectiveForm(card.species, card.isMega, card.megaStone);
  const natName = card.natureMode === "plus" ? "Timid" : card.natureMode === "minus" ? "Brave" : "Serious";
  let spe = calculateLv50Stat("spe", form.base.spe, card.sp, natName);

  spe = Math.floor(spe * getStageMultiplier(card.stage));

  if (card.weatherAbilityDouble) {
    spe = Math.floor(spe * 2);
  }
  if (card.choiceScarf) {
    spe = Math.floor(spe * 1.5);
  }
  if (card.tailwind) {
    spe = Math.floor(spe * 2);
  }

  return { finalSpe: spe, form };
}

function renderSpeedComparisonCards() {
  const grid = document.getElementById("speed-cards-grid");
  const emptyHint = document.getElementById("speed-empty-hint");
  if (!grid) return;

  const isTrickRoom = document.getElementById("speed-trick-room")?.checked || false;

  const computedSlots = speedSlots.map((card, slotIdx) => {
    if (!card) return { slotIdx, card: null };
    const res = computeSpeedCardFinalValue(card);
    return { slotIdx, card, finalSpe: res.finalSpe, form: res.form };
  });

  const activeItems = computedSlots.filter((s) => s.card !== null);
  if (emptyHint) {
    if (activeItems.length === 0) {
      emptyHint.classList.remove("hidden");
    } else {
      emptyHint.classList.add("hidden");
    }
  }

  const bestSpe = activeItems.reduce((best, item) => {
    if (best === null) return item.finalSpe;
    return isTrickRoom ? Math.min(best, item.finalSpe) : Math.max(best, item.finalSpe);
  }, null);

  const stagesList = [-6, -5, -4, -3, -2, -1, 0, 1, 2, 3, 4, 5, 6];

  grid.innerHTML = computedSlots
    .map(({ slotIdx, card, finalSpe, form }) => {
      if (!card) {
        return `
          <button type="button" onclick="openPokemonPicker({ mode: 'speed', slotIdx: ${slotIdx} })"
            class="glass-panel rounded-2xl p-5 min-h-[150px] border border-slate-800/90 hover:border-sky-500/60 transition flex items-center justify-center group">
            <div class="w-full h-full min-h-[112px] rounded-xl border-2 border-dashed border-slate-700/90 group-hover:border-sky-400/70 flex items-center justify-center gap-2 text-sm font-bold text-slate-300 group-hover:text-sky-300 transition">
              <span>+ Chọn Pokémon</span>
            </div>
          </button>
        `;
      }

      const dexData = POKEDEX_MC[card.species] || POKEDEX_MC["Arcanine"];
      const isWinner = bestSpe !== null && finalSpe === bestSpe;
      const badgeLabel = isTrickRoom ? "Đi trước (TR)" : "Nhanh nhất";

      const stageButtonsHtml = stagesList
        .map((st) => {
          const isCurrent = card.stage === st;
          const label = st > 0 ? `+${st}` : `${st}`;
          return `
            <button type="button" onclick="updateSpeedSlot(${slotIdx}, 'stage', ${st})"
              class="py-1 rounded text-[11px] font-mono font-bold transition ${
                isCurrent
                  ? "bg-sky-500 text-slate-950 shadow-sm shadow-sky-500/40"
                  : "bg-slate-900 hover:bg-slate-800 text-slate-300 border border-slate-800"
              }">
              ${label}
            </button>
          `;
        })
        .join("");

      return `
        <div data-speed-slot="${slotIdx}" class="glass-panel rounded-2xl p-5 relative flex flex-col justify-between space-y-4 border-2 transition-[border-color,box-shadow] ${
          isWinner
            ? "border-emerald-500 shadow-lg shadow-emerald-500/15"
            : "border-slate-800"
        }">
          <div class="flex items-center justify-between gap-2 min-h-[28px]">
            <div>
              <span data-speed-winner-badge class="${isWinner
                ? "inline-flex items-center px-2.5 py-0.5 rounded-full bg-emerald-500 text-slate-950 text-[11px] font-extrabold tracking-wide shadow"
                : "text-[11px] font-semibold text-slate-500"}">${isWinner ? badgeLabel : `Slot #${slotIdx + 1}`}</span>
            </div>
            <div class="flex items-center gap-1.5">
              <button type="button" onclick="openPokemonPicker({ mode: 'speed', slotIdx: ${slotIdx} })"
                class="px-2.5 py-1 rounded-lg bg-slate-900 hover:bg-slate-800 border border-slate-700 text-[11px] font-semibold text-sky-300 transition">
                Đổi Pokémon
              </button>
              <button type="button" onclick="removeSpeedSlot(${slotIdx})"
                class="w-7 h-7 rounded-full bg-slate-900 hover:bg-rose-500/20 border border-slate-700 hover:border-rose-500/40 text-slate-400 hover:text-rose-300 flex items-center justify-center text-xs transition"
                title="Xóa Pokémon này">
                ✕
              </button>
            </div>
          </div>

          <div class="flex flex-col items-center text-center space-y-2">
            <button type="button" onclick="openPokemonPicker({ mode: 'speed', slotIdx: ${slotIdx} })"
              title="Nhấn để đổi Pokémon khác"
              class="w-20 h-20 rounded-full bg-slate-900/90 hover:bg-slate-800 border border-slate-700/80 hover:border-sky-400 flex items-center justify-center shadow-inner transition group">
              ${buildSpriteImgHtml(form, "w-[72px] h-[72px]", "group-hover:scale-105 transition")}
            </button>

            <div class="flex items-center justify-center gap-1.5">
              <button type="button" onclick="openPokemonPicker({ mode: 'speed', slotIdx: ${slotIdx} })"
                class="text-base font-extrabold text-white hover:text-sky-300 transition">
                ${escapeHtml(form.displayName)}
              </button>
              ${
                dexData.megas
                  ? `<label class="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border text-[10px] font-extrabold cursor-pointer transition ${
                      card.isMega
                        ? "bg-pink-500/20 border-pink-500/50 text-pink-300"
                        : "bg-slate-900 border-slate-700 text-slate-400"
                    }">
                      <input type="checkbox" ${card.isMega ? "checked" : ""} onchange="updateSpeedSlot(${slotIdx}, 'isMega', this.checked)" class="hidden" />
                      <span>Mega</span>
                    </label>`
                  : ""
              }
            </div>

            <div class="flex items-center justify-center gap-1.5">
              ${renderTypeBadgesHtml(form.types)}
            </div>

            <div class="text-xs text-slate-400">
              Base Speed: <span class="font-mono font-extrabold text-white">${form.base.spe}</span>
            </div>
          </div>

          <div class="space-y-1.5">
            <div class="flex items-center justify-between text-xs">
              <span class="font-bold text-slate-200">Stat Points (SP) vào Speed</span>
              <span data-speed-sp-value class="font-mono font-extrabold text-sky-400">${card.sp}</span>
            </div>
            <input data-speed-sp-slider type="range" min="0" max="32" step="1" value="${card.sp}"
              aria-label="Stat Points Speed - Pokémon ${slotIdx + 1}"
              oninput="updateSpeedSlot(${slotIdx}, 'sp', this.value)"
              onpointerdown="beginSpeedSpDrag(event, ${slotIdx})"
              onpointermove="moveSpeedSpDrag(event)"
              onpointerup="endSpeedSpDrag(event)"
              onpointercancel="endSpeedSpDrag(event)"
              onlostpointercapture="endSpeedSpDrag(event)"
              style="touch-action: none; user-select: none; background: linear-gradient(to right, #38bdf8 0%, #38bdf8 ${card.sp / 32 * 100}%, #1e293b ${card.sp / 32 * 100}%, #1e293b 100%);"
              class="sp-slider w-full speed-sp-drag-slider" />
          </div>

          <div class="space-y-1.5">
            <label class="block text-xs font-bold text-slate-200">Nature ảnh hưởng Speed</label>
            <div class="grid grid-cols-3 gap-1 bg-slate-950/90 p-1 rounded-xl border border-slate-800 text-xs">
              <button type="button" onclick="updateSpeedSlot(${slotIdx}, 'natureMode', 'minus')"
                class="py-1.5 rounded-lg font-bold transition ${
                  card.natureMode === "minus"
                    ? "bg-slate-800 text-sky-300 border border-sky-500/40 shadow-sm"
                    : "text-slate-400 hover:text-slate-200"
                }">
                Giảm
              </button>
              <button type="button" onclick="updateSpeedSlot(${slotIdx}, 'natureMode', 'neutral')"
                class="py-1.5 rounded-lg font-bold transition ${
                  card.natureMode === "neutral"
                    ? "bg-slate-800 text-white border border-slate-600 shadow-sm"
                    : "text-slate-400 hover:text-slate-200"
                }">
                Trung tính
              </button>
              <button type="button" onclick="updateSpeedSlot(${slotIdx}, 'natureMode', 'plus')"
                class="py-1.5 rounded-lg font-bold transition ${
                  card.natureMode === "plus"
                    ? "bg-slate-800 text-rose-300 border border-rose-500/40 shadow-sm"
                    : "text-slate-400 hover:text-slate-200"
                }">
                Tăng
              </button>
            </div>
          </div>

          <div class="space-y-1.5">
            <div class="flex items-center justify-between text-xs">
              <span class="font-bold text-slate-200">Thang bậc Speed trong trận (tăng / giảm)</span>
              <span class="font-mono font-extrabold text-sky-400">${card.stage > 0 ? "+" + card.stage : card.stage}</span>
            </div>
            <div class="grid gap-0.5" style="grid-template-columns: repeat(13, minmax(0, 1fr));">
              ${stageButtonsHtml}
            </div>
            <p class="text-[10px] leading-relaxed text-slate-400">
              0 = không đổi · số dương = được tăng tốc · số âm = bị giảm tốc (khi dính kỹ năng làm giảm Speed)
            </p>
          </div>

          <div class="space-y-2 pt-1">
            <div class="text-xs font-bold text-slate-200">Chọn thêm yếu tố ảnh hưởng tốc độ khác</div>

            <label class="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer select-none">
              <input type="checkbox" ${card.weatherAbilityDouble ? "checked" : ""}
                onchange="updateSpeedSlot(${slotIdx}, 'weatherAbilityDouble', this.checked)"
                class="w-4 h-4 rounded border-slate-700 bg-slate-900 text-sky-500 focus:ring-0" />
              <span>Nhân đôi do thời tiết/ability (vd Swift Swim + Mưa)</span>
            </label>

            <label class="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer select-none">
              <input type="checkbox" ${card.choiceScarf ? "checked" : ""}
                onchange="updateSpeedSlot(${slotIdx}, 'choiceScarf', this.checked)"
                class="w-4 h-4 rounded border-slate-700 bg-slate-900 text-sky-500 focus:ring-0" />
              <span>Choice Scarf</span>
            </label>

            <label class="flex items-center gap-2.5 text-xs text-slate-300 cursor-pointer select-none">
              <input type="checkbox" ${card.tailwind ? "checked" : ""}
                onchange="updateSpeedSlot(${slotIdx}, 'tailwind', this.checked)"
                class="w-4 h-4 rounded border-slate-700 bg-slate-900 text-sky-500 focus:ring-0" />
              <span>Tailwind (đồng đội hỗ trợ)</span>
            </label>
          </div>

          <div data-speed-result-panel class="rounded-xl p-3 text-center border ${
            isWinner
              ? "bg-emerald-500/10 border-emerald-500/40"
              : "bg-slate-950/90 border-slate-800"
          }">
            <div class="text-[11px] font-semibold text-slate-400">Tốc độ cuối cùng</div>
            <div data-speed-final-value class="font-mono text-3xl font-extrabold mt-0.5 ${
              isWinner ? "text-emerald-400" : "text-white"
            }">
              ${finalSpe}
            </div>
          </div>
        </div>
      `;
    })
    .join("");
}

// ============================================================================
// GEMINI VISION AI TEAM IMAGE SCANNER
// ============================================================================

function saveGeminiKey(val) {
  localStorage.setItem(STORAGE_KEY_GEMINI_KEY, val.trim());
  showToast("Đã lưu Gemini API Key trên trình duyệt!", "success");
}

function handleAiImageSelect(event) {
  // Multiple selections append to the current gallery instead of replacing it.
  const files = [...(event.target.files || [])];
  event.target.value = ""; // Re-selecting the same file is allowed.
  processAiImageFiles(files);
}

function processAiImageFile(file) {
  // Backwards-compatible entry point for existing paste integrations.
  return processAiImageFiles([file]);
}

function readAiImageFile(file) {
  return new Promise((resolve, reject) => {
    if (!file || !["image/png", "image/jpeg", "image/webp"].includes(file.type)) {
      reject(new Error("Chỉ hỗ trợ ảnh PNG, JPG hoặc WEBP."));
      return;
    }
    if (file.size > 15 * 1024 * 1024) {
      reject(new Error("Mỗi ảnh phải nhỏ hơn hoặc bằng 15 MB."));
      return;
    }
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("Không đọc được ảnh " + (file.name || "đã chọn") + "."));
    reader.onload = () => {
      const rawDataUrl = reader.result;
      if (typeof rawDataUrl !== "string" || !rawDataUrl.includes(",")) {
        reject(new Error("Dữ liệu ảnh không hợp lệ."));
        return;
      }
      const finish = (dataUrl, mimeType) => resolve({
        name: file.name || "Ảnh dán",
        mimeType,
        base64: dataUrl.slice(dataUrl.indexOf(",") + 1),
        previewUrl: dataUrl
      });
      const image = new Image();
      image.onload = () => {
        try {
          // Preserve small EV/SP numbers across all three uploaded screenshots.
          const maxDim = 2048;
          const scale = Math.min(1, maxDim / Math.max(image.naturalWidth, image.naturalHeight));
          const canvas = document.createElement("canvas");
          canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
          canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
          canvas.getContext("2d").drawImage(image, 0, 0, canvas.width, canvas.height);
          const mimeType = file.type === "image/png" ? "image/png" : "image/jpeg";
          finish(canvas.toDataURL(mimeType, 0.92), mimeType);
        } catch (error) {
          // A supported source image may still be readable without canvas conversion.
          finish(rawDataUrl, file.type);
        }
      };
      image.onerror = () => finish(rawDataUrl, file.type);
      image.src = rawDataUrl;
    };
    reader.readAsDataURL(file);
  });
}

function processAiImageFiles(files) {
  if (aiScanBusy) {
    showToast("Đợi lượt quét hiện tại hoàn tất trước khi thêm ảnh.", "warn");
    return aiImageAddQueue;
  }
  const valid = [...files].filter(Boolean);
  const slots = AI_MAX_IMAGES - aiSelectedImages.length - aiQueuedImageCount;
  if (slots <= 0) {
    showToast("Chỉ được chọn tối đa 3 ảnh mỗi lần quét.", "warn");
    return aiImageAddQueue;
  }
  if (valid.length > slots) {
    showToast(`Chỉ thêm được ${slots} ảnh nữa (tối đa ${AI_MAX_IMAGES} ảnh).`, "warn");
  }
  for (const file of valid.slice(0, slots)) {
    const generation = aiImageGeneration;
    aiQueuedImageCount++;
    aiImageAddQueue = aiImageAddQueue.then(async () => {
      const image = await readAiImageFile(file);
      if (generation !== aiImageGeneration) return; // Cleared while reading.
      aiSelectedImages.push({ id: aiImageNextId++, ...image });
      setAiScanStatus("");
    }).catch(error => {
      showToast(error.message || "Không thêm được ảnh.", "error");
      setAiScanStatus(error.message || "Không thêm được ảnh.", "error");
    }).finally(() => {
      aiQueuedImageCount--;
      renderAiImageGallery();
    });
  }
  renderAiImageGallery();
  return aiImageAddQueue;
}

function removeAiImage(id) {
  if (aiScanBusy) return;
  aiSelectedImages = aiSelectedImages.filter(image => image.id !== id);
  renderAiImageGallery();
}

function clearAiImages() {
  if (aiScanBusy) return;
  aiImageGeneration++;
  aiSelectedImages = [];
  renderAiImageGallery();
  setAiScanStatus("");
}

function renderAiImageGallery() {
  const gallery = document.getElementById("ai-preview-list");
  const input = document.getElementById("ai-image-input");
  const counter = document.getElementById("ai-image-count");
  const hint = document.getElementById("ai-upload-hint");
  const clearButton = document.getElementById("ai-clear-all-btn");
  const scanButton = document.getElementById("btn-run-ai-scan");
  const usedSlots = aiSelectedImages.length + aiQueuedImageCount;
  const full = usedSlots >= AI_MAX_IMAGES;
  if (counter) counter.textContent = `${aiSelectedImages.length}/${AI_MAX_IMAGES} ảnh đã chọn` +
    (aiQueuedImageCount ? ` · đang xử lý ${aiQueuedImageCount}` : "");
  if (hint) hint.textContent = full ? "Đã đủ 3 ảnh · xóa ảnh để chọn ảnh khác" :
    "Chọn thêm ảnh, kéo thả hoặc dán Ctrl+V · PNG, JPG, WEBP";
  if (input) input.disabled = full || aiScanBusy;
  if (clearButton) {
    clearButton.classList.toggle("hidden", aiSelectedImages.length === 0);
    clearButton.disabled = aiScanBusy;
  }
  if (scanButton) scanButton.disabled = aiScanBusy || aiQueuedImageCount > 0 || aiSelectedImages.length === 0;
  if (!gallery) return;
  gallery.replaceChildren();
  gallery.classList.toggle("hidden", aiSelectedImages.length === 0);
  aiSelectedImages.forEach((image, idx) => {
    const tile = document.createElement("div");
    tile.className = "ai-preview-tile";
    const img = document.createElement("img");
    img.src = image.previewUrl;
    img.alt = `Ảnh ${idx + 1}: ${image.name}`;
    img.loading = "lazy";
    const number = document.createElement("span");
    number.className = "ai-preview-index";
    number.textContent = `Ảnh ${idx + 1}`;
    const remove = document.createElement("button");
    remove.type = "button";
    remove.className = "ai-preview-remove";
    remove.textContent = "×";
    remove.setAttribute("aria-label", `Xóa ảnh ${idx + 1}`);
    remove.title = "Xóa ảnh này";
    remove.disabled = aiScanBusy;
    remove.addEventListener("click", () => removeAiImage(image.id));
    tile.append(img, number, remove);
    gallery.appendChild(tile);
  });
}

function setupAiImageDropZone() {
  const zone = document.getElementById("ai-upload-zone");
  if (!zone) return;
  zone.addEventListener("dragover", (event) => {
    event.preventDefault();
    if (!aiScanBusy) zone.classList.add("ai-drop-active");
  });
  zone.addEventListener("dragleave", () => zone.classList.remove("ai-drop-active"));
  zone.addEventListener("drop", (event) => {
    event.preventDefault();
    zone.classList.remove("ai-drop-active");
    if (event.dataTransfer?.files?.length) processAiImageFiles(event.dataTransfer.files);
  });
  renderAiImageGallery();
}

function setAiScanStatus(message, level = "info") {
  const el = document.getElementById("ai-scan-status");
  if (!el) return;
  el.textContent = message;
  el.classList.toggle("hidden", !message);
  el.classList.remove("text-rose-300", "text-emerald-300", "text-sky-300");
  el.classList.add(level === "error" ? "text-rose-300" : level === "success" ? "text-emerald-300" : "text-sky-300");
}

function explainGeminiFailure(status, error, modelName = GEMINI_AI_MODEL) {
  const details = typeof error?.message === "string" ? error.message : "";
  if (status === 401 || status === 403) {
    return `HTTP ${status}: API Key không hợp lệ, bị giới hạn hoặc thiếu quyền sử dụng model. Kiểm tra khóa trong Google AI Studio. ${details}`.trim();
  }
  if (status === 404) {
    return `HTTP 404: Không tìm thấy endpoint/model, hoặc dự án/API Key chưa được cấp quyền truy cập ${modelName}. Kiểm tra Models trong Google AI Studio. ${details}`.trim();
  }
  if (status === 429) {
    return `HTTP 429: Đã chạm giới hạn lượt gọi (rate limit) hoặc quota. ${details}`.trim();
  }
  if (status >= 500) {
    return `HTTP ${status}: Dịch vụ Gemini tạm thời không khả dụng. ${details}`.trim();
  }
  return `HTTP ${status}: ${details || "Gemini API trả về lỗi không xác định."}`;
}

function isRetryableGeminiStatus(status) {
  return status === 429 || status === 500 || status === 502 || status === 503 || status === 504;
}

function waitMs(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function callGeminiInteractionsOnce(apiKey, modelName, promptText, images) {
  // Google's documented Interactions API for inline base64 images.
  const response = await fetch("https://generativelanguage.googleapis.com/v1beta/interactions", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-goog-api-key": apiKey
    },
    body: JSON.stringify({
      model: modelName,
      store: false,
      generation_config: {
        temperature: 0.1
      },
      input: [
        { type: "text", text: promptText },
        ...images.map(image => ({
          type: "image", data: image.base64, mime_type: image.mimeType
        }))
      ]
    })
  });

  const data = await response.json().catch(() => ({}));
  return { response, data };
}

function extractInteractionText(data) {
  if (typeof data?.output_text === "string" && data.output_text.trim()) {
    return data.output_text;
  }
  // Interactions can also expose the model output in steps.
  const modelSteps = (data?.steps || []).filter((step) => step.type === "model_output");
  return modelSteps.flatMap((step) => step.content || [])
    .filter((part) => part.type === "text" && typeof part.text === "string")
    .map((part) => part.text).join("\n");
}

async function analyzeTeamImageWithAI() {
  const apiKey = document.getElementById("ai-api-key").value.trim();
  if (!apiKey) {
    showToast("Vui lòng nhập Gemini API Key trước khi quét!", "warn");
    return;
  }
  if (!aiSelectedImages.length) {
    showToast("Vui lòng chọn hoặc dán 1–3 ảnh đội hình!", "warn");
    return;
  }
  if (aiQueuedImageCount > 0) {
    showToast("Ảnh đang được xử lý, hãy quét khi đã đủ ảnh.", "warn");
    return;
  }

  const btn = document.getElementById("btn-run-ai-scan");
  if (aiScanBusy || btn.disabled) return;
  const imagesForRequest = aiSelectedImages.map(({ base64, mimeType }) => ({ base64, mimeType }));
  const btnText = document.getElementById("ai-scan-btn-text");
  aiScanBusy = true;
  renderAiImageGallery();

  const promptText = `Read ALL ${imagesForRequest.length} supplied VGC Regulation M-D screenshots together as evidence for ONE Pokémon team, and transcribe up to 6 UNIQUE Pokémon into Showdown-style plain text. Some screenshots may show the same Pokémon or different parts of its build: merge those details by species/form and item instead of duplicating Pokémon. Use the clearest close-up for unreadable text. Never invent a value that is not visible in any screenshot. Output only Pokémon blocks separated by blank lines, no Markdown:
Species @ Item
Ability: <Ability>
Level: 50
EVs: 252 Atk / 4 SpD / 252 Spe
SPs: 26 HP / 30 Atk / 1 Def / 4 SpD / 5 Spe
<Nature> Nature
- Move 1
- Move 2
- Move 3
- Move 4

CRITICAL RULES FOR EVs AND STAT POINTS:
1. The EVs and SPs above are ONLY EXAMPLES, not defaults. NEVER copy them unless exactly visible in the image.
2. If the image EXPLICITLY shows an EV distribution (e.g. 252 Atk / 4 SpD / 252 Spe), add exactly ONE 'EVs:' line for that Pokémon with the visible numbers and labels. Do NOT infer or guess missing EVs.
3. If the image shows Pokémon Champions STAT POINTS / SP (including +number labels on PokéChampDex stat bars such as +26 HP, +30 Atk), add exactly ONE 'SPs:' line with the numbers shown. If a stat has no +number but others do, treat its SP as 0. Do not confuse final Lv.50 stats (e.g. HP 201, Spe 154) with EVs or SPs.
4. If there is NO readable EV or SP allocation for a Pokémon, OMIT both lines entirely. Do NOT fill in a popular set, 252/252/4, or zeros as text.
5. Preserve numeric values exactly as visible; do not pre-convert between EVs and SPs. If both are explicitly displayed, output SPs only.
6. Keep items, abilities, natures, and four moves exact if shown. Infer a competitive Nature ONLY if hidden. Do not hallucinate individual hidden EVs/SPs.
7. Use base species + Mega Stone (never 'Mega <Species>' as the input species). Mega Floette is 'Floette-Eternal @ Floettite' with pre-Mega Ability: Flower Veil.
8. If part of the image is unclear, omit unreadable allocation data rather than inventing it.`;

  try {
    let lastError = null;
    let data = null;

    for (const modelName of GEMINI_FALLBACK_MODELS) {
      const maxAttempts = 2;
      for (let attempt = 1; attempt <= maxAttempts; attempt++) {
        btnText.textContent = `⏳ ${modelName} đang phân tích (lần ${attempt}/${maxAttempts})...`;
        setAiScanStatus(`Đang gửi ${imagesForRequest.length} ảnh tới ${modelName} (lần thử ${attempt}/${maxAttempts})...`);

        const res = await callGeminiInteractionsOnce(apiKey, modelName, promptText, imagesForRequest);
        if (res.response.ok) {
          data = res.data;
          lastError = null;
          break;
        }

        lastError = new Error(explainGeminiFailure(res.response.status, res.data.error, modelName));
        if (!isRetryableGeminiStatus(res.response.status) || attempt === maxAttempts) {
          break;
        }

        const delay = attempt * 600;
        setAiScanStatus(`${modelName} đang quá tải (${res.response.status}), thử lại sau ${delay / 1000}s...`);
        await waitMs(delay);
      }
      if (data) break;
    }

    if (!data) {
      throw lastError || new Error("Không nhận được phản hồi hợp lệ từ Gemini API.");
    }

    const rawText = extractInteractionText(data);
    const cleaned = rawText.replace(/```[a-z]*\n?/gi, "").replace(/```/g, "").trim();
    if (!cleaned) {
      throw new Error("Gemini phản hồi thành công nhưng không trả văn bản. Kiểm tra nội dung ảnh và thử lại.");
    }
    document.getElementById("ai-output-textarea").value = normalizeAiShowdownText(cleaned);
    setAiScanStatus("Đã quét ảnh thành công.", "success");
    showToast("Quét ảnh đội hình thành công!", "success");
  } catch (err) {
    // Do not log the API key or the input image data.
    console.error("Gemini AI scanner:", err.message);
    const errorMessage = err instanceof TypeError && /failed to fetch|networkerror/i.test(err.message)
      ? "Không kết nối được tới Gemini. Kiểm tra mạng và Console → Network. Nếu báo CORS, xác nhận app.js mới đã được tải (không còn header Api-Revision)."
      : err.message;
    setAiScanStatus(errorMessage, "error");
    showToast("Quét AI thất bại. Xem thông báo dưới nút Quét ảnh.", "error");
  } finally {
    aiScanBusy = false;
    renderAiImageGallery();
    btnText.textContent = "✨ Quét ảnh nhận diện đội hình";
  }
}

// Normalize the text shown to the user, not only the hidden import step.
// This prevents a successful scan from displaying "Mega Floette" as the team species.
function normalizeAiShowdownText(text) {
  const knownSpecies = Object.keys(POKEDEX_MC);
  return text.split(/\n\s*\n/).map(block => {
    const lines = block.split("\n");
    if (!lines.length || !lines[0].trim()) return block;
    const header = lines[0].trim();
    const at = header.indexOf("@");
    let rawSpecies = (at < 0 ? header : header.slice(0, at)).trim();
    let item = at < 0 ? "" : header.slice(at + 1).trim();
    if (/^floette\s*\(eternal(?: flower)?\)$/i.test(rawSpecies)) rawSpecies = "Floette-Eternal";
    const resolved = resolveImportedSpecies(rawSpecies, item, knownSpecies);
    if (!resolved) return block;
    const dex = POKEDEX_MC[resolved.species];
    if (resolved.forcedMega && dex?.megas && !dex.megas[item]) item = resolved.megaStone || dex.defaultMegaStone;
    if (resolved.species === "Floette-Eternal" && item === "Floettite") {
      // An OTS/Showdown paste lists the original form's Ability, not its post-Mega one.
      for (let i = 1; i < lines.length; i++) {
        if (/^\s*Ability:\s*Fairy Aura\s*$/i.test(lines[i])) lines[i] = "Ability: Flower Veil";
      }
    }
    lines[0] = resolved.species + (item ? " @ " + item : "");
    return lines.join("\n");
  }).join("\n\n");
}

function loadAiOutputToBuilder() {
  const text = document.getElementById("ai-output-textarea").value.trim();
  if (!text) {
    showToast("Chưa có dữ liệu Showdown để nạp!", "warn");
    return;
  }
  const slots = parseShowdownPasteToSlots(text);
  if (!slots) {
    showToast(lastShowdownImportReport.errors[0] || "Không thể đọc định dạng đội hình từ kết quả AI.", "error");
    return;
  }
  if (lastShowdownImportReport.warnings.length) {
    // Do not silently rewrite a scanned Item/Ability/Move; show review details.
    const warning = lastShowdownImportReport.warnings[0];
    if (!window.confirm(`AI Paste có ${lastShowdownImportReport.warnings.length} điểm cần kiểm tra.\n${warning}\n\nVẫn nạp vào bản nháp?`)) return;
  }
  const team = getCurrentTeam();
  team.slots = slots;
  activeSlotIndex = 0;
  saveTeamsToStorage();
  renderTeamRibbon();
  renderActiveSlotEditor();
  switchMainTab("builder");
  showToast("Đã nạp đội hình từ AI vào Team Builder!", "success");
}

function escapeHtml(str) {
  return String(str || "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}
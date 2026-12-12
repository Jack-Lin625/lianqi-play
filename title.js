// @ts-check
/* =========================================================
 * title.js — 稱號（v1.11，PLAN.md 2.47）
 *   純展示，不加任何屬性、獎勵、掉落。
 *   擁有權 = 計數器 ≥ 門檻，只能由 isTitleOwned 判斷（稱號頁、佩戴、讀檔驗證、解鎖提示都用它；不寫進存檔，
 *   存檔只有佩戴中的 id）。計數器都只增不減，所以擁有了就不會失去。
 * ========================================================= */

/** @typedef {{id: string, at: number, name: string, grade: number}} TitleTier */
/** @typedef {{id: string, name: string, unit: string, reveal?: boolean, tiers: TitleTier[]}} TitleLadder */

/**
 * 某條系列目前的計數器（五個計數器的唯一讀取處）
 * @param {string} counter 系列 id：asc、temper、pact、tower、refine
 * @param {GameState} [st] 預設目前的 state（讀檔驗證時傳剛讀進來的存檔）
 */
function getTitleCounter(counter, st = state) {
  switch (counter) {
    case 'asc':
      return (st.ascension && st.ascension.count) || 0;
    case 'temper':
      return (st.ascension && st.ascension.temper) || 0;
    case 'pact':
      return (st.beasts && st.beasts.pact) || 0;
    case 'tower':
      return (st.dungeons && st.dungeons.tower && st.dungeons.tower.highestFloor) || 0;
    case 'refine':
      return st.refine ? CONFIG.slotOrder.reduce((sum, slot) => sum + (st.refine[slot] || 0), 0) : 0;
    default:
      return 0;
  }
}

/** @param {string} id @returns {{ladder: TitleLadder, tier: TitleTier} | null} */
function findTitle(id) {
  for (const ladder of CONFIG.titles.ladders) {
    const tier = ladder.tiers.find((t) => t.id === id);
    if (tier) return { ladder, tier };
  }
  return null;
}

/**
 * 是否擁有這個稱號（稱號頁、佩戴、讀檔驗證、解鎖提示都只能用這個函式判斷）
 * @param {string} id
 * @param {GameState} [st]
 */
function isTitleOwned(id, st = state) {
  const f = findTitle(id);
  return !!f && getTitleCounter(f.ladder.id, st) >= f.tier.at;
}

/** 所有已擁有的稱號 id */
function getOwnedTitleIds(st = state) {
  const out = [];
  for (const ladder of CONFIG.titles.ladders) for (const t of ladder.tiers) if (isTitleOwned(t.id, st)) out.push(t.id);
  return out;
}

/** 佩戴中的稱號（沒戴或不合格是 null） */
function getEquippedTitle(st = state) {
  const f = st.title ? findTitle(st.title) : null;
  return f && isTitleOwned(st.title, st) ? f.tier : null;
}

/**
 * 佩戴稱號；id 是 '' 表示取下。沒有擁有的不能戴
 * @param {string} id
 */
function equipTitle(id) {
  if (id === '') {
    state.title = '';
    return true;
  }
  if (!isTitleOwned(id)) return false;
  state.title = id;
  return true;
}

/** 讀檔驗證：佩戴中的稱號不是字串、不存在、或沒有擁有 → 改回沒戴（其他不受影響） */
function normalizeTitle(st) {
  if (typeof st.title !== 'string' || (st.title !== '' && !isTitleOwned(st.title, st))) st.title = '';
  return st;
}

/** 還差多少才擁有（已擁有是 0） */
function getTitleRemain(id, st = state) {
  const f = findTitle(id);
  return f ? Math.max(0, f.tier.at - getTitleCounter(f.ladder.id, st)) : 0;
}

/** 達成條件文字，例如「淬體 45 級」 */
function getTitleCondText(id) {
  const f = findTitle(id);
  return f ? `${f.ladder.name} ${f.tier.at} ${f.ladder.unit}` : '';
}

/**
 * 稱號進度：已擁有數、這條系列的下一個稱號（沒有了是 null）與還差多少
 * @param {TitleLadder} ladder
 */
function getLadderProgress(ladder, st = state) {
  const value = getTitleCounter(ladder.id, st);
  const owned = ladder.tiers.filter((t) => value >= t.at);
  const next = ladder.tiers.find((t) => value < t.at) || null;
  return { value, owned: owned.length, total: ladder.tiers.length, next, remain: next ? next.at - value : 0 };
}

// ---------- 分段揭曉（稱號頁開放、每條系列只顯示已擁有的＋下一個） ----------

/** 某條系列讓稱號頁開放的計數器值：第一個門檻的 revealPct%（無條件進位） @param {TitleLadder} ladder */
function getTitleRevealAt(ladder) {
  return Math.ceil((ladder.tiers[0].at * CONFIG.titles.revealPct) / 100);
}

/** 算不算稱號頁的開放條件（reveal: false 的不算：鎮妖塔前期就爬得很高，太早開放） @param {TitleLadder} ladder */
function isTitleRevealLadder(ladder) {
  return ladder.reveal !== false;
}

/**
 * 稱號頁是否開放：已經擁有任何稱號（含鎮妖塔的），或任一系列（不含 reveal: false）的計數器到第一個門檻的 revealPct%
 * （計數器只增不減，開了就不會再關）
 */
function isTitlePageOpen(st = state) {
  return getOwnedTitleIds(st).length > 0 || CONFIG.titles.ladders.some((ladder) => isTitleRevealLadder(ladder) && getTitleCounter(ladder.id, st) >= getTitleRevealAt(ladder));
}

/** 稱號頁鎖住時的說明 */
function getTitleLockText() {
  if (isTitlePageOpen()) return null;
  return `稱號：${CONFIG.titles.ladders.filter(isTitleRevealLadder).map((l) => `${l.name} ${getTitleRevealAt(l)} ${l.unit}`).join('、')}（任一）後開放`;
}

/**
 * 稱號頁上這條系列要顯示的稱號：已擁有的＋下一個（全部擁有時沒有下一個）
 * @param {TitleLadder} ladder
 */
function getVisibleTitleTiers(ladder, st = state) {
  const value = getTitleCounter(ladder.id, st);
  const owned = ladder.tiers.filter((t) => value >= t.at);
  const next = ladder.tiers.find((t) => value < t.at);
  return next ? [...owned, next] : owned;
}

// ---------- 解鎖提示（不存檔：只和這次開啟後已知的集合比較） ----------

/** 這次開啟後已經知道的稱號（讀檔時是先記下基準，舊存檔一次載入不會跳很多提示）與它對應的 state（匯入、還原、重置換了 state 就重建基準） */
let knownTitles = /** @type {Set<string> | null} */ (null);
let knownTitlesFor = /** @type {GameState | null} */ (null);

/** 每秒檢查：有新擁有的稱號就回傳（一次跨過多個一起回傳，呼叫端合併成一則）；第一次呼叫（或換了 state）只建立基準 */
function checkTitleUnlocks() {
  const owned = getOwnedTitleIds();
  if (!knownTitles || knownTitlesFor !== state) {
    knownTitles = new Set(owned);
    knownTitlesFor = state;
    return [];
  }
  const fresh = owned.filter((id) => !knownTitles.has(id));
  for (const id of fresh) knownTitles.add(id);
  return fresh.map((id) => /** @type {{ladder: TitleLadder, tier: TitleTier}} */ (findTitle(id)).tier);
}

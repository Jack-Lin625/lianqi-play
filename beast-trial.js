// @ts-check
/* =========================================================
 * beast-trial.js — 試煉比較（v1.5，PLAN.md 2.35）
 *
 * 靈獸頁的「試煉比較」：每一組上陣組合各自以滿戰意挑戰最終 Boss，估計勝率 50% 的天劫層數（連續值），由高到低排列。
 *   1. 目前的組合每層 scanGames 場，從 0 層往上找勝率 ≥ 50% 的最高層 T0
 *   2. 每一組從 T0 起每層 games 場，往上（或往下）找到勝率跨過 50% 的兩層，線性內插出 50% 的層數
 *   亂數：每一層用固定的種子（CONFIG.beastTrial.seed ＋ 層數），每一組在同一層用同一串亂數 → 同一個角色、同一個狀態結果相同
 *   只暫時改 state.beasts.deployed、state.ascension.tier 與 Math.random，算完原地還原；不存檔、不影響主線的戰鬥
 * 數值在 CONFIG.beastTrial；畫面在 ui-beast.js（renderBeastTrial）。
 * ========================================================= */

/** 試煉比較開放了沒：第一次擊敗最終 Boss 以後（ascension.bestFinalTier ≥ 0；v1.5 使用者決定，PLAN.md 2.35 第 18 段）
 *  之前天劫 0 層每一組都打不贏、比不出高低，所以不開放 */
function isBeastTrialOpen() {
  return state.ascension.bestFinalTier >= 0;
}

/** 所有可以上陣的組合（上陣欄位 2 個時是每一對；只有 1 個欄位或只有 1 隻靈獸時是每一隻） */
function getTrialCombos() {
  const keys = CONFIG.beasts.order.filter((k) => state.beasts.owned[k]);
  /** @type {string[][]} */
  const out = [];
  if (getBeastSlots() >= 2 && keys.length >= 2) keys.forEach((a, i) => keys.slice(i + 1).forEach((b) => out.push([a, b])));
  else keys.forEach((k) => out.push([k]));
  return out;
}

/** 組合的代號（順序不影響） */
function trialComboKey(combo) {
  return [...combo].sort().join('+');
}

/** 固定種子的亂數（mulberry32） */
function makeTrialRandom(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/**
 * 這一組在這一層的勝率（滿戰意挑戰最終 Boss；呼叫前 state 要已經設定好上陣組合）
 * @param {number} tier 天劫層數
 * @param {number} games 場數
 */
function trialWinRate(tier, games) {
  const cfg = CONFIG.beastTrial;
  state.ascension.tier = tier;
  Math.random = makeTrialRandom(cfg.seed + tier * 7919);
  const fury = 1 + CONFIG.boss.fury.perStack * CONFIG.boss.fury.maxStacks;
  const step = CONFIG.beastTrial.step;
  let wins = 0;
  for (let i = 0; i < games; i++) {
    const hero = createHero();
    hero.atk *= fury;
    hero.maxHp = roundStatAmt(hero.maxHp * fury);
    hero.hp = hero.maxHp;
    const bt = createBattle(hero, createMonster(getMaxStage(), true), { timeLimit: CONFIG.boss.timeLimitSec });
    let guard = 0;
    while (!bt.result && guard++ < 100000) stepBattle(bt, step);
    if (bt.result === 'win') wins++;
  }
  return wins / games;
}

/**
 * 從 start 層找勝率跨過 50% 的兩層，內插出 50% 的層數
 * @param {(t: number) => number} rate 每層勝率（有快取）
 * @param {number} start 起點
 * @returns {number} 0 層也贏不到一半時回傳 −1
 */
function findTrialT50(rate, start) {
  const max = CONFIG.beastTrial.maxTier;
  let t = Math.max(0, Math.min(max, start));
  if (rate(t) >= 0.5) {
    while (t < max && rate(t + 1) >= 0.5) t++;
    if (t >= max) return max;
  } else {
    while (t > 0 && rate(t - 1) < 0.5) t--;
    if (t === 0) return -1;
    t--;
  }
  const hi = rate(t);
  const lo = rate(t + 1);
  return t + (hi - 0.5) / (hi - lo);
}

/**
 * 試煉比較
 * @returns {{current: {combo: string[], t50: number}, results: {combo: string[], key: string, t50: number, diff: number, isCurrent: boolean}[], best: boolean, ms: number}}
 */
function runBeastTrial() {
  const cfg = CONFIG.beastTrial;
  const t0 = Date.now();
  const saveDeployed = state.beasts.deployed;
  const saveTier = state.ascension.tier;
  const saveRandom = Math.random;
  const saveSilent = battleSilent;
  battleSilent = true;
  try {
    const current = [...saveDeployed];
    // 1. 目前的組合：每層 scanGames 場，勝率 ≥ 50% 的最高層
    state.beasts.deployed = current;
    let start = 0;
    while (start < cfg.maxTier && trialWinRate(start + 1, cfg.scanGames) >= 0.5) start++;
    // 2. 每一組（加上目前的組合）每層 games 場
    const combos = getTrialCombos();
    const curKey = trialComboKey(current);
    if (!combos.some((c) => trialComboKey(c) === curKey)) combos.push(current);
    const results = combos.map((combo) => {
      state.beasts.deployed = [...combo];
      /** @type {Record<number, number>} */
      const cache = {};
      const rate = (t) => (cache[t] !== undefined ? cache[t] : (cache[t] = trialWinRate(t, cfg.games)));
      const t50 = findTrialT50(rate, start);
      return { combo: [...combo], key: trialComboKey(combo), t50: +t50.toFixed(2), diff: 0, isCurrent: trialComboKey(combo) === curKey };
    });
    const cur = results.find((r) => r.isCurrent);
    for (const r of results) r.diff = +(r.t50 - cur.t50).toFixed(2);
    results.sort((a, b) => b.t50 - a.t50 || (a.isCurrent ? -1 : b.isCurrent ? 1 : a.key < b.key ? -1 : 1));
    return { current: { combo: current, t50: cur.t50 }, results, best: results[0].isCurrent, ms: Date.now() - t0 };
  } finally {
    state.beasts.deployed = saveDeployed;
    state.ascension.tier = saveTier;
    Math.random = saveRandom;
    battleSilent = saveSilent;
  }
}

/**
 * 換上指定的組合
 * @param {string[]} combo
 * @returns {{ok: boolean, error?: string}}
 */
function deployBeastCombo(combo) {
  if (combo.some((k) => !state.beasts.owned[k])) return { ok: false, error: '尚未擁有這隻靈獸' };
  if (combo.length > getBeastSlots()) return { ok: false, error: '上陣欄位不足' };
  state.beasts.deployed = [...combo];
  onEquipmentChanged();
  return { ok: true };
}

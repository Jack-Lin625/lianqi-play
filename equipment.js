// @ts-check
/* =========================================================
 * equipment.js — 裝備生成、屬性 / 戰力計算、比較
 * ========================================================= */

// ---------- 小工具 ----------

function randRange(min, max) {
  return min + Math.random() * (max - min);
}

function randInt(min, max) {
  return Math.floor(randRange(min, max + 1));
}

function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}

/** 從陣列隨機取出 n 個不重複元素 */
function pickUnique(arr, n) {
  const pool = arr.slice();
  const out = [];
  while (out.length < n && pool.length > 0) {
    out.push(pool.splice(Math.floor(Math.random() * pool.length), 1)[0]);
  }
  return out;
}

function makeId() {
  if (window.crypto && typeof crypto.randomUUID === 'function') {
    try {
      return crypto.randomUUID();
    } catch (e) {
      /* file:// 等非安全環境可能不支援，改用下面的方式 */
    }
  }
  return Date.now().toString(36) + '-' + Math.random().toString(36).slice(2, 10);
}

/** 依屬性種類取整：固定值取整數（最低 1），百分比 / 攻速保留 4 位小數 */
function roundStat(key, value) {
  const def = CONFIG.statDefs[key];
  if (def && !def.pct && def.decimals === 0) return roundStatAmt(value, true); // 攻擊／氣血／護體：1.5.0 的格點（scale.js）
  return Math.round(value * 10000) / 10000;
}

// ---------- 裝備生成 ----------

/** 目前開箱會得到的裝備等級 = ceil(歷史最高關卡 / 2)，最低 1（飛升後重爬也維持） */
function getEquipLevel() {
  const lv = Math.ceil(getBestStage() / CONFIG.equipment.levelDivisor);
  return Math.max(CONFIG.equipment.minLevel, lv);
}

/**
 * 產生主屬性
 * 主屬性 = 部位基礎值 × (1 + 等級 × levelScale) × levelGrowth^等級 × 品質倍率 × 隨機浮動
 */
function rollMainStats(slot, rarityIndex, level) {
  const base = CONFIG.slots[slot].main;
  const rarity = CONFIG.rarities[rarityIndex];
  const eq = CONFIG.equipment;
  const levelMult = (1 + level * eq.levelScale) * Math.pow(eq.levelGrowth, level);
  const stats = {};
  // 同一件裝備的主屬性共用同一個浮動值，避免「攻高血低」這種奇怪組合
  const roll = randRange(eq.randomMin, eq.randomMax);
  for (const key of Object.keys(base)) {
    stats[key] = roundStat(key, base[key] * levelMult * rarity.statMult * roll);
  }
  return stats;
}

/** 產生副屬性（同一件裝備不重複） */
function rollSubStats(rarityIndex) {
  const count = CONFIG.rarities[rarityIndex].subCount;
  const types = pickUnique(Object.keys(CONFIG.subStats), count);
  return types.map((type) => rollOneSubStat(type, rarityIndex));
}

/** 產生一條指定種類的副屬性（數值依品階加成；詞條洗練也用這個） */
function rollOneSubStat(type, rarityIndex) {
  const bonus = 1 + rarityIndex * CONFIG.equipment.subRarityBonus;
  const range = CONFIG.subStats[type];
  return { type, value: roundStat(type, randRange(range.min, range.max) * bonus) };
}

function rollItemName(slot, rarityIndex) {
  const prefix = pickRandom(CONFIG.names.prefixes);
  const noun = pickRandom(CONFIG.names.nouns[slot]);
  return `${CONFIG.rarities[rarityIndex].name}・${prefix}之${noun}`;
}

/**
 * 產生一件裝備
 * @param {Slot} slot
 * @param {number} rarityIndex 品質序號 0～5
 * @param {number} level 法寶等級
 * @returns {Item}
 */
function generateItem(slot, rarityIndex, level, realm = 0) {
  /** @type {Item} */
  const item = {
    id: makeId(),
    slot,
    rarity: /** @type {RarityKey} */ (CONFIG.rarities[rarityIndex].key),
    level,
    name: rollItemName(slot, rarityIndex),
    mainStats: rollMainStats(slot, rarityIndex, level),
    subStats: rollSubStats(rarityIndex),
    power: 0,
  };
  // 依境界、部位、品階挑外觀（名稱、套裝、仙品特效；資料在 data/equipment.json）
  applyGearTemplate(item, pickGearTemplate(slot, rarityIndex, level, Math.random(), realm));
  item.power = calcItemPower(item);
  return item;
}

/**
 * 隨機部位的裝備
 * @param {number} rarityIndex
 * @param {number} level
 * @returns {Item}
 */
function generateRandomItem(rarityIndex, level, realm = 0) {
  return generateItem(pickRandom(CONFIG.slotOrder), rarityIndex, level, realm);
}

/** @param {Item} item */
function getRarityIndex(item) {
  return CONFIG.rarities.findIndex((r) => r.key === item.rarity);
}

/** @param {Item} item */
function getRarity(item) {
  return CONFIG.rarities[getRarityIndex(item)];
}

// ---------- 屬性與戰力 ----------

/**
 * 把一件裝備的所有屬性（主 + 副）加總成 { key: value }
 * @param {Item|null} item
 * @param {number} enhanceLevel 該部位的強化等級（主屬性 +statPerLevel × 等級）
 * @param {number} refineStar 該部位的神品煉化星數（只對神品有效：主屬性再 ×(1 + 星數 × statPerStar)，v1.1 V2）
 * @returns {StatMap}
 */
function getItemStatTotals(item, enhanceLevel = 0, refineStar = 0) {
  /** @type {StatMap} */
  const totals = {};
  if (!item) return totals;
  const mult = (1 + CONFIG.gear.enhance.statPerLevel * enhanceLevel) * getRefineMult(item, refineStar);
  for (const [k, v] of Object.entries(item.mainStats)) totals[k] = (totals[k] || 0) + v * mult;
  for (const s of item.subStats) totals[s.type] = (totals[s.type] || 0) + s.value;
  return totals;
}

/**
 * 計算角色最終屬性。
 * 最終屬性 = 基礎 + 所有裝備加成；攻擊% / 血量% 在固定值加總後再乘上；
 * 接著乘上道途的百分比加成、加上道途的其他加成；最後套用上限。
 * @param {Record<Slot, Item|null>} equipped 部位 → 裝備（可為 null）
 * @param {StatMap|StatMap[]} bonuses 額外加成（預設為目前的道途 + 上陣靈獸 + 套裝；計算單件裝備戰力時傳 {}）
 *                                  每一組百分比加成各自獨立相乘
 * @param {Partial<Record<Slot, number>>} enhance 部位強化等級
 * @param {Partial<Record<Slot, number>>} [refine] 部位的神品煉化星數（v1.1 V2；單件法寶戰力傳 {}）
 * @returns {Stats}
 */
function calcStats(equipped, bonuses = getStatBonuses(equipped), enhance = state.enhance, refine = state.refine) {
  /** @type {Stats} */
  const s = { ...CONFIG.baseStats, atkPct: 0, hpPct: 0, defPct: 0, goldPct: 0, cdr: 0 };
  for (const slot of CONFIG.slotOrder) {
    const totals = getItemStatTotals(equipped[slot], (enhance && enhance[slot]) || 0, (refine && refine[slot]) || 0);
    for (const [k, v] of Object.entries(totals)) s[k] = (s[k] || 0) + v;
  }
  s.atk = s.atk * (1 + s.atkPct);
  s.hp = s.hp * (1 + s.hpPct);
  // 道途 / 靈獸加成：百分比類獨立相乘（寫 +20% 就是最終數值 ×1.2），其他（例如暴擊率、靈石掉落）直接相加
  const multKeys = { atkPct: 'atk', hpPct: 'hp', defPct: 'def' };
  for (const bonus of Array.isArray(bonuses) ? bonuses : [bonuses]) {
    for (const [k, v] of Object.entries(bonus)) {
      if (multKeys[k]) s[multKeys[k]] *= 1 + v;
      else s[k] = (s[k] || 0) + v;
    }
  }
  for (const [k, cap] of Object.entries(CONFIG.statCaps)) s[k] = Math.min(s[k], cap);
  return s;
}

/**
 * 目前生效的額外加成：道途、上陣靈獸、套裝、強化里程碑、飛升天賦（劍心、玄體）、圖鑑套組、靈石淬體（v1.9）、魂契里程碑（v1.10，魂契 17 級 +3%）
 * @param {Record<Slot, Item|null>} [equipped]
 * @param {number} [minSetRealm] 只計算這個境界以後的套裝（換裝比較用）
 */
function getStatBonuses(equipped = state.equipped, minSetRealm = 0) {
  return [getDaoBonus(), getBeastBonus(), getSetBonus(equipped, minSetRealm), getEnhanceMilestoneBonus(), getAscStatBonus(), getCodexSetBonus(), getTemperBonus(), getPactMilestoneBonus()];
}

/**
 * 戰力要額外折算的戰鬥能力：道途技能、靈獸自動攻擊、仙品特效、
 * 一般攻擊減傷（羈絆、強化里程碑）、護命機率、護體換算減傷用的參考攻擊（目前最高關卡的主線 Boss，天劫前）
 */
function getPowerExtras(equipped = state.equipped) {
  return {
    skill: getDaoSkill(),
    pets: getDeployedBeastAttacks(),
    effects: getEquippedEffects(equipped),
    fx: getHeroFx(),
    survive: getAscSurviveChance(),
    refAtk: getMonsterStats(getMaxStage(), true).atk,
  };
}

/** 套用技能冷卻縮減後的技能／靈獸攻擊（cdr 來自詞條與套裝） */
function withCdr(skill, cdr) {
  if (!skill) return skill;
  return { ...skill, cooldown: skill.cooldown * (1 - (cdr || 0)) };
}

/**
 * 平均減傷（0～1，v1.4）：1 − Π（1 − 各項）
 * 道途護盾（減傷 × 持續 ÷ 冷卻）、靈獸 4 星減傷（× 持續 ÷ 冷卻）、一般攻擊減傷、仙品護身（機率 × 減傷）、
 * 護體（battle.js 的 applyDefense：護體×k ÷（護體×k ＋ 參考攻擊））
 */
function calcAvgReduction(s, extras) {
  let keep = 1;
  const sk = withCdr(extras.skill, s.cdr);
  if (sk && sk.type === 'shield') keep *= 1 - sk.reduction * Math.min(1, sk.duration / sk.cooldown);
  for (const pet of extras.pets || []) {
    const e = pet.star4;
    if (e && e.buffDmgTaken) keep *= 1 - e.buffDmgTaken * Math.min(1, e.buffSec / withCdr(pet, s.cdr).cooldown);
  }
  const fx = extras.fx || {};
  if (fx.attackTakenReduce) keep *= 1 - fx.attackTakenReduce;
  for (const e of extras.effects || []) if (e.type === 'guard') keep *= 1 - e.chance * e.reduction;
  const ref = extras.refAtk || 0;
  if (ref > 0) {
    const dk = s.def * CONFIG.battle.defRatioK;
    keep *= 1 - dk / (dk + ref);
  }
  return 1 - keep;
}

/** 有效氣血（v1.4）：氣血 ×（1 ＋ 回血）÷（1 − 平均減傷）÷（1 − 閃避）×（1 ＋ 護命機率 × ehpSurvive） */
function calcEffectiveHp(s, extras) {
  const p = CONFIG.power;
  let heal = 0;
  for (const e of extras.effects || []) if (e.type === 'heal') heal += e.chance * e.pct * s.spd * p.ehpHealSec;
  for (const pet of extras.pets || []) if (pet.star4 && pet.star4.healPct) heal += (pet.star4.healPct * p.ehpHealSec) / withCdr(pet, s.cdr).cooldown;
  const red = Math.min(0.95, calcAvgReduction(s, extras));
  return ((s.hp * (1 + heal)) / (1 - red) / (1 - Math.min(0.95, s.dodge || 0))) * (1 + (extras.survive || 0) * p.ehpSurvive);
}

/** 進攻（v1.4）：普攻、會心、攻速、吸血、傷害技能、靈獸攻擊、仙品雷擊／迴響／斬殺 */
function calcOffense(s, extras) {
  const p = CONFIG.power;
  const base = CONFIG.baseStats;
  const sk = withCdr(extras.skill, s.cdr);
  let fxDmg = 0;
  for (const e of extras.effects || []) {
    if (e.type === 'thunder') fxDmg += s.atk * s.spd * e.chance * e.mult * p.skillDamage;
    else if (e.type === 'echo') fxDmg += s.atk * s.spd * e.chance * p.atk;
    else if (e.type === 'execute') fxDmg += s.atk * p.atk * e.bonus * e.threshold;
  }
  return (
    s.atk * p.atk +
    s.atk * s.spd * (s.critRate * (s.critDmg - 1)) * p.crit +
    s.atk * (s.spd - base.spd) * p.spdBonus +
    s.atk * s.spd * s.lifesteal * p.lifesteal +
    (sk && sk.type === 'damage' ? s.atk * (sk.mult / sk.cooldown) * p.skillDamage : 0) +
    (extras.pets || []).reduce((sum, pet) => sum + s.atk * (pet.mult / withCdr(pet, s.cdr).cooldown) * p.skillDamage, 0) +
    fxDmg
  );
}

/** 目前道途的戰力權重 α（v1.5；還沒選道途用 none） */
function getPowerAlpha(path = state && state.dao ? state.dao.path : null) {
  const a = CONFIG.power.alpha;
  return path && a[path] !== undefined ? a[path] : a.none;
}

/** 目前道途的戰力顯示倍率（v1.5；只影響畫面上的數字） */
function getPowerDisplayScale(path = state && state.dao ? state.dao.path : null) {
  const d = CONFIG.power.displayScale;
  return path && d[path] !== undefined ? d[path] : d.none;
}

/**
 * 戰力公式（v1.5，用於顯示、換裝、自動開爐）：2 × 進攻^α ×（hp係數 × 有效氣血）^(1 − α)，α 依道途（v1.4 是 α = 0.5）
 * 畫面顯示時再乘 getPowerDisplayScale()（ui.js 的 fmtPower）
 * @param {Object} s      最終屬性
 * @param {Object} extras getPowerExtras()（可省略；省略時不算技能、靈獸、特效、護體減傷）
 * @param {number} [alpha] 進攻的權重（預設目前道途）
 */
function calcPower(s, extras = {}, alpha = getPowerAlpha()) {
  const off = Math.max(0, calcOffense(s, extras));
  const ehp = Math.max(0, CONFIG.power.hp * calcEffectiveHp(s, extras));
  return roundStatAmt(2 * Math.pow(off, alpha) * Math.pow(ehp, 1 - alpha));
}

/** 這件裝備單獨的戰力 = (裸裝 + 此裝備) 的戰力 - 裸裝戰力（不含道途，讓法寶之間比較基準一致；護體照目前最高關卡換算減傷） */
function calcItemPower(item) {
  /** @type {Record<Slot, Item|null>} */
  const empty = /** @type {any} */ ({});
  CONFIG.slotOrder.forEach((slot) => (empty[slot] = null));
  const withItem = { ...empty, [item.slot]: item };
  const ex = { refAtk: getMonsterStats(getMaxStage(), true).atk };
  return calcPower(calcStats(withItem, {}, {}, {}), ex) - calcPower(calcStats(empty, {}, {}, {}), ex);
}

/** 重新計算身上與佇列中法寶的單件戰力（v1.5：戰力權重依道途，改修道途後要重算） */
function refreshItemPowers() {
  for (const it of [...Object.values(state.equipped), ...(state.pendingItems || [])]) if (it) it.power = calcItemPower(it);
}

/** 目前角色的最終屬性 */
function getCurrentStats() {
  return calcStats(state.equipped);
}

/** 目前角色的總戰力 */
function getCurrentPower() {
  return calcPower(getCurrentStats(), getPowerExtras());
}

/** 若穿上這件裝備（取代同部位），角色總戰力會變成多少 */
function calcPowerWithItem(item) {
  const equipped = { ...state.equipped, [item.slot]: item };
  return calcPower(calcStats(equipped), getPowerExtras(equipped));
}

/** 穿上這件裝備後的戰力變化（正數 = 變強） */
function calcPowerDelta(item) {
  return calcPowerWithItem(item) - getCurrentPower();
}

/**
 * 判斷「值不值得換上」用的戰力差（自動開爐、是否放入比較佇列、模擬玩家都用這個）
 * CONFIG.equipment.ignoreOutdatedSets 開啟時，兩邊都不計入「比新法寶舊的境界」的套裝效果，
 * 避免舊套裝讓某個部位一直留著低品階法寶；換上同境界的新法寶後，新套裝效果會逐步湊齊。
 * @param {Item} item
 */
function getUpgradeDelta(item) {
  if (!CONFIG.equipment.ignoreOutdatedSets) return calcPowerDelta(item);
  const minRealm = getGearRealm(item.level);
  const after = { ...state.equipped, [item.slot]: item };
  const power = (eq) => calcPower(calcStats(eq, getStatBonuses(eq, minRealm)), getPowerExtras(eq));
  return power(after) - power(state.equipped);
}

/** 這件法寶值得換上嗎 */
function isBetterItem(item) {
  return getUpgradeDelta(item) > 0;
}

/** 分解可得的金幣 = base × 裝備等級 × 品質分解倍率 */
function getSalvageGold(item) {
  return Math.round(CONFIG.salvage.base * item.level * getRarity(item).salvageMult);
}

/** 神品煉化的主屬性倍率：神品 × (1 + 星數 × statPerStar)；其他品階 1（v1.1 V2） */
function getRefineMult(item, star = 0) {
  if (!item || !star || getRarityIndex(item) !== CONFIG.divineRarity) return 1;
  return 1 + CONFIG.gear.refine.statPerStar * star;
}

/** 分解得到的神髓：神品煉化開放後，每件神品 marrowPerDivine（開放前不給；v1.1 V2） */
function getSalvageMarrow(item) {
  return getRarityIndex(item) === CONFIG.divineRarity && isFeatureOpen('divineRefine') ? CONFIG.gear.refine.marrowPerDivine : 0;
}

/** 分解得到的玄鐵（只有神品有；CONFIG.rarities[].salvageIron） */
function getSalvageIron(item) {
  return Math.round(getRarity(item).salvageIron || 0);
}

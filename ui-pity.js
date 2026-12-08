// @ts-check
/* =========================================================
 * ui-pity.js — 開爐保底進度（修煉頁開爐按鈕下方、煉器爐分頁機率表下方）
 * ========================================================= */

function renderPity() {
  const list = getPityStatus();
  const cell = (p, compact) => {
    const r = CONFIG.rarities[p.rarity];
    const name = p.rarity === CONFIG.rarities.length - 1 ? r.name : `${r.name}以上`;
    if (!p.active && p.rarity === CONFIG.divineRarity && !isFeatureOpen('chestBeyond')) return ''; // 神品：開放前不顯示
    if (!p.active) return `<span class="pity-item off">${name}：目前爐階不會出現</span>`;
    const left = p.count - p.progress;
    return `<span class="pity-item" style="--c:${r.color}">
      <span class="pity-name">${name}</span>
      ${compact ? '' : `<span class="pity-bar"><span style="width:${(p.progress / p.count) * 100}%"></span></span>`}
      <span class="pity-num">${p.progress}/${p.count}</span>${compact ? '' : `<small>再 ${left} 件必出</small>`}
    </span>`;
  };
  setHTML($('#pity-bar'), `<span class="pity-title">保底</span>${list.filter((p) => p.active).map((p) => cell(p, true)).join('')}`);
  setHTML(
    $('#pity-detail'),
    `<div class="sub-title">${icon('star')}保底進度<small class="daily-reset">以件數計算，跨天保留</small></div>
     ${list.map((p) => cell(p, false)).join('')}
     <div class="queue-hint">連續開出指定件數都沒有該品階以上時，下一件必定是該品階。開出就歸零。</div>
     ${renderSoulPity()}`
  );
}

/** 器魂：持有量、每件機率、保底進度（v21，PLAN.md 2.42） */
function renderSoulPity() {
  if (!isSoulUseful()) return '';
  const pity = getSoulPityCount();
  const next = CONFIG.chest.soul.rateByBand.length - 1 > getSoulBand() ? `；升到${toCN((getSoulBand() + 1) * 5)}階時提高` : '';
  return `<div class="sub-title soul-title">${icon('lantern')}器魂<small class="daily-reset">持有 ${fmtNum(state.materials.soul)}</small></div>
    <span class="pity-item" style="--c:var(--gold)">
      <span class="pity-name">器魂</span>
      <span class="pity-bar"><span style="width:${(state.soulPity / pity) * 100}%"></span></span>
      <span class="pity-num">${state.soulPity}/${pity}</span><small>再 ${pity - state.soulPity} 件必掉</small>
    </span>
    <div class="queue-hint">開爐時每件有 ${getSoulRate()}% 機率掉落${next}。煉器爐升階（強化條填滿後）要用器魂。</div>`;
}

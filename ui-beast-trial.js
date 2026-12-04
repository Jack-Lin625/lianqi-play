// @ts-check
/* =========================================================
 * ui-beast-trial.js — 試煉比較的畫面（v1.5，PLAN.md 2.35）
 *   靈獸頁「上陣靈獸」卡片下方：試煉比較按鈕、前 3 組（預估層數、和目前組合的層數差、上陣按鈕）
 *   按下後按鈕停用並顯示「計算中…」，下一個畫面更新後才開始算（計算會卡住主執行緒約 1 秒）；不會自動切換組合
 * ========================================================= */

/**
 * 上一次試煉比較的結果（不存檔）
 * @type {{result: ReturnType<typeof runBeastTrial>, sig: string} | null}
 */
let beastTrialLast = null;
let beastTrialBusy = false;

/**
 * 主動提示（紅點，v1.5）：上次按試煉比較時的靈獸狀態（不存檔）。
 * 和現在不同（得到新靈獸、品階提升、升星、覺醒、多一個上陣欄位）→ 靈獸分頁與試煉比較按鈕亮紅點。
 * 讀檔時試煉比較已經開放 → 以讀檔當下為準（不亮）；讀檔時還沒開放 → null，開放後第一次會亮。
 * @type {string | null}
 */
let beastTrialSeenSig = null;

/** 會讓試煉結果改變的靈獸狀態（紅點用） */
function beastTrialHintSig() {
  return JSON.stringify([
    CONFIG.beasts.order.map((k) => {
      const o = state.beasts.owned[k];
      return o ? [o.rarity, o.star, !!o.awakened] : 0;
    }),
    getBeastSlots(),
  ]);
}

/** 讀檔或換存檔後：試煉比較已經開放就以現在為準 */
function initBeastTrialHint() {
  beastTrialSeenSig = isBeastTrialOpen() ? beastTrialHintSig() : null;
}

/** 要不要亮試煉比較的紅點（功能還沒開放、沒有靈獸時不亮） */
function beastTrialHintOn() {
  if (!isBeastTrialOpen() || !Object.keys(state.beasts.owned).length) return false;
  return beastTrialSeenSig !== beastTrialHintSig();
}

/** 會影響試煉結果的狀態（上陣組合以外）；和上次不同時提示重新試煉 */
function beastTrialSig() {
  return JSON.stringify([
    state.beasts.owned,
    state.beasts.pact,
    CONFIG.slotOrder.map((s) => (state.equipped[s] ? state.equipped[s].id : null)),
    state.enhance,
    state.refine,
    state.dao,
    state.ascension.talents,
    getBeastSlots(),
  ]);
}

/** 組合的名稱（靈狐＋玄龜） */
function trialComboName(combo) {
  return combo.length ? combo.map((k) => CONFIG.beasts.species[k].name).join('＋') : '不帶靈獸';
}

/** 層數差的文字：|差| < approx 顯示「≈」 */
function trialDiffText(diff) {
  if (Math.abs(diff) < CONFIG.beastTrial.approx) return '≈';
  return `${diff > 0 ? '+' : '−'}${Math.abs(diff).toFixed(1)} 層`;
}

/** 預估層數的文字 */
function trialTierText(t50) {
  return t50 < 0 ? '不到 0 層' : `${t50.toFixed(1)} 層`;
}

/** 試煉比較區塊（放在上陣靈獸卡片裡） */
function beastTrialHTML() {
  if (!isBeastTrialOpen()) return `<div class="trial-box locked">${ri('lock')}試煉比較：擊敗最終 Boss 後開放</div>`;
  if (!Object.keys(state.beasts.owned).length) return '';
  let html = `<div class="trial-box">
    <div class="trial-head">
      <button class="btn-secondary ${!beastTrialBusy && beastTrialHintOn() ? 'notice' : ''}" id="btn-beast-trial" ${beastTrialBusy ? 'disabled' : ''}>${beastTrialBusy ? '計算中…' : '試煉比較'}</button>
      <small>每一組上陣組合以滿戰意挑戰最終 Boss，估計勝率一半的天劫層數</small>
    </div>`;
  const last = beastTrialLast;
  if (last && !beastTrialBusy) {
    const r = last.result;
    const curKey = trialComboKey(state.beasts.deployed);
    const cur = r.results.find((x) => x.key === curKey);
    const base = cur ? cur.t50 : r.current.t50;
    const top = r.results.slice(0, CONFIG.beastTrial.top);
    const bestNow = top.length && top[0].key === curKey;
    if (bestNow) html += `<div class="trial-best">${ri('star')}目前已是最佳組合</div>`;
    html += `<div class="trial-list">`;
    top.forEach((x, i) => {
      const isCur = x.key === curKey;
      html += `<div class="trial-row ${isCur ? 'current' : ''}">
        <span class="trial-rank">${i + 1}</span>
        <span class="trial-name">${trialComboName(x.combo)}</span>
        <span class="trial-tier">${trialTierText(x.t50)}</span>
        <span class="trial-diff">${isCur ? '目前' : trialDiffText(x.t50 - base)}</span>
        ${isCur ? '<span class="trial-on">上陣中</span>' : `<button class="btn-secondary" data-trial-deploy="${x.key}">上陣</button>`}
      </div>`;
    });
    html += `</div>`;
    if (!bestNow && !top.some((x) => x.key === curKey)) {
      html += `<div class="trial-note">目前的組合（${trialComboName(state.beasts.deployed)}）：${cur ? trialTierText(cur.t50) : '沒有試煉結果'}</div>`;
    }
    if (last.sig !== beastTrialSig()) html += `<div class="trial-note warn">法寶或靈獸已經改變，結果可能不準，請重新試煉</div>`;
    html += `<div class="trial-note">差距不到 ${CONFIG.beastTrial.approx} 層時顯示「≈」（低於估計精度）</div>`;
  }
  html += `</div>`;
  return html;
}

/** 綁定試煉比較的按鈕 */
function bindBeastTrialButtons(panel) {
  const btn = $('#btn-beast-trial');
  if (btn) btn.addEventListener('click', onBeastTrial);
  $$('[data-trial-deploy]', panel).forEach((el) =>
    el.addEventListener('click', () => {
      const x = beastTrialLast && beastTrialLast.result.results.find((r) => r.key === el.dataset.trialDeploy);
      if (!x) return;
      const before = getActiveBond();
      const res = deployBeastCombo(x.combo);
      if (!res.ok) return toast(res.error);
      playSound('equip');
      const now = getActiveBond();
      if (now && (!before || before.id !== now.id)) toast(`${ri('star')} 羈絆・${now.name}：${now.desc}`);
      saveGame();
      renderAll();
      renderBeasts(true);
    })
  );
}

/** 按下試煉比較：先讓按鈕顯示「計算中…」，畫面更新後才開始算 */
function onBeastTrial() {
  if (beastTrialBusy) return;
  beastTrialBusy = true;
  beastTrialSeenSig = beastTrialHintSig(); // 按過就消失
  renderBeasts(true);
  requestAnimationFrame(() =>
    setTimeout(() => {
      try {
        beastTrialLast = { result: runBeastTrial(), sig: beastTrialSig() };
      } finally {
        beastTrialBusy = false;
        renderBeasts(true);
        renderTabNotices();
      }
    }, 0)
  );
}

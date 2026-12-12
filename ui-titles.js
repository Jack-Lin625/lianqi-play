// @ts-check
/* =========================================================
 * ui-titles.js — 稱號（修士 → 稱號頁、主畫面名字旁的佩戴稱號、解鎖提示；v1.11，PLAN.md 2.47）
 *   純展示。稱號依系列（grade 1～4）分顏色與外框，越高階越醒目；戰鬥結算不顯示。
 * ========================================================= */

/** 稱號標籤 HTML（grade 決定顏色與外框） @param {TitleTier} t */
function titleTagHTML(t) {
  return `<span class="title-tag title-g${t.grade}">${t.name}</span>`;
}

/** 主畫面：修士名字旁顯示佩戴中的稱號（沒戴只顯示「修士」） */
function renderHeroName() {
  const el = $('#hero-name');
  if (!el) return;
  const t = getEquippedTitle();
  const html = (t ? titleTagHTML(t) : '') + '<span class="hero-name-text">修士</span>';
  if (el.dataset.html !== html) {
    el.dataset.html = html;
    setHTML(el, html);
  }
}

/** 稱號頁（修士 → 稱號） @param {boolean} force 不在稱號頁時也強制重繪 */
function renderTitles(force = false) {
  const page = document.querySelector('.tab-page[data-page="title"]');
  if (!page || (!force && !page.classList.contains('active'))) return;
  const panel = $('#title-panel');
  const cur = getEquippedTitle();
  const ownedAll = getOwnedTitleIds();
  const head = `<div class="card title-head">
    <div class="sub-title">${icon('taiji')}稱號<small class="daily-reset">已獲得 ${ownedAll.length} 個</small></div>
    <div class="title-now">目前佩戴：${cur ? titleTagHTML(cur) : '<span class="title-none">未佩戴</span>'}${cur ? '<button class="shop-buy title-btn title-off" data-act="off">取下</button>' : ''}</div>
    <p class="title-note">稱號只改變名字旁的顯示，不影響任何數值。達成條件後自動獲得，之後不會失去。每條系列只顯示已獲得的和下一個。</p>
  </div>`;
  const ladders = CONFIG.titles.ladders
    .map((ladder) => {
      const p = getLadderProgress(ladder);
      const rows = getVisibleTitleTiers(ladder) // 分段揭曉：已擁有的＋下一個
        .map((t) => {
          const owned = isTitleOwned(t.id);
          const on = state.title === t.id;
          const btn = on ? '<span class="daily-done">佩戴中</span>' : owned ? `<button class="shop-buy title-btn" data-act="wear" data-arg="${t.id}">佩戴</button>` : `<span class="title-need">還差 ${getTitleRemain(t.id)}</span>`;
          return `<div class="title-row ${owned ? 'owned' : 'locked'}">${titleTagHTML(t)}<span class="title-cond">${getTitleCondText(t.id)}</span>${btn}</div>`;
        })
        .join('');
      const pct = p.next ? Math.min(100, Math.floor((p.value / p.next.at) * 100)) : 100;
      const prog = p.next ? `目前 ${p.value} ${ladder.unit}，下一個「${p.next.name}」還差 ${p.remain} ${ladder.unit}` : `目前 ${p.value} ${ladder.unit}，本系列已達目前最高稱號`;
      return `<div class="card title-ladder"><div class="sub-title">${ladder.name}<small class="daily-reset">已獲得 ${p.owned}</small></div>
        <div class="title-prog"><div class="title-prog-fill" style="width:${pct}%"></div></div>
        <div class="title-prog-text">${prog}</div>${rows}</div>`;
    })
    .join('');
  setHTML(panel, head + ladders);
  bindPanel(panel, {
    wear: (id) => {
      if (!equipTitle(id)) return;
      playSound('equip');
      saveGame();
      renderHeroName();
      renderTitles(true);
    },
    off: () => {
      equipTitle('');
      saveGame();
      renderHeroName();
      renderTitles(true);
    },
  });
}

/** 每秒檢查新稱號：有就跳一則提示（一次跨過多個合併成一則），並重繪稱號頁 */
function showTitleUnlocks() {
  const fresh = checkTitleUnlocks();
  if (!fresh.length) return;
  playSound('unlock');
  toast(`${ri('star')} 稱號解鎖：${fresh.map((t) => t.name).join('、')}`, CONFIG.fx.toast.long);
  renderTitles();
}

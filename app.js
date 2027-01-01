{
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const today = () => ymd(new Date());
const P = 4;            // 1分あたりの高さ（px）
const COLW = 124;       // 列の幅
const GAP = 4;
const PALETTE = ['#e91e63', '#03a9f4', '#cddc39', '#ff5722', '#8bc34a', '#ff9800', '#3f51b5', '#9c27b0', '#009688', '#f44336', '#795548', '#00bcd4', '#607d8b', '#ffc107'];
const inkOn = hex => { const n = parseInt(hex.slice(1), 16), r = n >> 16, g = n >> 8 & 255, b = n & 255; return (r * 299 + g * 587 + b * 114) / 1000 > 165 ? '#111' : '#fff'; };

const LOCAL = !!self.FES_LOCAL;  // ホーム画面に置く「当日用」（データは端末の中だけ）
let db = null, sample = null, fresh = false;
let fests = {}, cur = null, level = 0, files = [], scrolledFor = null, shot = false, shotTk = false;
try { cur = localStorage.getItem('tt_cur'); level = +(localStorage.getItem('tt_lv') || 0); shot = localStorage.getItem('tt_shot') === '1'; shotTk = localStorage.getItem('tt_shotTk') === '1'; } catch (e) {}

let toastT;
function toast(t) { const el = $('#toast'); el.textContent = t; el.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => { el.hidden = true; }, 3000); }
function canWrite() {
  if (!db) { toast('データ保存が使えません。Claudeで開いてください'); return false; }
  if (!fresh) { toast('読み込み中です。少し待ってください'); return false; }
  return true;
}
const sorted = () => Object.values(fests).sort((a, b) => a.date.localeCompare(b.date) || String(a.title).localeCompare(String(b.title)));
async function saveFest(f, keepTime) {
  if (!keepTime) f.updated = Date.now(); fests[f.id] = f; render();
  try { await db.doc('fests/' + f.id).set(f); return true; } catch (e) { toast('保存に失敗しました：' + (e.message || e.code)); }
}
// ---------- 直前の状態を端末ごとに覚える（iPhone／Mac などを見分けて、データ側に保存） ----------
const DEVICE = (() => {
  const ua = navigator.userAgent || '';
  if (/iPhone/.test(ua)) return 'iphone';
  if (/iPad/.test(ua) || (/Macintosh/.test(ua) && navigator.maxTouchPoints > 1)) return 'ipad';
  if (/Macintosh/.test(ua)) return 'mac';
  if (/Android/.test(ua)) return 'android';
  if (/Windows/.test(ua)) return 'windows';
  return 'other';
})();
let uiT = null, uiDone = false, uiData = undefined;
function saveUi(now) {
  clearTimeout(uiT);
  if (!uiDone) return;  // 復元が終わるまでは上書きしない
  const go = async () => {
    if (!db) return;
    const g = $('#grid'), sh = $('#shot');
    try { await db.doc('ui/' + DEVICE).set({ cur: cur || '', level, shot, shotTk, gx: Math.round(g.scrollLeft), gy: Math.round(g.scrollTop), sy: Math.round(sh.scrollTop), at: Date.now() }); } catch (e) {}
  };
  if (now) go(); else uiT = setTimeout(go, 1500);
}
function tryRestore() {
  if (uiDone || !fresh || uiData === undefined) return;
  uiDone = true;
  const u = uiData;
  if (!u || (u.cur && !fests[u.cur])) { render(); return; }
  if (u.cur) cur = u.cur;
  level = +u.level || 0; shot = !!u.shot; shotTk = !!u.shotTk;
  remember();
  scrolledFor = cur + ':' + level;  // 今の時刻への自動スクロールより、直前の位置を優先
  render();
  requestAnimationFrame(() => { $('#grid').scrollLeft = u.gx || 0; $('#grid').scrollTop = u.gy || 0; $('#shot').scrollTop = u.sy || 0; });
}
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') saveUi(true); });
addEventListener('pagehide', () => saveUi(true));
['#grid', '#shot'].forEach(sel => { let t; $(sel).addEventListener('scroll', () => { clearTimeout(t); t = setTimeout(() => saveUi(), 2000); }, { passive: true }); });
function remember() { try { localStorage.setItem('tt_cur', cur || ''); localStorage.setItem('tt_lv', String(level)); localStorage.setItem('tt_shot', shot ? '1' : ''); localStorage.setItem('tt_shotTk', shotTk ? '1' : ''); } catch (e) {} saveUi(); }

// ---------- 表 ----------
function fillSelect() {
  const list = sorted();
  if (cur && !fests[cur]) cur = null;
  if (!cur && list.length) { const t = today(); cur = (list.find(f => f.date >= t) || list[list.length - 1]).id; }
  $('#festSel').innerHTML = list.length ? list.map(f => '<option value="' + esc(f.id) + '"' + (f.id === cur ? ' selected' : '') + '>' + esc(TT.dateLabel(f.date) + ' ' + f.title) + '</option>').join('') : '<option>フェスがありません</option>';
}
function render() {
  fillSelect();
  document.querySelectorAll('#filter [data-lv]').forEach(b => b.setAttribute('aria-pressed', +b.dataset.lv === level));
  const f = fests[cur];
  $('#shot').hidden = !shot; $('#grid').hidden = shot; $('#filter').hidden = shot;
  if (shot) { renderShot(f); return; }
  const hdr = $('#hdr'), axis = $('#axis'), lanes = $('#lanes');
  if (!f) {
    hdr.innerHTML = ''; axis.innerHTML = ''; axis.style.height = '0';
    lanes.innerHTML = '<div class="empty" style="width:calc(100vw - 32px)">' + (LOCAL ? 'Claude側のアプリで「≡」→「当日用アプリへコピー」を押してから、右上の「取り込み」を押してください' : '右上の「読み込み」からタイテ画像を読ませると、ここに表ができます') + '</div>';
    lanes.style.height = 'auto'; lanes.style.width = 'auto';
    return;
  }
  const { list, lanes: n } = TT.items(f, level);
  const all = level ? list : TT.items(f, 0).list;
  let t0 = Math.min(...all.map(x => x.s)), t1 = Math.max(...all.map(x => x.e));
  if (!isFinite(t0)) { t0 = 12 * 60; t1 = 20 * 60; }
  t0 = Math.floor(t0 / 60) * 60 - 0; t1 = Math.ceil(t1 / 30) * 30 + 30;
  const top = m => (m - t0) * P + 10;
  const H = top(t1);
  const W = n * (COLW + GAP);
  // 見出し
  if (!level) {
    hdr.innerHTML = '<div class="corner"></div>' + f.venues.map((v, i) => { const c = PALETTE[i % PALETTE.length]; return '<div class="vh" style="width:' + COLW + 'px;background:' + c + ';color:' + inkOn(c) + '">' + esc(v) + '</div>'; }).join('');
  } else {
    const gs = new Set(list.filter(x => x.kind === 'live').map(x => x.slot.g));
    hdr.innerHTML = '<div class="corner"></div><div class="info">' + (level === 2 ? '♥2' : '♥1以上') + '　' + gs.size + '組　灰色は特典会</div>';
  }
  // 時間軸と罫線
  let ax = '', hl = '';
  for (let m = t0; m <= t1; m += 30) {
    if (m % 60 === 0) ax += '<div style="top:' + top(m) + 'px">' + (Math.floor(m / 60) % 24) + '</div>';
    hl += '<div class="hl' + (m % 60 === 0 ? ' h' : '') + '" style="top:' + top(m) + 'px"></div>';
  }
  axis.innerHTML = ax; axis.style.height = H + 'px';
  // 枠
  const bl = list.map(x => {
    const s = x.slot, c = x.kind === 'tk' ? '#9e9e9e' : PALETTE[x.vi % PALETTE.length];
    const st = 'top:' + top(x.s) + 'px;height:' + Math.max(18, (x.e - x.s) * P - 2) + 'px;left:' + (x.lane * (COLW + GAP)) + 'px;width:' + COLW + 'px;background:' + c + ';color:' + inkOn(c);
    const place = x.kind === 'tk' ? '特典会' + (s.area ? ' ' + s.area : '') + (s.after && !TT.rangeOf(s.tok) ? ' 終演後' : '') + '　' + s.v : s.v;
    return '<div class="b' + (x.kind === 'tk' ? ' tk' : '') + '" data-id="' + esc(s.id) + '" role="button" tabindex="0" style="' + st + '">'
      + '<span class="t">' + TT.hm(x.s, 1) + '-' + TT.hm(x.e, 1) + '</span>'
      + (x.heart ? '<span class="h">♥' + x.heart + '</span>' : '')
      + '<span class="n">' + esc(s.g) + '</span><span class="v">' + esc(place) + '</span></div>';
  }).join('');
  // 今の線（その日だけ）
  let now = '';
  const d = new Date(), nm = d.getHours() * 60 + d.getMinutes();
  if (f.date === today() && nm >= t0 && nm <= t1) now = '<div id="nowLine" style="top:' + top(nm) + 'px"></div>';
  lanes.innerHTML = hl + bl + now;
  lanes.style.height = H + 80 + 'px'; lanes.style.width = W + 'px';
  if (!list.length && level) lanes.innerHTML += '<div class="empty" style="position:absolute;top:0;left:0;width:80vw">♥の付いたグループがありません。ALL で枠をタップして♥を付けてください</div>';
  // その日に開いたときは、今の時刻あたりまで送る
  if (scrolledFor !== cur + ':' + level) {
    scrolledFor = cur + ':' + level;
    $('#grid').scrollTop = f.date === today() && nm > t0 ? Math.max(0, top(nm) - 160) : 0;
    $('#grid').scrollLeft = 0;
  }
}
// ---------- スクショ用の1枚表示 ----------
const colon = r => String(r || '').replace(/(\d\d)(\d\d)-(\d\d)(\d\d)/, '$1:$2-$3:$4');
function renderShot(f) {
  const bar = '<div class="bar">' + [0, 1, 2].map(v => '<button data-slv="' + v + '" aria-pressed="' + (level === v) + '">' + (v === 0 ? 'ALL' : v === 1 ? '♥1以上' : '♥2') + '</button>').join('')
    + '<button id="shotTk" aria-pressed="' + shotTk + '">特典会も行に</button><button class="back" id="shotBack">表に戻る</button></div>';
  if (!f) { $('#shot').innerHTML = bar + '<p class="empty">フェスがありません</p>'; return; }
  const okLive = s => !level || TT.heartOf(f, s) >= level;
  const okTk = s => !!TT.tkRange(s) && (!level || TT.tkHeartOf(f, s) >= level);
  const slots = f.slots.filter(s => TT.rangeOf(s.live) && (okLive(s) || okTk(s)));
  // 行：ライブ（特典会も行にするときは、特典会も時刻順に混ぜる）
  const rows = [];
  for (const s of slots) {
    if (okLive(s) || !shotTk) rows.push({ kind: 'live', st: TT.rangeOf(s.live)[0], s });
    const t = TT.tkRange(s);
    if (shotTk && okTk(s)) rows.push({ kind: 'tk', st: t[0], en: t[1], s });
  }
  rows.sort((a, b) => a.st - b.st || (a.kind === 'live' ? -1 : 1) || f.venues.indexOf(a.s.v) - f.venues.indexOf(b.s.v));
  let h = bar + '<h2>' + esc(TT.dateLabel(f.date) + ' ' + f.title) + '　' + (level === 0 ? 'ALL' : level === 1 ? '♥1以上' : '♥2') + '（' + slots.length + '枠）</h2>';
  let hour = -1;
  for (const x of rows) {
    const s = x.s, hh = Math.floor(x.st / 60);
    if (hh !== hour) { hour = hh; h += '<div class="hr">' + (hh % 24) + '時</div>'; }
    const vi = Math.max(0, f.venues.indexOf(s.v)), c = PALETTE[vi % PALETTE.length], hv = TT.heartOf(f, s), tv = TT.tkHeartOf(f, s);
    const heart = x.kind === 'tk' ? (tv ? '<i>♥' + tv + '</i>' : '')
      : (hv ? '<i>♥' + hv + '</i>' : '') + (!shotTk && TT.tkRange(s) && tv !== hv ? '<i>特♥' + tv + '</i>' : '');
    if (x.kind === 'tk') {
      const place = (s.area ? s.area + ' ' : '') + (s.after && !TT.rangeOf(s.tok) ? '終演後 ' : '') + TT.shortStage(s.v);
      h += '<div class="r tkr"><b>' + TT.hm(x.st, 1) + '-' + TT.hm(x.en, 1) + '</b><span class="vp" style="background:#9e9e9e;color:#fff">特典会</span>'
        + '<span class="g">' + esc(s.g) + heart + '</span><span class="tk">' + esc(place) + '</span></div>';
      continue;
    }
    const tk = shotTk ? '' : TT.rangeOf(s.tok) ? '特 ' + colon(s.tok) + (s.area ? ' ' + s.area : '') : s.after ? '特 終演後' : '';
    h += '<div class="r"><b>' + colon(s.live) + '</b><span class="vp" style="background:' + c + ';color:' + inkOn(c) + '">' + esc(TT.shortStage(s.v)) + '</span>'
      + '<span class="g">' + esc(s.g) + heart + '</span><span class="tk">' + esc(tk) + '</span></div>';
  }
  if (!slots.length) h += '<p class="empty">♥の付いた出番がありません</p>';
  const el = $('#shot'); el.className = level ? '' : 'all'; el.innerHTML = h;
}
$('#shot').onclick = e => {
  const b = e.target.closest('[data-slv]');
  if (b) { level = +b.dataset.slv; remember(); render(); $('#shot').scrollTop = 0; return; }
  if (e.target.closest('#shotTk')) { shotTk = !shotTk; remember(); render(); return; }
  if (e.target.closest('#shotBack')) { shot = false; remember(); scrolledFor = null; render(); }
};
$('#shotBtn').onclick = () => { shot = true; remember(); render(); $('#shot').scrollTop = 0; };
$('#festSel').onchange = e => { cur = e.target.value; remember(); render(); };
$('#filter').onclick = e => { const b = e.target.closest('[data-lv]'); if (!b) return; level = +b.dataset.lv; remember(); render(); };
setInterval(() => { const f = fests[cur]; if (f && f.date === today() && $('#slotSheet').hidden) render(); }, 60000);

// ---------- 枠をタップ：♥を付ける ----------
let openId = null;
function openSlot(id) {
  const f = fests[cur]; const s = f && f.slots.find(x => x.id === id); if (!s) return;
  const h = TT.heartOf(f, s), th = TT.tkHeartOf(f, s);
  const keep = $('#allSame') && !$('#slotSheet').hidden && openId === id ? $('#allSame').checked : false;
  openId = id;
  const tk = TT.rangeOf(s.tok) ? s.tok.replace(/(\d\d)(\d\d)-(\d\d)(\d\d)/, '$1:$2-$3:$4') + (s.area ? '　' + s.area : '') : s.after ? '終演後' + (s.afterT ? ' ' + s.afterT.replace(/(\d\d)(\d\d)-(\d\d)(\d\d)/, '$1:$2-$3:$4') : '') : 'なし・不明';
  const others = f.slots.filter(x => x !== s && TT.norm(x.g) === TT.norm(s.g)).map(x => x.live + ' ' + x.v + (TT.heartOf(f, x) ? ' ♥' + TT.heartOf(f, x) : '') + (TT.tkRange(x) && TT.tkHeartOf(f, x) ? ' 特♥' + TT.tkHeartOf(f, x) : ''));
  $('#slotBox').innerHTML = '<h2>' + esc(s.g) + '</h2>'
    + '<div class="sub">' + esc(s.live.replace(/(\d\d)(\d\d)-(\d\d)(\d\d)/, '$1:$2-$3:$4')) + '　' + esc(s.v) + '<br>特典会：' + esc(tk) + (others.length ? '<br>ほかの出番：' + esc(others.join('、')) : '') + '</div>'
    + '<div class="hlab">ライブ</div><div class="row" style="margin-top:4px">' + [0, 1, 2].map(v => '<button class="hb" data-h="' + v + '" aria-pressed="' + (h === v) + '">' + (v ? '♥' + v : 'なし') + '</button>').join('') + '</div>'
    + (TT.tkRange(s) ? '<div class="hlab">特典会' + (s.tkHeart == null ? '<span class="sub">（ライブと同じ）</span>' : '') + '</div><div class="row" style="margin-top:4px">' + [0, 1, 2].map(v => '<button class="hb" data-th="' + v + '" aria-pressed="' + (th === v) + '">' + (v ? '♥' + v : 'なし') + '</button>').join('') + '</div>' : '')
    + (others.length ? '<label class="sub" style="display:flex;gap:8px;align-items:center;margin-top:10px"><input type="checkbox" id="allSame" style="width:20px;height:20px"' + (keep ? ' checked' : '') + '> ほかの出番（' + others.length + '）にも同じ♥を付ける</label>' : '')
    + '<div class="row"><button id="slotClose">閉じる</button><button id="slotEdit">編集</button><button id="slotDel" class="sub">この枠を消す</button></div>';
  $('#slotSheet').hidden = false;
}
$('#lanes').onclick = e => { const b = e.target.closest('.b'); if (b) openSlot(b.dataset.id); };
$('#lanes').onkeydown = e => { if (e.key === 'Enter') { const b = e.target.closest('.b'); if (b) openSlot(b.dataset.id); } };
$('#slotSheet').onclick = async e => {
  if (e.target === $('#slotSheet') || e.target.closest('#slotClose')) { $('#slotSheet').hidden = true; return; }
  if (e.target.closest('#slotEdit')) { $('#slotSheet').hidden = true; openEdit(openId); return; }
  // 読み込んだデータは書き換えられないことがあるので、複製してから変える
  const f = fests[cur] && JSON.parse(JSON.stringify(fests[cur])); const s = f && f.slots.find(x => x.id === openId); if (!s) return;
  const hb = e.target.closest('[data-h],[data-th]');
  if (hb) {
    if (!canWrite()) return;
    const isTk = hb.dataset.th != null, v = +(isTk ? hb.dataset.th : hb.dataset.h);
    const all = $('#allSame') && $('#allSame').checked;
    // ♥は出番ごと、ライブと特典会は別々（チェックを入れたときだけ、同じグループのほかの出番にも）
    f.slots.forEach(x => { if (x.id === s.id || (all && TT.norm(x.g) === TT.norm(s.g))) { if (isTk) x.tkHeart = v; else x.heart = v; } });
    await saveFest(f);
    openSlot(s.id);  // 続けて特典会の♥も選べるように、画面は開いたまま
    return;
  }
  if (e.target.closest('#slotDel')) {
    if (!canWrite()) return;
    const b = e.target.closest('#slotDel');
    if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'もう一度押すと消します'; return; }
    f.slots = f.slots.filter(x => x.id !== s.id); $('#slotSheet').hidden = true; await saveFest(f);
  }
};

// ---------- 手で編集する ----------
const clone = x => JSON.parse(JSON.stringify(x));
let editId = null, editKind = '';
const tmRow = (a, b, r, lab) => { const m = /^(\d{4})-(\d{4})$/.exec(r || '') || ['', '', '']; const i = (id, v, l) => '<input id="' + id + '" inputmode="numeric" maxlength="5" autocomplete="off" value="' + v + '" placeholder="' + l + '" aria-label="' + lab + 'の' + l + '">'; return '<div class="tm">' + i(a, m[1], '開始') + '<span>-</span>' + i(b, m[2], '終了') + '</div>'; };
const editFoot = '<p class="err" id="edErr" role="alert"></p><div class="row"><button id="edCancel">やめる</button><button id="edSave" class="pri">保存</button></div>';
function openEdit(id) {
  const f = fests[cur]; if (!f) { toast('先にフェスを読み込んでください'); return; }
  const s = id ? f.slots.find(x => x.id === id) : { v: f.venues[0] || '', g: '', live: '', tok: '', area: '', after: false, afterT: '' };
  if (!s) return;
  editId = id; editKind = 'slot';
  $('#editBox').innerHTML = '<h2>' + (id ? '枠を編集' : '枠を追加') + '</h2><div class="sub">時間は「1905」のように数字だけで入れられます</div>'
    + '<label>グループ名<input id="edG" autocomplete="off" value="' + esc(s.g) + '"></label>'
    + '<label>会場<select id="edV">' + f.venues.map((v, i) => '<option value="' + i + '"' + (v === s.v ? ' selected' : '') + '>' + esc(v) + '</option>').join('') + '<option value="new"' + (f.venues.length ? '' : ' selected') + '>＋ 新しい会場</option></select></label>'
    + '<input id="edNew" aria-label="新しい会場の名前" placeholder="新しい会場の名前" autocomplete="off"' + (f.venues.length ? ' hidden' : '') + '>'
    + '<label>ライブ</label>' + tmRow('edLa', 'edLb', s.live, 'ライブ')
    + '<label>特典会（なければ空欄）</label>' + tmRow('edTa', 'edTb', s.tok, '特典会')
    + '<label>特典会エリア<input id="edAr" autocomplete="off" value="' + esc(s.area) + '"></label>'
    + '<label class="ck"><input type="checkbox" id="edAf"' + (s.after ? ' checked' : '') + '> 終演後に特典会</label>'
    + '<div id="edAfT"' + (s.after ? '' : ' hidden') + '><label style="margin-top:0">終演後物販の時間（わからなければ空欄）</label>' + tmRow('edAa', 'edAb', s.afterT, '終演後物販') + '</div>' + editFoot;
  $('#editSheet').hidden = false; $('#editBox').scrollTop = 0;
}
function openFestEdit() {
  const f = fests[cur]; if (!f) { toast('先にフェスを読み込んでください'); return; }
  editKind = 'fest'; editId = f.id;
  $('#editBox').innerHTML = '<h2>フェス名・会場名を直す</h2><div class="sub">2つの会場を同じ名前にすると、1つの列にまとまります</div>'
    + '<label>フェス名<input id="efT" autocomplete="off" value="' + esc(f.title) + '"></label>'
    + '<label>日付<input id="efD" type="date" value="' + esc(f.date) + '"></label>'
    + '<label>会場名</label>' + f.venues.map((v, i) => '<input class="efV" autocomplete="off" aria-label="会場' + (i + 1) + '" value="' + esc(v) + '">').join('') + editFoot;
  $('#editSheet').hidden = false; $('#editBox').scrollTop = 0;
}
$('#editBox').onchange = e => {
  if (e.target.id === 'edV') { $('#edNew').hidden = e.target.value !== 'new'; if (e.target.value === 'new') $('#edNew').focus(); }
  if (e.target.id === 'edAf') $('#edAfT').hidden = !e.target.checked;
};
$('#editBox').onclick = async e => {
  if (e.target.closest('#edCancel')) { $('#editSheet').hidden = true; return; }
  if (!e.target.closest('#edSave') || !canWrite() || !fests[cur]) return;
  const f = clone(fests[cur]), val = q => $(q).value;
  let err;
  if (editKind === 'slot') {
    const id = editId;
    if (id && !f.slots.some(s => s.id === id)) err = 'この枠は、ほかの端末で消されています';
    else err = TT.editSlot(f, id, { g: val('#edG'), v: val('#edV') === 'new' ? val('#edNew') : fests[cur].venues[+val('#edV')], la: val('#edLa'), lb: val('#edLb'), ta: val('#edTa'), tb: val('#edTb'), area: val('#edAr'), after: $('#edAf').checked, aa: val('#edAa'), ab: val('#edAb') });
  } else err = TT.editFest(f, { title: val('#efT'), date: val('#efD'), names: [...document.querySelectorAll('.efV')].map(x => x.value) });
  if (err) { $('#edErr').textContent = err; return; }
  $('#editSheet').hidden = true;
  if (await saveFest(f)) toast('保存しました');
};

// ---------- Claude側 ⇄ 当日用 の受け渡し ----------
let impSure = '';
function openImport() {
  impSure = ''; $('#impErr').textContent = ''; $('#impText').value = ''; $('#impPaste').textContent = '貼り付けて取り込む';
  $('#impHelp').textContent = LOCAL ? 'Claude側のアプリの「≡」→「当日用アプリへコピー」でコピーしたものを取り込みます。' : '当日用アプリの「≡」→「Claude側へ戻すコピー」でコピーしたものを取り込みます。';
  $('#impSheet').hidden = false;
}
async function doImport() {
  if (!canWrite()) return;
  let t = $('#impText').value;
  if (!t.trim()) { try { t = await navigator.clipboard.readText(); } catch (e) { $('#impErr').textContent = 'ボタンでは貼り付けられませんでした。下の欄を長押しして貼り付けてから、もう一度押してください'; return; } }
  const f = TT.unpack(t);
  if (!f) { $('#impErr').textContent = 'フェスタイテのデータではないようです。もう一度コピーしてください'; return; }
  const key = f.id + ':' + f.updated;
  if (TT.conflict(fests[f.id], f) && impSure !== key) {
    impSure = key; $('#impText').value = t; $('#impPaste').textContent = '上書きして取り込む';
    $('#impErr').textContent = 'こちらの「' + fests[f.id].title + '」には、取り込むデータにない変更（♥や編集）があるかもしれません。上書きすると消えます'; return;
  }
  f.sync = f.updated;
  cur = f.id; scrolledFor = null; remember();
  if (await saveFest(f, true)) { $('#impSheet').hidden = true; toast('取り込みました：' + f.title); }
}
$('#impPaste').onclick = doImport;
$('#impClose').onclick = () => { $('#impSheet').hidden = true; };

// ---------- 読み込み ----------
function updGo() { $('#readGo').disabled = !files.length && !$('#extra').value.trim(); }
function addFiles(list) {
  for (const f of list) if (f.type.startsWith('image/')) files.push(f);
  $('#thumbs').innerHTML = files.map((f, i) => '<div><img alt="" src="' + URL.createObjectURL(f) + '"><button data-rm="' + i + '" aria-label="外す">×</button></div>').join('');
  updGo();
}
$('#readBtn').onclick = () => { if (LOCAL) { openImport(); return; } $('#readResult').innerHTML = ''; $('#readSheet').hidden = false; };
$('#readClose').onclick = () => { $('#readSheet').hidden = true; };
$('#file').onchange = e => { addFiles(e.target.files); e.target.value = ''; };
$('#thumbs').onclick = e => { const b = e.target.closest('[data-rm]'); if (!b) return; files.splice(+b.dataset.rm, 1); const l = files; files = []; addFiles(l); };
$('#extra').oninput = updGo;
document.addEventListener('paste', e => {
  if (e.target.closest && e.target.closest('textarea,input')) return;
  const imgs = [...(e.clipboardData?.files || [])].filter(f => f.type.startsWith('image/'));
  if (!imgs.length) return;
  if (LOCAL) return;
  e.preventDefault(); $('#readSheet').hidden = false; addFiles(imgs);
});
function shrink(f) {
  return new Promise((res, rej) => {
    const img = new Image();
    img.onload = () => {
      const s = Math.min(1, 2400 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(b => b ? res(b) : rej(new Error('画像を変換できませんでした')), 'image/jpeg', 0.9);
    };
    img.onerror = () => rej(new Error('画像を開けませんでした'));
    img.src = URL.createObjectURL(f);
  });
}
$('#readGo').onclick = async () => {
  const extra = $('#extra').value;
  if ((!files.length && !extra.trim()) || !canWrite()) return;
  if (!sample) { toast('この表示では読み取りが使えません'); return; }
  const btn = $('#readGo'); btn.disabled = true; btn.textContent = '読み取り中…（30〜90秒）';
  $('#readResult').innerHTML = '';
  try {
    const opts = { modelTier: 'default', cache: false };
    if (files.length) {
      const lim = await sample.limits();
      if (!lim.images) throw { message: 'この表示では画像の読み取りが使えません' };
      opts.images = await Promise.all(files.map(shrink));
    }
    const data = await sample.json(TT.buildPrompt(today(), extra), opts) || {};
    const r = TT.mergeRead(fests, data, Date.now());
    if (r.fest) {
      cur = r.id; remember(); scrolledFor = null; await saveFest(r.fest);
      files = []; $('#thumbs').innerHTML = ''; $('#extra').value = '';
    }
    $('#readResult').innerHTML = '<pre>' + esc(r.msgs.join('\n')) + '</pre>' + (r.fest ? '<div class="row"><button class="pri" id="readShow">表を見る</button></div>' : '');
  } catch (e) {
    $('#readResult').innerHTML = '<pre>' + esc(e.code === 'rate_limited' ? 'Claudeの利用が混み合っています。少し時間をおいてください' : '読み取りに失敗しました：' + (e.message || e.code || e)) + '</pre>';
  }
  btn.textContent = '読み取る'; updGo();
};
$('#readResult').onclick = e => { if (e.target.closest('#readShow')) { $('#readSheet').hidden = true; level = 0; remember(); render(); } };

// ---------- メニュー ----------
$('#menuBtn').onclick = () => { $('#delBtn').textContent = 'このフェスを消す'; delete $('#delBtn').dataset.sure; $('#menuSheet').hidden = false; };
$('#menuClose').onclick = () => { $('#menuSheet').hidden = true; };
$('#menuSheet').onclick = e => { if (e.target === $('#menuSheet')) $('#menuSheet').hidden = true; };
$('#addBtn').onclick = () => { $('#menuSheet').hidden = true; openEdit(null); };
$('#festBtn').onclick = () => { $('#menuSheet').hidden = true; openFestEdit(); };
$('#impBtn').onclick = () => { $('#menuSheet').hidden = true; openImport(); };
$('#sendBtn').onclick = async () => {
  const f = fests[cur]; if (!f) return;
  try { await navigator.clipboard.writeText(TT.pack(f)); $('#menuSheet').hidden = true; toast(LOCAL ? 'コピーしました。Claude側の「≡」→「コピーしたデータを取り込む」へ' : 'コピーしました。当日用アプリの「取り込み」へ'); } catch (e) { toast('コピーできませんでした'); }
};
$('#copyBtn').onclick = async () => {
  const f = fests[cur]; if (!f) return;
  try { await navigator.clipboard.writeText(TT.heartText(f, level || 1)); toast('コピーしました（' + (level === 2 ? '♥2' : '♥1以上') + '）'); } catch (e) { toast('コピーできませんでした'); }
};
$('#delBtn').onclick = async () => {
  const f = fests[cur]; if (!f || !canWrite()) return;
  const b = $('#delBtn');
  if (!b.dataset.sure) { b.dataset.sure = 1; b.textContent = 'もう一度押すと「' + f.title + '」を消します'; return; }
  delete fests[f.id]; cur = null; remember(); $('#menuSheet').hidden = true; render();
  await db.doc('fests/' + f.id).delete();
};

// ---------- 当日用：端末の中に保存する（Claude側の db と同じ呼び方） ----------
function localDb() {
  const K = 'fes_local', subs = [];
  const all = () => { const t = localStorage.getItem(K); return t ? JSON.parse(t) : {}; };
  const put = (path, v) => { const a = all(); if (v === null) delete a[path]; else a[path] = v; localStorage.setItem(K, JSON.stringify(a)); tell(path.split('/')[0]); };
  const snap = c => ({ metadata: { fromCache: false }, docs: Object.entries(all()).filter(([p]) => p.startsWith(c + '/')).map(([p, v]) => ({ id: p.slice(c.length + 1), data: () => v })) });
  const tell = c => subs.forEach(s => { if (s.c === c) s.fn(snap(c)); });
  return {
    doc: p => ({ set: async v => put(p, clone(v)), delete: async () => put(p, null) }),
    collection: c => ({ onSnapshot: (fn, bad) => { subs.push({ c, fn }); try { fn(snap(c)); } catch (e) { bad && bad(e); } } }),
  };
}
async function setupLocal() {
  $('#readBtn').textContent = '取り込み'; $('#sendBtn').textContent = 'Claude側へ戻すコピー';
  const st = $('#offState'); st.hidden = false; st.textContent = '電波なしで開く準備：まだです（電波のある所で開き直してください）';
  try { navigator.storage && navigator.storage.persist && navigator.storage.persist(); } catch (e) {}
  if (!('serviceWorker' in navigator)) return;
  try { navigator.serviceWorker.register('sw.js').catch(() => {}); await navigator.serviceWorker.ready; st.textContent = '電波なしで開く準備：できています'; } catch (e) {}
}

// ---------- 起動 ----------
render();
(async () => {
  const C = self.claude;
  if (LOCAL) setupLocal(); else if (!C || !C.use) return;
  db = LOCAL ? localDb() : await C.use('db');
  if (!db) { toast('データ保存が使えない表示です'); return; }
  db.collection('fests').onSnapshot(s => {
    const n = {}; s.docs.forEach(d => { n[d.id] = d.data(); });
    fests = n;
    if (!s.metadata.fromCache) fresh = true;
    const g = $('#grid'), y = g.scrollTop, x = g.scrollLeft, sy = $('#shot').scrollTop;
    if (!uiDone) { tryRestore(); if (!uiDone) render(); return; }
    render(); if (scrolledFor) { g.scrollTop = y; g.scrollLeft = x; } $('#shot').scrollTop = sy;
  }, e => toast('データを読み込めませんでした（' + e.code + '）'));
  db.collection('ui').onSnapshot(s => {
    if (uiDone) return;
    const d = s.docs.find(x => x.id === DEVICE);
    if (d) uiData = d.data(); else if (!s.metadata.fromCache) uiData = null;
    tryRestore();
  }, () => { uiData = null; tryRestore(); });
  setTimeout(() => { if (uiData === undefined) { uiData = null; tryRestore(); } }, 8000);
  if (LOCAL) return;
  sample = await C.use('sample');
  try {
    const dt = await C.use('desktop');
    const st = dt && !dt.fs && dt.install ? await dt.install.state() : null;
    if (st === 'available') { $('#install').hidden = false; $('#install').onclick = () => dt.install.request(); }
  } catch (e) {}
})();
}

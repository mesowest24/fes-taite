// フェスタイテの計算（画面から切り離してある。Node でもテストできる）
(function (root) {
  const uid = () => Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-4);
  const pad = n => String(n).padStart(2, '0');
  function mins(t) { const m = /^(\d{1,2}):?(\d{2})$/.exec(String(t || '').trim()); return m ? +m[1] * 60 + +m[2] : null; }
  function hm(n, colon) { const h = Math.floor(n / 60) % 24, m = n % 60; return pad(h) + (colon ? ':' : '') + pad(m); }
  // "1705-1725" / "17:05〜17:25" → "1705-1725"
  function trange(s) {
    const m = /(\d{1,2}):?(\d{2})\s*[-－~〜～]\s*(\d{1,2}):?(\d{2})/.exec(String(s || ''));
    return m ? pad(+m[1]) + m[2] + '-' + pad(+m[3]) + m[4] : '';
  }
  function rangeOf(r) {
    const m = /^(\d{4})-(\d{4})$/.exec(String(r || ''));
    if (!m) return null;
    const a = mins(m[1]), b = mins(m[2]);
    return [a, b < a ? b + 1440 : b];
  }
  const norm = s => String(s || '').replace(/[\u2460-\u2473\u2776-\u277f]+$/, '').normalize('NFKC').toLowerCase().replace(/[\s・.,、。!！?？'"’「」『』()（）\[\]【】☆★♡♥\-_~〜]/g, '');
  const sameTitle = (a, b) => { a = norm(a); b = norm(b); return !!a && !!b && (a === b || a.includes(b) || b.includes(a)); };
  const WD = ['日', '月', '火', '水', '木', '金', '土'];
  function dateLabel(d) { const [y, m, dd] = d.split('-').map(Number); return m + '/' + dd + WD[new Date(y, m - 1, dd).getDay()]; }

  // 読み取り用の指示文（出演する全グループを、短い配列の形で返してもらう）
  function buildPrompt(todayStr, extra) {
    let p = 'あなたはアイドルのフェスやサーキットイベントのタイムテーブル画像を読み取り、JSONで返す係です。\n'
      + '今日は ' + todayStr + ' です。年が書かれていない日付は、今日以降でいちばん近い日付と解釈してください。\n'
      + '推測で埋めないでください。読み取れない項目は null にしてください。\n\n';
    if (extra && extra.trim()) p += '【貼り付けられたテキスト】（画像と同じ投稿の文章です。画像と食い違うときは、こちらを優先してください）\n' + extra.trim() + '\n\n';
    return p + '次の形のJSONだけを出力してください。\n'
      + '{"date":"YYYY-MM-DD","title":"イベント名","venues":["会場・ステージ名",...],"slots":[[会場の番号,"HHMM-HHMM","グループ名","HHMM-HHMM",\"特典会エリア\",false],...],"after":{"会場の番号":"HHMM-HHMM"}}\n'
      + 'ルール：\n'
      + '・venues には、タイムテーブルの会場・ステージ名を、画像の左から順に表記のまま入れます。番号は 0 から数えます。\n'
      + '・slots には、出演するすべてのグループの枠を、1枠1つずつ入れます。対象を絞らず、画像にある枠は全部入れてください。\n'
      + '・slots の1つは [会場の番号, 出番の時間, グループ名（画像の表記のまま）, 特典会の時間, 特典会エリア, 終演後特典会か] の順の配列です。\n'
      + '・時間は「1905-1925」のように4桁の数字をハイフンでつなぎます。\n'
      + '・特典会の時間がなければ null。特典会のエリア記号（A、BB など）や場所の名前がなければ null。\n'
      + '・「中物販」のようにまとめた物販の時間帯に出る枠は、その時間を特典会の時間に、その名前（例：中物販）をエリアに入れます。\n'
      + '・「終演後」と書かれた枠は、最後を true にします。\n'
      + '・after には、会場ごとの終演後物販の時間を、会場の番号をキーにして入れます。なければ {} にします。\n'
      + '・タイムテーブルが見つからなければ slots を空の配列にしてください。';
  }

  // 会場名の表記ゆれをならす（「Spotify O-EAST」「渋谷 O-EAST」「O-EAST」→ 同じ）。街の名前が食い違うときは別の会場
  const CITY = /(渋谷|shibuya|新宿|shinjuku|下北沢|shimokitazawa|恵比寿|ebisu|池袋|ikebukuro|秋葉原|akihabara|大塚|otsuka|青山|aoyama|浅草|asakusa|六本木|roppongi|横浜|yokohama|大阪|osaka|名古屋|nagoya)/g;
  const CITY_JA = { shibuya: '渋谷', shinjuku: '新宿', shimokitazawa: '下北沢', ebisu: '恵比寿', ikebukuro: '池袋', akihabara: '秋葉原', otsuka: '大塚', aoyama: '青山', asakusa: '浅草', roppongi: '六本木', yokohama: '横浜', osaka: '大阪', nagoya: '名古屋' };
  function venueKey(name) {
    const all = String(name || '').normalize('NFKC').toLowerCase().trim();
    const city = (all.match(CITY) || []).map(c => CITY_JA[c] || c)[0] || '';
    const sq = x => x.replace(/[\s・.,、。'’"&_\-‐－–—()\[\]【】「」]/g, '');
    let k = all.replace(/\s+with\s+.*$/, '').replace(CITY, ' ').replace(/^\s*spotify\s*/, '').trim().replace(/^o[-‐–—\s](?=[a-z])/, '');
    if (/^duo\b/.test(k)) k = 'duo';
    k = sq(k);
    k = k.replace(/(ステージ|stage)$/, '') || k;
    return { key: k || sq(all), city };
  }
  function sameVenue(a, b) {
    if (a === b) return true;
    const x = venueKey(a), y = venueKey(b);
    return !!x.key && x.key === y.key && (!x.city || !y.city || x.city === y.city);
  }

  // 読み取り結果をフェスに取り込む。同じ日付・イベント名なら同じフェスに足し、♥はそのまま残す
  function mergeRead(fests, data, now) {
    const msgs = [];
    const date = data && /^\d{4}-\d{2}-\d{2}$/.test(data.date || '') ? data.date : null;
    const venues = ((data && data.venues) || []).map(v => String(v || '').trim());
    const after = (data && data.after) || {};
    const read = [];
    ((data && data.slots) || []).forEach(x => {
      if (!Array.isArray(x)) return;
      const v = venues[+x[0]] || '';
      const live = trange(x[1]), g = String(x[2] || '').trim();
      if (!live || !g) return;
      const isAfter = x[5] === true;
      read.push({ v, live, g, tok: trange(x[3]), area: x[4] ? String(x[4]).trim() : '', after: isAfter, afterT: isAfter ? trange(after[String(x[0])]) : '' });
    });
    if (!read.length) return { msgs: ['タイテの枠が見つかりませんでした'] };
    if (!date) return { msgs: ['日付が読み取れませんでした。文章欄に日付を書いて、もう一度読み取ってください'] };
    const title = String((data && data.title) || '').trim() || 'フェス';
    const list = Object.values(fests);
    let f = list.find(x => x.date === date && (sameTitle(x.title, title) || sameTitle(x.srcTitle, title))) || (list.filter(x => x.date === date).length === 1 && title === 'フェス' ? list.find(x => x.date === date) : null);
    const isNew = !f;
    f = f ? JSON.parse(JSON.stringify(f)) : { id: uid(), date, title, venues: [], slots: [], hearts: {}, created: now };
    let added = 0, changed = 0;
    // 会場名：表記ゆれは、すでにある会場の名前にそろえる
    for (const r of read) {
      if (!r.v) continue;
      const al = f.alias || [];  // 手で直した会場名（from → to）
      const to = (al.find(a => a.from === r.v) || {}).to;
      const hit = to || (f.venues.includes(r.v) ? r.v : f.venues.find(v => sameVenue(v, r.v)) || (al.find(a => sameVenue(a.from, r.v)) || {}).to);
      if (hit && !f.venues.includes(hit)) f.venues.push(hit);
      if (hit) r.v = hit; else f.venues.push(r.v);
    }
    // 同じ会場・同じ時間が2回読まれたら、あとのほうを使う
    const reads = [...new Map(read.map(r => [r.v + '|' + r.live, r])).values()];
    const pair = new Map(), used = new Set();
    const take = (r, s) => { pair.set(r, s); used.add(s); };
    const same = (r, s) => s.v === r.v && norm(s.g) === norm(r.g);
    // ⓪ 手で直した枠は、直す前の読み取り内容とも照らす
    for (const r of reads) { const s = f.slots.find(x => !used.has(x) && x.src && x.src.v === r.v && x.src.live === r.live && norm(x.src.g) === norm(r.g)); if (s) take(r, s); }
    // ① 会場・時間・グループが同じ枠
    for (const r of reads) if (!pair.has(r)) { const s = f.slots.find(x => !used.has(x) && x.live === r.live && same(r, x)); if (s) take(r, s); }
    // ② 同じ会場・同じグループで時間だけ違う枠 → 時間変更とみなす（今回読んだ時間帯の中か、1時間以内のずれだけ。近い順）
    const span = {};
    for (const r of reads) { const t = rangeOf(r.live), p = span[r.v]; span[r.v] = p ? [Math.min(p[0], t[0]), Math.max(p[1], t[1])] : t.slice(); }
    const cand = [];
    for (const r of reads) if (!pair.has(r)) for (const s of f.slots) {
      const t = rangeOf(s.live); if (used.has(s) || !t || !same(r, s)) continue;
      const gap = Math.abs(t[0] - rangeOf(r.live)[0]);
      if (gap <= 60 || (t[0] >= span[r.v][0] && t[1] <= span[r.v][1])) cand.push({ r, s, gap });
    }
    cand.sort((x, y) => x.gap - y.gap);
    const moved = [], kept = [];
    for (const { r, s } of cand) if (!pair.has(r) && !used.has(s)) { take(r, s); if (!s.man) moved.push(s.g + ' ' + s.live + '→' + r.live); }
    // ③ 同じ会場・同じ時間の枠（グループ名の読み直し・差し替え）
    for (const r of reads) if (!pair.has(r)) { const s = f.slots.find(x => !used.has(x) && x.v === r.v && x.live === r.live); if (s) take(r, s); }
    // 時間変更の移動先に残った古い枠は、置き換わったものとして外す
    const at = new Set(reads.map(r => r.v + '|' + r.live));
    const gone = f.slots.filter(s => !used.has(s) && !s.man && at.has(s.v + '|' + s.live));
    f.slots = f.slots.filter(s => !gone.includes(s));
    for (const r of reads) {
      const s = pair.get(r);
      if (!s) { f.slots.push({ id: uid(), ...r }); added++; continue; }
      if (s.man) {  // 手で直した枠は上書きしない（空いている特典会の時間・エリアだけ補う）
        const o = s.src || {};
        if (!s.tok && !o.tok) s.tok = r.tok;
        if (!s.area && !o.area) s.area = r.area;
        const was = o.live === r.live && norm(o.g) === norm(r.g) && o.v === r.v;
        if (!was && (s.live !== r.live || norm(s.g) !== norm(r.g))) kept.push(s.g + ' ' + s.live + '（画像は ' + r.g + ' ' + r.live + '）');
        continue;
      }
      const before = JSON.stringify([s.live, s.g, s.tok, s.area, s.after, s.afterT]);
      Object.assign(s, { live: r.live, g: r.g, tok: r.tok || s.tok, area: r.area || s.area, after: r.after, afterT: r.afterT || s.afterT });
      if (JSON.stringify([s.live, s.g, s.tok, s.area, s.after, s.afterT]) !== before) changed++;
    }
    f.venues = f.venues.filter(v => f.slots.some(s => s.v === v));
    f.updated = now;
    msgs.push((isNew ? '＋ 新しいフェス：' : '↻ 追加・更新：') + dateLabel(date) + ' ' + f.title);
    msgs.push('会場 ' + f.venues.length + '、枠 ' + f.slots.length + '（今回 追加 ' + added + '・変更 ' + changed + '）');
    if (moved.length) msgs.push('時間変更（♥は引き継ぎ）：\n' + moved.map(x => '・' + x).join('\n'));
    if (kept.length) msgs.push('手で直した枠なので、そのままにしました：\n' + kept.map(x => '・' + x).join('\n'));
    if (gone.length) msgs.push('置き換わって外した枠：\n' + gone.map(s => '・' + s.g + ' ' + s.live).join('\n'));
    return { msgs, fest: f, id: f.id };
  }

  // ---------- 手での編集（f を直接書き換える。複製して渡すこと。問題があれば文を返す） ----------
  function timePair(a, b, label) {
    const z = x => String(x == null ? '' : x).normalize('NFKC').replace(/\s/g, '');
    a = z(a); b = z(b);
    if (!a && !b) return { v: '' };
    const ok = x => { const m = /^(\d{1,2}):?(\d{2})$/.exec(x); return m && +m[1] < 30 && +m[2] < 60 ? pad(+m[1]) + m[2] : null; };
    const p = ok(a), q = ok(b);
    if (!p || !q) return { err: label + 'は、開始と終了を「1905」のような数字で入れてください' };
    const r = rangeOf(p + '-' + q);
    if (r[1] === r[0] || r[1] - r[0] > 360) return { err: label + 'の開始と終了を確かめてください' };
    return { v: p + '-' + q };
  }
  // id が null なら新しい枠を足す
  function editSlot(f, id, x) {
    const g = String(x.g || '').trim(), v = String(x.v || '').trim();
    if (!g) return 'グループ名を入れてください';
    if (!v) return '会場を入れてください';
    const live = timePair(x.la, x.lb, 'ライブの時間'), tok = timePair(x.ta, x.tb, '特典会の時間'), aft = x.after ? timePair(x.aa, x.ab, '終演後物販の時間') : { v: '' };
    const err = live.err || (!live.v && 'ライブの時間を入れてください') || tok.err || aft.err;
    if (err) return err;
    const hit = f.slots.find(s => s.id !== id && s.v === v && s.live === live.v);
    if (hit) return '同じ会場・同じ時間に「' + hit.g + '」があります';
    let s = f.slots.find(y => y.id === id);
    const oldV = s && s.v;
    if (s) {
      if (!s.man) s.src = { v: s.v, live: s.live, g: s.g, tok: s.tok || '', area: s.area || '' };
      if (s.heart == null) s.heart = heartOf(f, s);
    } else { s = { id: uid() }; f.slots.push(s); }
    Object.assign(s, { v, live: live.v, g, tok: tok.v, area: String(x.area || '').trim(), after: !!x.after, afterT: aft.v, man: true });
    if (!f.venues.includes(v)) f.venues.push(v);
    if (oldV && oldV !== v && !f.slots.some(y => y.v === oldV)) f.venues = f.venues.filter(y => y !== oldV);
    return '';
  }
  // フェス名・日付・会場名。names は f.venues と同じ並び
  function editFest(f, x) {
    const title = String(x.title || '').trim(), names = x.names.map(n => String(n || '').trim());
    if (!title) return 'フェス名を入れてください';
    if (!/^\d{4}-\d{2}-\d{2}$/.test(x.date || '')) return '日付を入れてください';
    if (names.some(n => !n)) return '会場名が空です';
    const to = v => { const i = f.venues.indexOf(v); return i < 0 ? v : names[i]; };
    const at = {}, out = [];
    for (const s of f.slots) {
      const k = to(s.v) + '|' + s.live, o = at[k];
      if (o && o.v !== s.v) {
        if (norm(o.g) !== norm(s.g)) return '「' + to(s.v) + '」にまとめると、同じ時間の枠がぶつかります（' + o.g + ' と ' + s.g + ' ' + s.live + '）';
        o.h = Math.max(o.h, heartOf(f, s)); o.th = Math.max(o.th, tkHeartOf(f, s)); continue;
      }
      const e = { s, v: s.v, g: s.g, h: heartOf(f, s), th: tkHeartOf(f, s) }; at[k] = at[k] || e; out.push(e);
    }
    f.slots = out.map(e => {
      const s = e.s;
      if (e.h !== heartOf(f, s) || e.th !== tkHeartOf(f, s)) { s.heart = e.h; s.tkHeart = e.th; }
      return s;
    });
    f.slots.forEach(s => { s.v = to(s.v); if (s.src) s.src.v = to(s.src.v); });
    const al = (f.alias || []).map(a => ({ from: a.from, to: to(a.to) }));
    f.venues.forEach((v, i) => { if (names[i] !== v && !al.some(a => a.from === v)) al.push({ from: v, to: names[i] }); });
    f.alias = al.filter(a => a.from !== a.to);
    f.venues = [...new Set(names)];
    if (title !== f.title) { f.srcTitle = f.srcTitle || f.title; f.title = title; }
    f.date = x.date;
    return '';
  }

  // ---------- Claude側 ⇄ 当日用アプリ の受け渡し（コピーする文字列） ----------
  const MARK = 'FESTAITE1:';
  const pack = f => MARK + JSON.stringify(f);
  function unpack(text) {
    const t = String(text || ''), i = t.indexOf(MARK);
    if (i < 0) return null;
    let d; try { d = JSON.parse(t.slice(i + MARK.length).trim()); } catch (e) { return null; }
    const str = x => (typeof x === 'string' ? x : ''), num = x => (Number.isFinite(x) ? x : 0), ht = x => [0, 1, 2].includes(x);
    if (!d || !/^[\w-]{1,60}$/.test(str(d.id)) || !/^\d{4}-\d{2}-\d{2}$/.test(str(d.date)) || !Array.isArray(d.slots) || !Array.isArray(d.venues)) return null;
    const f = { id: d.id, date: d.date, title: str(d.title) || 'フェス', venues: d.venues.filter(v => typeof v === 'string'), slots: [], hearts: {}, created: num(d.created), updated: num(d.updated), sync: num(d.sync) };
    Object.entries(d.hearts || {}).forEach(([k, v]) => { if (ht(v)) f.hearts[k] = v; });
    d.slots.forEach(s => {
      if (!s || !/^[\w-]{1,60}$/.test(str(s.id)) || !rangeOf(s.live)) return;
      const o = { id: s.id, v: str(s.v), live: s.live, g: str(s.g), tok: str(s.tok), area: str(s.area), after: s.after === true, afterT: str(s.afterT) };
      if (ht(s.heart)) o.heart = s.heart;
      if (ht(s.tkHeart)) o.tkHeart = s.tkHeart;
      if (s.man === true) o.man = true;
      if (s.src) o.src = { v: str(s.src.v), live: str(s.src.live), g: str(s.src.g), tok: str(s.src.tok), area: str(s.src.area) };
      f.slots.push(o);
    });
    if (str(d.srcTitle)) f.srcTitle = d.srcTitle;
    if (Array.isArray(d.alias)) f.alias = d.alias.filter(a => a && str(a.from) && str(a.to)).map(a => ({ from: a.from, to: a.to }));
    return f;
  }
  // 取り込むと、こちらだけで変えた内容が消えるか
  function conflict(mine, inc) {
    if (!mine || mine.updated === inc.updated) return false;
    if (mine.updated === inc.sync) return false;
    return !(mine.updated === mine.sync && inc.updated > mine.updated);
  }

  function tkRange(s) { return rangeOf(s.tok) || (s.after ? rangeOf(s.afterT) : null); }
  // ♥は出番（枠）ごと。枠に付いていなければ、前のしくみのグループごとの♥を使う
  function heartOf(f, s) { return s.heart != null ? s.heart : ((f.hearts && f.hearts[norm(s.g)]) || 0); }
  // 特典会の♥（付けていなければライブと同じ）
  function tkHeartOf(f, s) { return s.tkHeart != null ? s.tkHeart : heartOf(f, s); }

  // 表示する項目。level 0 = 全部（会場ごとの列）、1 = ♥1以上、2 = ♥2（ライブ＋特典会を空いた列に詰める）
  function items(f, level) {
    const out = [];
    for (const s of f.slots) {
      const r = rangeOf(s.live); if (!r) continue;
      const h = heartOf(f, s), th = tkHeartOf(f, s), vi = Math.max(0, f.venues.indexOf(s.v));
      if (!level || h >= level) out.push({ kind: 'live', s: r[0], e: r[1], slot: s, heart: h, tkHeart: th, vi });
      if (level && th >= level) { const t = tkRange(s); if (t) out.push({ kind: 'tk', s: t[0], e: t[1], slot: s, heart: th, vi }); }
    }
    out.sort((a, b) => a.s - b.s || a.e - b.e || a.vi - b.vi);
    if (!level) { out.forEach(x => { x.lane = x.vi; }); return { list: out, lanes: f.venues.length || 1 }; }
    const ends = [];
    for (const x of out) {
      let i = ends.findIndex(e => e <= x.s);
      if (i < 0) { i = ends.length; ends.push(0); }
      ends[i] = x.e; x.lane = i;
    }
    return { list: out, lanes: Math.max(1, ends.length) };
  }

  function shortStage(name) {
    let s = String(name || '').replace(/\s+/g, ' ').trim();
    s = s.replace(/\s+with\s+.*$/i, '').replace(/^(Spotify|SHIBUYA|Shibuya|渋谷|新宿|下北沢|恵比寿)\s*/i, '').trim().replace(/^O-(?=[A-Za-z])/i, '');
    if (/^club\s*asia$/i.test(s)) s = 'asia';
    if (/^duo\b/i.test(s)) s = 'duo';
    return s.replace(/ /g, '') || String(name || '').trim();
  }
  // ♥の付いた枠をテキストに（ライブ予定帳のフェスの書き方）
  function heartText(f, level) {
    const lines = [dateLabel(f.date) + ' ' + f.title];
    const ss = f.slots.filter(s => (heartOf(f, s) >= (level || 1) || (tkRange(s) && tkHeartOf(f, s) >= (level || 1))) && rangeOf(s.live)).sort((a, b) => rangeOf(a.live)[0] - rangeOf(b.live)[0]);
    for (const s of ss) {
      lines.push(s.live + '  ' + shortStage(s.v) + '  ' + s.g);
      lines.push(rangeOf(s.tok) ? '特 ' + s.tok + (s.area ? '  ' + s.area : '') : s.after ? '特 終演後' + (s.afterT ? ' ' + s.afterT : '') : '特 ????');
    }
    return lines.join('\n');
  }

  const TT = { shortStage, venueKey, sameVenue, uid, mins, hm, trange, rangeOf, norm, sameTitle, dateLabel, buildPrompt, mergeRead, tkRange, heartOf, tkHeartOf, items, heartText, editSlot, editFest, pack, unpack, conflict };
  if (typeof module !== 'undefined') module.exports = TT; else root.TT = TT;
})(typeof self !== 'undefined' ? self : this);

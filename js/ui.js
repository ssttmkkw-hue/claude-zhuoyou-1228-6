/* 吹牛大排档 · 界面：渲染、输入、对局调度 */
(function (root) {
  if (typeof document === 'undefined') return;
  const NS = root.ChuiNiu, D = NS.data, G = NS.game, A = NS.ai, T = NS.dialogue;
  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const btn = (text, cls, fn) => { const b = el('button', cls || 'btn', text); b.type = 'button'; b.onclick = fn; return b; };
  const add = (p, ...c) => { c.forEach(x => x != null && p.append(x)); return p; };
  const P = i => D.PERSONAS[S.g.seats[i].persona];
  const ava = p => el('span', 'ava p-' + p.id, p.ch);

  /* ---------- 存储 ---------- */
  const KEY = 'chuiniu-v1';
  let store = { seat: -1, diff: 'normal', speed: '1', auto: false, notes: {}, games: 0, kkGames: 0, kkWins: 0 };
  try { const x = JSON.parse(localStorage.getItem(KEY)); if (x && typeof x === 'object') store = Object.assign(store, x); } catch (e) { /* 用默认值 */ }
  if (!store.notes || typeof store.notes !== 'object') store.notes = {};
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { /* 忽略 */ } };

  /* ---------- 状态与调度：全局只有一个定时器 ---------- */
  const S = { no: 0, g: null, show: null, t: null, queue: [], info: {}, timer: 0, paused: false, hold: false, god: false, usedGod: false, gate: false, ended: false, ui: null, stick: true };
  const human = () => S.g ? S.g.seats.findIndex(x => x.human) : -1;
  const over = () => !!(S.show && S.show.phase === 'over');
  const godOn = () => S.god && (human() < 0 || over());

  function clear() { clearTimeout(S.timer); S.timer = 0; }
  function arm(ms, fn) {
    clear(); if (!S.g || S.hold || (S.paused && !fn)) return;
    const no = S.no;
    S.timer = setTimeout(() => { S.timer = 0; if (no === S.no) (fn || tick)(); }, ms);
  }
  function delayOf(e) {
    const v = +store.speed; if (!v) return 0;
    return Math.min(3500, 900 + 45 * Array.from(e.text).length) / v;
  }
  function tick() { const e = advance(); if (e) arm(delayOf(e)); }

  /* 推进一条可见事件；需要等待 kk 或已终局时返回 null */
  function advance() {
    if (!S.queue.length) {
      if (over() || S.gate) return null;
      const r = A.nextStep(S.g, S.t);
      if (!r) { showPanel(); return null; }
      if (r.action.type === 'next' && human() >= 0) { S.gate = true; showPanel(); return null; }
      apply(r.action, r);
    }
    const e = S.queue.shift(); if (!e) return null;
    display(e); return e;
  }
  function apply(action, info) {
    const from = S.g.log.length; S.g = G.applyAction(S.g, action);
    S.queue.push(...S.g.log.slice(from));
    if (info && info.reason) S.info[from + 1] = { reason: info.reason, p: info.p };
  }
  function display(e) {
    // 拆台先只亮出这句话，等翻牌那一条出现时才更新盘面
    if (e.data.ev !== 'challenge' && e.data.ev !== 'concede') S.show = S.g;
    appendEvent(e); balloon(e); renderBoard(); showPanel();
    if (e.data.ev === 'over') finish();
  }
  /* kk 的一步：立即显示，然后继续 */
  function humanAct(action, info) {
    S.ui = null; S.gate = false;
    try { apply(action, info); } catch (err) { status(err.message); showPanel(); return; }
    const e = S.queue.shift(); S.stick = true; display(e); arm(delayOf(e));
  }

  function start(cfg) {
    clear(); S.no++;
    document.querySelectorAll('dialog[open]').forEach(d => d.close());
    const seed = cfg.seed || Math.random().toString(36).slice(2, 8);
    const seats = D.SEAT_ORDER.map((p, i) => ({ persona: p, human: i === cfg.seat }));
    Object.assign(S, { seed, cfg, g: G.createGame({ seed, seats }), t: A.createTable({ seed, difficulty: cfg.diff }), info: {}, paused: false, hold: false, gate: false, ended: false, ui: null, stick: true, usedGod: false });
    if (cfg.seat >= 0) S.god = false;
    if (S.god) S.usedGod = true;
    S.show = S.g; S.queue = S.g.log.slice();
    $('home').hidden = true; $('app').hidden = false; $('stream').replaceChildren(); $('btnLatest').hidden = true;
    renderControls(); tick();
  }
  function goHome() { clear(); S.no++; S.g = S.show = null; S.queue = []; document.querySelectorAll('dialog[open]').forEach(d => d.close()); $('app').hidden = true; $('home').hidden = false; buildHome(); }

  /* ---------- 盘面 ---------- */
  function renderControls() {
    $('btnPause').textContent = S.paused ? '继续' : '暂停'; $('btnPause').setAttribute('aria-pressed', S.paused);
    $('btnPause').disabled = $('btnStep').disabled = over();
    $('speed').value = store.speed;
    const lock = human() >= 0 && !over(), v = $('btnView');
    v.textContent = godOn() ? '上帝' : '悬念'; v.setAttribute('aria-pressed', godOn()); v.disabled = lock;
    v.title = lock ? 'kk 在座时不能看上帝视角，终局后开放' : '切换悬念 / 上帝视角';
  }
  function balloon(e) {
    const b = $('balloon');
    if (e.data.ev === 'round') b.classList.remove('pop', 'fly');
    if (e.data.ev === 'result') b.classList.add(e.data.kind === 'bust' ? 'pop' : 'fly');
  }
  function status(t) { $('statusTxt').textContent = t; }
  function renderBoard() {
    const s = S.show, h = human(), god = godOn();
    const V = s.V, b = $('balloon');
    b.style.setProperty('--s', Math.min(1.25, 0.42 + V * 0.055)); b.style.setProperty('--bc', V <= 4 ? '#f2558f' : V <= 8 ? '#f0613c' : '#d92f3c');
    b.setAttribute('aria-label', '牛皮值 ' + V); $('vnum').textContent = V;
    $('roundTxt').textContent = '第 ' + s.round + '/' + s.options.rounds + ' 段'; $('topicTxt').textContent = '话题：' + D.TOPIC_NAME[s.topic];
    status(s.phase === 'over' ? '打烊了' : s.phase === 'settle' ? '酒后真言' : s.turn === h ? '轮到你了' : '等' + s.seats[s.turn].name + '开口');
    const box = $('seats'), had = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.seat : null; box.replaceChildren();
    s.seats.forEach((x, i) => {
      const p = D.PERSONAS[x.persona], q = btn('', 'seat', () => seatClick(i)); q.dataset.seat = i;
      if (s.phase === 'act' && s.turn === i) q.classList.add('turn');
      else if (s.last && s.last.seat === i && s.phase !== 'over') q.classList.add('last');
      if (x.human) q.classList.add('me');
      const ang = Math.PI / 2 + ((i - (h < 0 ? 2 : h) + 5) % 5) * Math.PI * 2 / 5;
      q.style.setProperty('--x', 50 + 39 * Math.cos(ang) + '%'); q.style.setProperty('--y', 50 + 35 * Math.sin(ang) + '%');
      add(q, ava(p), el('span', 'nm', x.name), el('span', 'caps' + (s.caps[i] < 0 ? ' neg' : ''), (s.caps[i] < 0 ? '赊账 ' : '瓶盖 ') + s.caps[i]));
      if (god) {
        const g = el('span', 'gcards'); s.hands[i].forEach(c => g.append(el('i', G.isTrue(c, s.topic) ? 't' : '', D.CARDS[c].topic === 'wild' ? '亲' : D.TOPIC_NAME[D.CARDS[c].topic][0]))); q.append(g);
      } else q.append(el('span', 'sub', '手牌 ' + s.hands[i].length + (s.toasted[i] ? '·敬过' : '')));
      q.setAttribute('aria-label', x.name + '，' + p.role + '，瓶盖 ' + s.caps[i] + '，手牌 ' + s.hands[i].length + ' 张' + (x.human ? '，点击离席' : '，点击接管'));
      box.append(q); if (had === String(i)) q.focus();
    });
    const rk = $('rank'); rk.replaceChildren();
    G.ranking(s).order.forEach(i => {
      const p = D.PERSONAS[s.seats[i].persona], st = s.stats[i], d = el('div');
      add(d, el('span', '', s.seats[i].name), el('small', '', s.seats[i].human ? '坐在' + p.name + '的位置' : p.role), el('small', '', '拆对 ' + st.callWin + '，拆错 ' + st.callLose + '，被拆穿 ' + st.busted));
      rk.append(add(el('li'), ava(p), d, el('span', 'n', s.caps[i])));
    });
    $('house').textContent = '老板' + (s.house < 0 ? '贴了 ' + -s.house : '收了 ' + s.house) + ' 枚瓶盖';
    updateNotes(); renderControls();
  }

  /* ---------- 故事流 ---------- */
  const cardEl = (c, topic, tag) => { const k = D.CARDS[c], n = el(tag || 'span', 'card'); add(n, el('b', '', k.topic === 'wild' ? '亲历' : D.TOPIC_NAME[k.topic]), el('span', '', k.topic === 'wild' ? '永远算真' : k.name)); if (topic) n.classList.add(G.isTrue(c, topic) ? 'true' : 'false'); return n; };
  const truth = (cards, topic) => { const f = cards.filter(c => !G.isTrue(c, topic)).length; return el('span', 'tag ' + (f ? 'no' : 'yes'), f ? '假 ' + f + ' 张' : '全真'); };
  const cardNames = cards => cards.map(c => D.TOPIC_NAME[D.CARDS[c].topic]).join('、');
  function findPlay(e) {
    const h = S.g.history[e.round - 1], list = h ? h.plays : S.g.plays, topic = h ? h.topic : S.g.topic;
    const p = list.find(x => x.logId === e.id); return p ? { p, topic } : null;
  }
  function storyEl(h) {
    const f = T.fullStory(h), d = el('details'); const b = el('div', 'story');
    add(b, el('b', '', f.title), el('p', '', f.body), el('p', '', f.end)); return add(d, el('summary', '', '完整段子'), b);
  }
  function eventEl(e) {
    const d = e.data, god = godOn();
    if (d.ev === 'round') { const n = el('div', 'ev round'); return add(n, el('b', '', '第 ' + e.round + ' 段：' + D.TOPIC_NAME[d.topic]), el('span', '', e.text.replace(/^.*?。/, ''))); }
    if (d.ev === 'result') {
      const n = el('div', 'ev result ' + d.kind);
      if (d.cards) add(n, add(el('div', 'cards'), ...d.cards.map(c => cardEl(c, d.topic))));
      return add(n, el('div', '', e.text));
    }
    if (d.ev === 'reveal') {
      const h = S.g.history[d.index], n = el('div', 'ev reveal'), ul = el('ul');
      h.plays.forEach(p => add(ul, add(el('li'), el('b', '', p.name), el('span', '', D.TONE_NAME[p.tone] + '，' + p.k + ' 张'), truth(p.cards, h.topic), el('span', 'dim', cardNames(p.cards)))));
      return add(n, el('h3', '', '酒后真言'), ul, el('p', '', h.ending), storyEl(h));
    }
    if (e.seat < 0) return el('div', 'ev sys', e.text);
    const p = P(e.seat), aside = e.kind === 'say', n = el('div', 'ev talk' + (aside ? ' aside' : d.ev === 'challenge' ? ' call' : ''));
    const body = el('div'), who = el('div', 'who'); who.append(el('b', '', S.g.seats[e.seat].name));
    if (d.ev === 'play') {
      add(who, el('span', 'tag', D.TONE_NAME[d.tone]), el('span', 'tag k', d.k + ' 张'));
      const f = findPlay(e);
      if (f && god) add(who, truth(f.p.cards, f.topic), el('span', '', cardNames(f.p.cards)));
      else if (f && e.seat === human()) add(who, truth(f.p.cards, f.topic), el('span', '', '仅你可见'));
      if (!d.left) who.append(el('span', 'tag no', '手牌打光'));
    }
    if (d.ev === 'toast') who.append(el('span', 'tag k', '敬一杯，牛皮 +1'));
    if (d.ev === 'challenge') who.append(el('span', 'tag call', '拆台'));
    if (d.ev === 'concede') who.append(el('span', 'tag', '认了'));
    add(body, who, el('div', 'line', '「' + e.text + '」'));
    const inf = S.info[e.id];
    if (god && inf) body.append(el('div', 'why', inf.reason));
    return add(n, ava(p), body);
  }
  const shownEvents = () => S.g.log.slice(0, S.g.log.length - S.queue.length);
  function appendEvent(e) { $('stream').append(eventEl(e)); scroll(); }
  function redraw() { $('stream').replaceChildren(...shownEvents().map(eventEl)); scroll(); }
  function scroll() { const x = $('stream'); if (S.stick) x.scrollTop = x.scrollHeight; else $('btnLatest').hidden = false; }
  let lastTop = 0;
  $('stream').addEventListener('scroll', () => {
    const x = $('stream'), end = x.scrollHeight - x.scrollTop - x.clientHeight < 40;
    if (end) { S.stick = true; $('btnLatest').hidden = true; } else if (x.scrollTop < lastTop - 2) S.stick = false;
    lastTop = x.scrollTop;
  });
  // 只有用户真的上翻才会离开底部；面板高度变化时跟随到底
  if (root.ResizeObserver) new ResizeObserver(() => { if (S.stick && S.g) $('stream').scrollTop = $('stream').scrollHeight; }).observe($('stream'));
  $('btnLatest').onclick = () => { S.stick = true; $('btnLatest').hidden = true; scroll(); };

  /* ---------- kk 的操作面板 ---------- */
  function showPanel() {
    const box = $('panel'), h = human(), s = S.show;
    $('center').classList.remove('saying');
    if (h < 0 || over()) { box.hidden = true; return; }
    box.hidden = false; box.replaceChildren();
    const mine = !S.queue.length && S.g.phase === 'act' && S.g.turn === h;
    if (!mine) S.ui = null; else if (!S.ui) S.ui = { sel: [], step: 1, tone: 'flat', lines: null, pick: 0, custom: '' };
    const u = S.ui, tip = el('div', 'tip');
    if (S.gate) {
      add(tip, el('span', '', '这一段讲完了，看看大家刚才谁在编。')); add(box, tip, btn(s.round >= s.options.rounds ? '去结账' : '下一段', 'btn hot', () => humanAct({ type: 'next' })));
      box.lastChild.style.width = '100%'; return;
    }
    if (mine && u.step === 2) return sayPanel(box, u, h);
    const legal = {}; if (mine) G.legalActions(S.g, h).forEach(a => { legal[a.type] = a; });
    add(tip, el('span', '', !mine ? (s.phase === 'act' ? '听着呢，注意口气。' : '翻牌结算中。') : legal.concede ? '对方手牌打光了：拆台，或者认了。' : !legal.challenge ? '你来吹：选 1～3 张牌。' : '选牌接着吹，或者拆台、敬酒。'));
    if (mine) tip.append(btn('替我决定', 'btn', () => { const r = A.decideFor(S.g, S.t, h); humanAct(r.action, r); }));
    else tip.append(btn('离席', 'btn', () => seatClick(h)));
    const hand = el('div', 'hand');
    s.hands[h].forEach(c => {
      const n = cardEl(c, null, mine && legal.play ? 'button' : 'span'), sel = u && u.sel.includes(c);
      if (G.isTrue(c, s.topic)) n.classList.add('real');
      if (sel) n.classList.add('sel');
      if (mine && legal.play) {
        n.type = 'button'; n.dataset.card = c; n.setAttribute('aria-pressed', !!sel);
        n.onclick = () => { if (sel) u.sel = u.sel.filter(x => x !== c); else if (u.sel.length < legal.play.max) u.sel.push(c); else return; showPanel(); const f = box.querySelector('[data-card="' + c + '"]'); if (f) f.focus(); };
      }
      hand.append(n);
    });
    add(box, tip, hand);
    if (!mine) return;
    const acts = el('div', 'acts'), b2 = (t, sub, cls, on, fn) => { const b = btn(t, 'btn ' + cls, fn); b.append(el('small', '', sub)); b.disabled = !on; return b; };
    const words = (intent) => T.line(intent, '_', '', { 目标: S.g.last ? S.g.seats[S.g.last.seat].name : '', 牛皮: S.g.V }, G.viewFor(S.g, h), h, Math.random);
    const simple = (type, intent) => () => { const o = words(intent); humanAct({ type, seat: h, text: o.text, tpl: o.tpl }); };
    const fake = u.sel.some(c => !G.isTrue(c, s.topic));
    add(acts, b2(!u.sel.length ? '接着吹' : fake ? '吹个牛' : '说真的', !legal.play ? '现在不行' : u.sel.length ? u.sel.length + ' 张，去挑台词' : '先选牌', u.sel.length ? 'hot' : '', legal.play && u.sel.length, () => { u.step = 2; u.lines = null; showPanel(); }),
      b2('拆台', legal.challenge ? '拆对赢 ' + legal.challenge.win + '，拆错赔 ' + legal.challenge.lose : '没有可拆的', '', legal.challenge, simple('challenge', 'call_gut')),
      legal.concede ? b2('认了', '对方得 ' + legal.concede.gain, '', true, simple('concede', 'concede')) : b2('敬一杯', legal.toast ? '付 1 枚，跳过' : S.g.toasted[h] ? '本段敬过了' : '现在不行', '', legal.toast, simple('toast', 'toast')));
    box.append(acts);
  }
  function sayPanel(box, u, h) {
    $('center').classList.add('saying');
    const v = G.viewFor(S.g, h), k = u.sel.length, fake = u.sel.some(c => !G.isTrue(c, S.g.topic));
    const roll = () => {
      u.lines = []; let avoid = [];
      for (let n = 0; n < 12 && u.lines.length < 3; n++) { const o = T.storyLine(v, h, k, u.tone, Math.random, avoid); if (!u.lines.some(x => x.text === o.text)) { u.lines.push(o); avoid = avoid.concat(o.clauses); } }
      u.pick = 0;
    };
    if (!u.lines) roll();
    add(box, add(el('div', 'tip'), el('span', '', '打出 ' + k + ' 张（' + cardNames(u.sel) + '），用什么口气？')));
    const tones = el('div', 'tones');
    D.TONES.forEach(t => { const b = btn(D.TONE_NAME[t], 'btn', () => { u.tone = t; u.lines = null; showPanel(); const f = box.querySelector('[data-t=' + t + ']'); if (f) f.focus(); }); b.dataset.t = t; b.setAttribute('aria-pressed', u.tone === t); tones.append(b); });
    const lines = el('div', 'lines'), mark = () => [...lines.children].forEach((b, i) => b.setAttribute('aria-pressed', !inp.value.trim() && u.pick === i));
    const inp = el('input'); inp.maxLength = 40; inp.placeholder = '或者自己写一句，最多 40 字'; inp.value = u.custom; inp.setAttribute('aria-label', '自己写一句');
    inp.oninput = () => { u.custom = inp.value; mark(); };
    u.lines.forEach((o, i) => lines.append(btn(o.text, 'btn', () => { u.pick = i; u.custom = inp.value = ''; mark(); })));
    mark();
    const go = el('div', 'go');
    add(go, btn('返回', 'btn', () => { u.step = 1; showPanel(); }), btn('换一批', 'btn', () => { u.lines = null; showPanel(); }), btn(fake ? '吹个牛' : '说真的', 'btn hot', () => {
      const c = u.custom.trim(), o = u.lines[u.pick];
      humanAct(Object.assign({ type: 'play', seat: h, cards: u.sel.slice().sort((a, b) => a - b), tone: u.tone }, c ? { text: c, custom: true, clauses: [], tpl: 'kk' } : { text: o.text, clauses: o.clauses, tpl: o.tpl }));
    }));
    add(box, tones, lines, inp, go);
  }

  /* ---------- 入座 / 离席 ---------- */
  function ask(title, text, options) {
    $('askTitle').textContent = title; $('askText').textContent = text; const b = $('askBtns'); b.replaceChildren();
    options.forEach(([t, fn, hot]) => b.append(btn(t, 'btn' + (hot ? ' hot' : ''), () => { $('dlgAsk').close(); fn && fn(); })));
    open('dlgAsk');
  }
  function sit(i, on) {
    if (!S.g || S.g.phase === 'over') return;
    S.ui = null; S.gate = false; if (on) S.god = false;
    const pending = S.queue.length;
    apply({ type: 'seat', seat: i, human: on });
    // 还有没播完的事件（如翻牌）时，只更新座位归属，不提前泄露结果
    if (pending) S.show = Object.assign({}, S.show, { seats: S.g.seats }); else { S.show = S.g; S.queue = []; }
    redraw(); renderBoard(); showPanel(); arm(200);
  }
  function seatClick(i) {
    if (S.g.phase === 'over') return;
    const n = P(i).name, h = human();
    if (h === i) return ask('离席？', n + '会坐回来，由 AI 接着打。', [['离席', () => sit(i, false), true], ['再坐会儿']]);
    ask('接管' + n + '的座位？', (S.usedGod ? '你已看过隐藏信息，这局对其他人不太公平，仍然可以接管。' : '') + (h >= 0 ? '你现在的座位会交还给 AI。' : '') + '接管后可以看到' + n + '的手牌，轮到这个座位时由你行动。', [['坐下', () => sit(i, true), true], ['不了']]);
  }

  /* ---------- 小本子 ---------- */
  function buildNotes() {
    ['notes', 'notes2'].forEach(id => {
      const box = $(id); box.replaceChildren();
      if (id === 'notes2') box.append(el('p', 'dim', '只记已经公开的事实。'));
      D.SEAT_ORDER.forEach((pid, i) => {
        const p = D.PERSONAS[pid], n = el('div', 'note'), tb = el('table'), r1 = el('tr'), r2 = el('tr');
        D.TONES.forEach(t => { r1.append(el('th', '', D.TONE_NAME[t])); const c = el('td'); c.dataset.c = i + t; r2.append(c); });
        add(tb, r1, r2); const h3 = el('h3'); const nm = el('span'); nm.dataset.n = i; add(h3, ava(p), nm);
        const inp = el('input'); inp.maxLength = 60; inp.placeholder = '手写备注'; inp.value = store.notes[pid] || ''; inp.dataset.p = pid; inp.setAttribute('aria-label', p.name + '的备注');
        inp.oninput = () => { store.notes[pid] = inp.value; save(); document.querySelectorAll('[data-p=' + pid + ']').forEach(x => { if (x !== inp) x.value = inp.value; }); };
        add(n, h3, tb, inp); box.append(n);
      });
    });
  }
  function toneStats(history) {
    const c = D.SEAT_ORDER.map(() => { const o = {}; D.TONES.forEach(t => { o[t] = [0, 0]; }); return o; });
    history.forEach(h => h.plays.forEach(p => c[p.seat][p.tone][p.cards.every(x => G.isTrue(x, h.topic)) ? 0 : 1]++)); return c;
  }
  function updateNotes() {
    const c = toneStats(S.show.history);
    document.querySelectorAll('[data-c]').forEach(td => { const [t, f] = c[+td.dataset.c[0]][td.dataset.c.slice(1)]; td.replaceChildren(el('span', 't', '真' + t), ' ', el('span', 'f', '假' + f)); });
    document.querySelectorAll('[data-n]').forEach(n => { const i = +n.dataset.n; n.textContent = S.show.seats[i].name + (S.show.seats[i].human ? '（' + P(i).name + '的位置）' : ''); });
  }

  /* ---------- 记录、帮助、终局 ---------- */
  function buildLog() {
    const b = $('logBody'); b.replaceChildren(); const god = godOn() || over();
    b.append(el('p', 'dim', '种子：' + S.seed + (god ? '。已显示每个 AI 的决策理由。' : '')));
    shownEvents().forEach(e => {
      if (e.data.ev === 'round') { b.append(el('h3', '', e.text)); return; }
      const d = e.data, n = el('div', 'logline', (e.seat >= 0 ? S.g.seats[e.seat].name + (d.ev === 'play' ? '（' + D.TONE_NAME[d.tone] + '，' + d.k + ' 张）' : d.ev === 'toast' ? '（敬酒）' : d.ev === 'challenge' ? '（拆台）' : '') + '：' : '') + e.text);
      if (god && S.info[e.id]) n.append(el('div', 'why', S.info[e.id].reason));
      b.append(n); if (d.ev === 'reveal') b.append(storyEl(S.g.history[d.index]));
    });
  }
  function leak(h) {
    const c = toneStats(S.g.history)[h], n = [0, 0]; D.TONES.forEach(t => { n[0] += c[t][0]; n[1] += c[t][1]; });
    const say = (i, w) => {
      if (!n[i]) return '你一次' + w + '都没说过。';
      if (n[i] < 5) return '你说' + w + '只有 ' + n[i] + ' 次，样本太少，看不出习惯。';
      const t = D.TONES.slice().sort((a, b) => c[b][i] - c[a][i])[0]; return '你说' + w + '时有 ' + Math.round(c[t][i] / n[i] * 100) + '% 用了' + D.TONE_NAME[t] + '（共 ' + n[i] + ' 次）。';
    };
    return [say(1, '假话'), say(0, '真话')];
  }
  function finish() {
    if (S.ended) return; S.ended = true; clear();
    const r = G.isOver(S.g), h = human(), b = $('endBody'), nm = i => S.g.seats[i].name; b.replaceChildren();
    store.games++; if (h >= 0) { store.kkGames++; if (r.winners.includes(h)) store.kkWins++; } save();
    b.append(el('h2', '', '今晚的吹牛王：' + r.winners.map(nm).join('、'))); b.append(el('p', 'dim', r.reason + '。'));
    const ol = el('ol', 'final');
    r.order.forEach(i => { const s = S.g.stats[i]; ol.append(add(el('li', r.winners.includes(i) ? 'win' : ''), ava(P(i)), el('span', '', nm(i)), el('span', '', r.scores[i] + ' 枚，拆对 ' + s.callWin + '，被拆穿 ' + s.busted))); });
    b.append(ol);
    if (h >= 0) { b.append(el('h3', '', '你的破绽')); leak(h).forEach(t => b.append(el('p', '', t))); }
    const big = S.g.history.slice().sort((x, y) => y.result.V - x.result.V)[0];
    b.append(el('h3', '', '今晚最大的牛：牛皮值 ' + big.result.V)); b.append(storyEl(big));
    $('auto1').checked = store.auto; renderControls(); $('dlgEnd').showModal(); countdown(8);
  }
  function countdown(n) {
    const on = store.auto && human() < 0 && $('dlgEnd').open; $('count').textContent = on ? n + ' 秒后开下一局' : '';
    if (!on) { clear(); return; }
    if (n <= 0) return again();
    arm(1000, () => countdown(n - 1));
  }
  const again = () => start(Object.assign({}, S.cfg, { seed: '', seat: human() }));

  $('helpBody').innerHTML = '<p>见闻牌 32 张：海里、山里、公司、灵异各 7 张，亲身经历 4 张（永远算真）。每人 20 枚瓶盖，一局 10 个段子，每段重新发 5 张牌，并定下一个话题。</p>' +
    '<h3>轮到你时，三选一</h3><ul><li><b>接着吹</b>：扣着打出 1～3 张，说它们全是本话题，可真可假。牛皮值加上张数。同时要选一种语气，所有人都会记住。</li><li><b>拆台</b>：翻开上一手的牌。</li><li><b>敬一杯</b>：付 1 枚瓶盖跳过，牛皮值加 1，每段一次。</li></ul>' +
    '<h3>结算（V 是牛皮值）</h3><ul><li>翻出假牌：吹牛的付给拆台的 V 枚。</li><li>全是真的：拆台的付给对方 V 的一半，向上取整。</li><li>有人打光手牌，下一位只能拆台或认了。认了，打光的人从老板那里得 V + ' + D.PERFECT_BONUS + ' 枚。</li></ul><p>输的人起头下一段；认了的话，由打光者的下一位起头。瓶盖可以欠成负数。</p>' +
    '<h3>怎么听出假话</h3><p>每个人说真话和说假话时，爱用的语气不一样，而且每局都会变。每段结束有“酒后真言”，公开所有打出的牌，小本子会自动记下来。AI 也在记你的。</p>' +
    '<h3>观战与入座</h3><p>点任意座位就能接管，再点自己的座位可以离席。只观战时可切到“上帝”视角，看到手牌、真假和 AI 的想法。按空格键可以暂停。</p>';

  function open(id) { clear(); S.hold = true; if (id === 'dlgLog') buildLog(); if (!$(id).open) $(id).showModal(); }
  document.querySelectorAll('[data-open]').forEach(b => { b.onclick = () => open(b.dataset.open); });
  document.querySelectorAll('[data-close]').forEach(b => { b.onclick = () => b.closest('dialog').close(); });
  ['dlgHelp', 'dlgNotes', 'dlgLog', 'dlgAsk'].forEach(id => $(id).addEventListener('close', () => { S.hold = !!document.querySelector('dialog[open]:not(#dlgEnd)'); if (S.g && !over() && !S.timer) arm(300); }));
  $('dlgEnd').addEventListener('close', () => { if (over()) { clear(); redraw(); renderBoard(); } });
  $('btnNotes').onclick = () => open('dlgNotes'); $('btnLog').onclick = () => open('dlgLog');

  const setPaused = p => { if (over()) return; S.paused = p; renderControls(); if (p) clear(); else arm(120); };
  $('btnPause').onclick = () => setPaused(!S.paused);
  $('btnStep').onclick = () => { if (over()) return; clear(); S.paused = true; renderControls(); advance(); };
  $('speed').onchange = () => { store.speed = $('speed').value; save(); if (S.timer && !over()) arm(150); };
  $('btnView').onclick = () => { if (human() >= 0 && !over()) return; S.god = !S.god; if (S.god && !over()) S.usedGod = true; redraw(); renderBoard(); };
  $('btnRestart').onclick = () => ask('重开一局？', over() ? '换副牌再来，还是重打这一局？' : '当前这局会作废。', [['换新牌重开', again, true], ['同一种子重来（' + S.seed + '）', () => start(Object.assign({}, S.cfg, { seed: S.seed, seat: human() }))], ['回到开局页', goHome], ['取消']]);
  $('btnAgain').onclick = again; $('btnReview').onclick = () => $('dlgEnd').close(); $('btnHome').onclick = goHome;
  $('auto1').onchange = () => { store.auto = $('auto1').checked; save(); countdown(8); };
  document.addEventListener('keydown', e => { if (e.code === 'Space' && S.g && !document.querySelector('dialog[open]') && !/^(BUTTON|INPUT|SELECT|SUMMARY|TEXTAREA)$/.test(e.target.tagName)) { e.preventDefault(); setPaused(!S.paused); } });

  /* ---------- 开局页 ---------- */
  function buildHome() {
    const box = $('seatPick'); box.replaceChildren();
    [-1, 0, 1, 2, 3, 4].forEach(i => {
      const l = el('label'), r = el('input'), p = D.PERSONAS[D.SEAT_ORDER[i]], t = el('span'); r.type = 'radio'; r.name = 'seat'; r.value = i; r.checked = +store.seat === i;
      add(t, i < 0 ? '我只观战' : p.name, el('small', '', i < 0 ? '看五个 AI 吹，随时可以入座' : p.role + '，' + p.quirk)); box.append(add(l, r, p ? ava(p) : null, t));
    });
    $('diff').value = store.diff; $('auto0').checked = !!store.auto; $('seed').value = '';
    $('career').textContent = store.games ? '这台设备上打过 ' + store.games + ' 局' + (store.kkGames ? '，kk 上桌 ' + store.kkGames + ' 局，当过 ' + store.kkWins + ' 次吹牛王。' : '。') : '';
  }
  $('setup').onsubmit = e => {
    e.preventDefault(); const c = document.querySelector('[name=seat]:checked');
    store.seat = c ? +c.value : -1; store.diff = $('diff').value; store.auto = $('auto0').checked; save();
    start({ seat: store.seat, diff: store.diff, seed: $('seed').value.trim() });
  };
  buildHome(); buildNotes();
  NS.ui = { state: S };
})(typeof window !== 'undefined' ? window : globalThis);

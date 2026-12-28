/* 吹牛大排档 · 界面：渲染、输入、对局调度 */
(function (root) {
  if (typeof document === 'undefined') return;
  const NS = root.ChuiNiu, D = NS.data, G = NS.game, A = NS.ai, T = NS.dialogue, B = NS.badges;
  const $ = id => document.getElementById(id);
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text != null) n.textContent = text; return n; };
  const btn = (text, cls, fn) => { const b = el('button', cls || 'btn', text); b.type = 'button'; b.onclick = fn; return b; };
  const add = (p, ...c) => { c.forEach(x => x != null && p.append(x)); return p; };
  const P = i => D.PERSONAS[S.g.seats[i].persona];
  const ava = p => el('span', 'ava p-' + p.id, p.ch);

  /* ---------- 存储 ---------- */
  const KEY = 'chuiniu-v1';
  let store = { seat: -1, diff: 'normal', speed: '1', auto: false, sound: true, notes: {}, games: 0, kkGames: 0, kkWins: 0, badges: {} };
  try { const x = JSON.parse(localStorage.getItem(KEY)); if (x && typeof x === 'object') store = Object.assign(store, x); } catch (e) { /* 用默认值 */ }
  if (!store.notes || typeof store.notes !== 'object') store.notes = {};
  if (!store.badges || typeof store.badges !== 'object') store.badges = {};
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) { /* 忽略 */ } };

  /* ---------- 续局：离开页面时存下整局，下次可以接着打 ---------- */
  const SAVE = 'chuiniu-save-v4';
  try { ['v2', 'v3'].forEach(v => localStorage.removeItem('chuiniu-save-' + v)); } catch (e) { /* 旧规则的存档接不上，清掉 */ }
  function saveGame() {
    if (!S.g) return;
    try {
      if (over() || S.g.phase === 'over') { localStorage.removeItem(SAVE); return; }
      const t = Object.assign({}, S.t); delete t.rng;
      localStorage.setItem(SAVE, JSON.stringify({ g: S.g, show: S.queue.length ? S.show : null, t, queue: S.queue.length, info: S.info, seed: S.seed, cfg: S.cfg, usedGod: S.usedGod }));
    } catch (e) { /* 存不下就算了 */ }
  }
  const dropSave = () => { try { localStorage.removeItem(SAVE); } catch (e) { /* 忽略 */ } };
  function loadSave() {
    try { const x = JSON.parse(localStorage.getItem(SAVE)); return x && x.g && x.t && x.g.seats.length === 5 && x.g.phase !== 'over' ? x : null; } catch (e) { return null; }
  }

  /* ---------- 音效：现场合成，不加载任何文件 ---------- */
  let ac = null;
  function tone(f0, f1, at, dur, vol, type) {
    const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + at; o.type = type || 'sine';
    o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur); o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + dur);
  }
  const SOUNDS = {
    play: () => tone(300, 420, 0, 0.09, 0.05), toast: () => { tone(1900, 1850, 0, 0.35, 0.05); tone(2500, 2450, 0.05, 0.4, 0.04); },
    challenge: () => { tone(180, 120, 0, 0.18, 0.12, 'triangle'); tone(180, 110, 0.2, 0.2, 0.12, 'triangle'); }, peek: () => { tone(700, 1100, 0, 0.1, 0.04); tone(1100, 700, 0.14, 0.1, 0.03); }, raise: () => { tone(110, 60, 0, 0.22, 0.2, 'triangle'); tone(1500, 1200, 0.06, 0.2, 0.03); }, follow: () => { tone(110, 60, 0, 0.18, 0.2, 'triangle'); tone(130, 60, 0.16, 0.25, 0.2, 'triangle'); }, fold: () => tone(420, 180, 0, 0.4, 0.06), bet: () => tone(900, 700, 0, 0.06, 0.05, 'triangle'),
    bust: () => { const n = ac.createBuffer(1, ac.sampleRate * 0.2, ac.sampleRate), a = n.getChannelData(0); for (let i = 0; i < a.length; i++) a[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / a.length, 4); const b = ac.createBufferSource(), g = ac.createGain(); g.gain.value = 0.25; b.buffer = n; b.connect(g); g.connect(ac.destination); b.start(); tone(500, 90, 0.05, 0.4, 0.08, 'sawtooth'); },
    solid: () => [523, 659, 784].forEach((f, i) => tone(f, f, i * 0.09, 0.25, 0.06)), over: () => [523, 659, 784, 1047].forEach((f, i) => tone(f, f, i * 0.13, 0.4, 0.07)),
    turn: () => { tone(660, 660, 0, 0.12, 0.05); tone(880, 880, 0.12, 0.18, 0.05); }
  };
  function sound(k) {
    if (!store.sound || !SOUNDS[k] || document.hidden || !+store.speed) return;
    try { const C = root.AudioContext || root.webkitAudioContext; if (!C) return; ac = ac || new C(); if (ac.state === 'suspended') ac.resume(); SOUNDS[k](); } catch (e) { /* 没有声音也能玩 */ }
  }

  /* ---------- 状态与调度：全局只有一个定时器 ---------- */
  const S = { no: 0, g: null, show: null, t: null, queue: [], info: {}, timer: 0, paused: false, hold: false, god: false, usedGod: false, gate: false, ended: false, ui: null, stick: true, delta: null, rung: 0 };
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
    if (e.kind === 'bet' || e.kind === 'peek') return 800 / v;
    if (e.data.twist) return 3500 / v;
    return Math.min(3500, 900 + 45 * Array.from(e.text).length) / v;
  }
  function tick() { const e = advance(); if (e) arm(delayOf(e)); }

  /* 推进一条可见事件；需要等待 kk 或已终局时返回 null */
  function advance() {
    // 有些行动（如“不押”）不产生事件，继续往下问
    while (!S.queue.length) {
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
    // 牌局已结算、但翻牌那一条还没播到时，盘面不能提前泄露结果
    const was = S.show.caps;
    if (S.g.phase !== 'settle' || e.data.ev === 'result' || S.show.phase === 'settle') S.show = S.g;
    else S.show = Object.assign({}, S.show, { bets: S.g.bets, caller: S.g.caller, raise: S.g.raise, turn: -1 });
    S.delta = S.show.caps.map((c, i) => c - was[i]);
    sound(e.data.ev === 'result' ? (e.data.kind === 'bust' ? 'bust' : e.data.kind === 'fold' ? '' : 'solid') : e.data.ev);
    if (e.data.ev === 'raise' || e.data.ev === 'follow') { const c = $('center').classList; c.remove('slam'); void $('center').offsetWidth; c.add('slam'); }
    appendEvent(e); balloon(e); renderBoard(); showPanel();
    if (e.data.ev === 'over') finish();
  }
  /* kk 的一步：立即显示，然后继续 */
  function humanAct(action, info) {
    S.ui = null; S.gate = false; S.paused = false;   // kk 都出手了，就别停在暂停里
    try { apply(action, info); } catch (err) { status(err.message); showPanel(); return; }
    const e = S.queue.shift(); S.stick = true;
    if (e) { display(e); arm(delayOf(e)); } else { S.show = S.g; renderBoard(); showPanel(); arm(200); }
  }

  function start(cfg) {
    clear(); dropSave(); S.no++;
    document.querySelectorAll('dialog[open]').forEach(d => d.close());
    const seed = cfg.seed || Math.random().toString(36).slice(2, 8);
    const seats = D.SEAT_ORDER.map((p, i) => ({ persona: p, human: i === cfg.seat }));
    Object.assign(S, { seed, cfg, g: G.createGame({ seed, seats }), t: A.createTable({ seed, difficulty: cfg.diff }), info: {}, paused: false, hold: false, gate: false, ended: false, ui: null, stick: true, usedGod: false, delta: null, rung: 0 });
    if (cfg.seat >= 0) S.god = false;
    if (S.god) S.usedGod = true;
    S.show = S.g; S.queue = S.g.log.slice();
    $('home').hidden = true; $('app').hidden = false; $('stream').replaceChildren(); $('btnLatest').hidden = true;
    renderControls(); tick();
  }
  function resume(x) {
    clear(); S.no++;
    const t = x.t; t.rng = () => G.nextRandom(t, 'rngState');
    Object.assign(S, { seed: x.seed, cfg: x.cfg, g: x.g, show: x.show || x.g, t, info: x.info || {}, queue: x.queue ? x.g.log.slice(-x.queue) : [], paused: false, hold: false, gate: false, ended: false, ui: null, stick: true, usedGod: !!x.usedGod, god: false, delta: null, rung: 0 });
    $('home').hidden = true; $('app').hidden = false; $('btnLatest').hidden = true; $('balloon').classList.remove('pop', 'fly');
    redraw(); renderBoard(); showPanel(); arm(600);
  }
  function goHome() { clear(); dropSave(); S.no++; S.g = S.show = null; S.queue = []; document.querySelectorAll('dialog[open]').forEach(d => d.close()); $('app').hidden = true; $('home').hidden = false; buildHome(); }

  /* ---------- 盘面 ---------- */
  function renderControls() {
    $('btnPause').textContent = S.paused ? '继续' : '暂停'; $('btnPause').setAttribute('aria-pressed', S.paused);
    $('btnPause').disabled = $('btnStep').disabled = over();
    $('speed').value = store.speed;
    const lock = human() >= 0 && !over(), v = $('btnView');
    v.textContent = godOn() ? '上帝' : '悬念'; v.setAttribute('aria-pressed', godOn()); v.disabled = lock;
    $('btnSound').textContent = store.sound ? '有声' : '静音'; $('btnSound').setAttribute('aria-pressed', store.sound);
    $('btnSit').textContent = human() < 0 ? '上桌' : '离席'; $('btnSit').disabled = over();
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
    const tw = $('twistTxt'); tw.hidden = !s.twist; if (s.twist) { tw.textContent = D.TWISTS[s.twist.id].name + (s.twist.id === 'double' ? ' ×2' : s.twist.id === 'ban' ? '：' + D.TONE_NAME[s.twist.tone] : ''); tw.title = D.TWISTS[s.twist.id].text.replace('{语气}', D.TONE_NAME[s.twist.tone] || ''); }
    status(s.phase === 'over' ? '打烊了' : s.phase === 'settle' ? '酒后真言' : s.turn < 0 ? (s.caller < 0 ? '服气了' : '马上翻牌') : s.phase === 'raise' ? (s.turn === h ? '你被拆台了！' : s.seats[s.turn].name + '嘴硬吗？') : s.phase === 'answer' ? (s.turn === h ? '硬刚还是缩？' : s.seats[s.turn].name + '敢跟吗？') : s.phase === 'bet' ? (s.turn === h ? '你押不押？' : '翻牌前押注') : s.turn === h ? '轮到你了' : '等' + s.seats[s.turn].name + '开口');
    const box = $('seats'), had = document.activeElement && document.activeElement.dataset ? document.activeElement.dataset.seat : null; box.replaceChildren();
    s.seats.forEach((x, i) => {
      const p = D.PERSONAS[x.persona], q = btn('', 'seat', () => seatClick(i)); q.dataset.seat = i;
      if (s.phase !== 'over' && s.turn === i) q.classList.add('turn');
      else if (s.last && s.last.seat === i && s.phase !== 'over') q.classList.add('last');
      if (x.human) q.classList.add('me');
      const ang = Math.PI / 2 + ((i - (h < 0 ? 2 : h) + 5) % 5) * Math.PI * 2 / 5;
      q.style.setProperty('--x', 50 + 39 * Math.cos(ang) + '%'); q.style.setProperty('--y', 50 + 35 * Math.sin(ang) + '%');
      add(q, ava(p), el('span', 'nm', x.name), el('span', 'caps' + (s.caps[i] < 0 ? ' neg' : ''), (s.caps[i] < 0 ? '赊账 ' : '瓶盖 ') + s.caps[i]));
      if (god) {
        const g = el('span', 'gcards'); s.hands[i].forEach(c => g.append(el('i', G.isTrue(c, s.topic) ? 't' : '', D.CARDS[c].topic === 'wild' ? '亲' : D.TOPIC_NAME[D.CARDS[c].topic][0]))); q.append(g);
      } else q.append(el('span', 'sub', '手牌 ' + s.hands[i].length + (s.toasted[i] ? '·敬过' : '')));
      const lp = s.phase !== 'over' && s.plays.filter(x => x.seat === i).pop(); if (lp) q.append(el('span', 'move' + (s.last && lp.logId === s.last.logId ? ' now' : ''), D.TONE_NAME[lp.tone] + ' ' + lp.k + ' 张'));
      const bet = s.phase === 'bet' && s.bets[i], dv = S.delta && S.delta[i];
      if (LIVE.includes(s.phase) && s.caller === i) q.append(el('span', 'chip call', s.raise && s.raise.answer === 'follow' ? '硬刚 ×2' : '拆台'));
      if (LIVE.includes(s.phase) && s.raise && s.raise.seat === i) q.append(el('span', 'chip call', '嘴硬'));
      if (bet) q.append(el('span', 'chip ' + (bet.side === 'fake' ? 'no' : 'yes'), bet.side === 'fake' ? '押假' : '押真'));
      if (dv) q.append(el('span', 'delta ' + (dv > 0 ? 'up' : 'down'), (dv > 0 ? '+' : '−') + Math.abs(dv)));
      q.setAttribute('aria-label', x.name + '，' + p.role + '，瓶盖 ' + s.caps[i] + '，手牌 ' + s.hands[i].length + ' 张' + (x.human ? '，点击离席' : '，点击接管'));
      box.append(q); if (had === String(i)) q.focus();
    });
    const rk = $('rank'); rk.replaceChildren();
    G.ranking(s).order.forEach(i => {
      const p = D.PERSONAS[s.seats[i].persona], st = s.stats[i], d = el('div');
      add(d, el('span', '', s.seats[i].name), el('small', '', s.seats[i].human ? '坐在' + p.name + '的位置' : p.role), el('small', '', '拆对 ' + st.callWin + '，拆错 ' + st.callLose + '，被拆穿 ' + st.busted + '，押中 ' + st.betWin));
      rk.append(add(el('li'), ava(p), d, el('span', 'n', s.caps[i])));
    });
    $('house').textContent = '老板' + (s.house < 0 ? '贴了 ' + -s.house : '收了 ' + s.house) + ' 枚瓶盖';
    updateNotes(); renderControls(); S.delta = null;
  }

  /* ---------- 故事流 ---------- */
  const cardEl = (c, topic, tag) => { const k = D.CARDS[c], n = el(tag || 'span', 'card'); add(n, el('b', '', k.topic === 'wild' ? '亲历' : D.TOPIC_NAME[k.topic]), el('span', '', k.topic === 'wild' ? '永远算真' : k.name)); if (topic) n.classList.add(G.isTrue(c, topic) ? 'true' : 'false'); return n; };
  const LIVE = ['raise', 'answer', 'bet'];   // 拆台之后、翻牌之前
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
  const nameOf = e => e.name || S.g.seats[e.seat].name;
  function eventEl(e) {
    const d = e.data, god = godOn();
    if (d.ev === 'round') { const n = el('div', 'ev round'); return add(n, el('b', '', '第 ' + e.round + ' 段：' + D.TOPIC_NAME[d.topic]), el('span', '', e.text.replace(/^.*?。/, '').replace(/【.*$/, '')), d.twist ? add(el('div', 'twist'), el('b', '', D.TWISTS[d.twist.id].name), el('span', '', d.extra)) : null); }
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
    const p = P(e.seat), aside = e.kind === 'say' || e.kind === 'bet' || e.kind === 'peek', n = el('div', 'ev talk' + (aside ? ' aside' : d.ev === 'challenge' || e.kind === 'duel' ? ' call' : ''));
    const body = el('div'), who = el('div', 'who'); who.append(el('b', '', nameOf(e)));
    if (d.ev === 'play') {
      add(who, el('span', 'tag', D.TONE_NAME[d.tone]), el('span', 'tag k', d.k + ' 张'));
      const f = findPlay(e);
      if (f && god) add(who, truth(f.p.cards, f.topic), el('span', '', cardNames(f.p.cards)));
      else if (f && (e.human || e.seat === human())) add(who, truth(f.p.cards, f.topic), el('span', '', '仅你可见'));
      if (!d.left) who.append(el('span', 'tag no', '手牌打光'));
    }
    if (d.ev === 'toast') who.append(el('span', 'tag k', '敬一杯，牛皮 +1' + (d.cost ? '' : '，老板请')));
    if (d.ev === 'peek') {
      who.append(el('span', 'tag k', '偷瞄 ' + d.targetName + '的牌'));
      const k = S.g.peeks.find(x => x.logId === e.id), t = S.g.log.slice(0, e.id).reverse().find(x => x.data.ev === 'round').data.topic;
      if (k && (god || e.human || e.seat === human())) add(who, el('span', 'tag ' + (G.isTrue(k.card, t) ? 'yes' : 'no'), '看到' + (G.isTrue(k.card, t) ? '真的' : '假的')), el('span', '', cardNames([k.card]) + (god ? '' : '，仅你可见')));
    }
    if (d.ev === 'bet') who.append(el('span', 'tag ' + (d.side === 'fake' ? 'no' : 'yes'), (d.side === 'fake' ? '押假 ' : '押真 ') + d.stake + ' 枚'));
    if (d.ev === 'challenge') who.append(el('span', 'tag call', '拆台'));
    if (e.kind === 'duel') who.append(el('span', 'tag call', { raise: '嘴硬：输赢翻倍', follow: '硬刚', fold: '缩了，付 ' + d.cost }[d.ev]));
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
  /* 刚偷瞄过：把看到的牌一直写在面板上 */
  function peekTip(h) {
    const k = S.g.peek; if (!k || k.seat !== h || S.g.phase !== 'act') return '';
    const ok = G.isTrue(k.card, S.g.topic), n = S.g.last.k - 1;
    return '你瞄到一张「' + cardNames([k.card]) + '」，是' + (ok ? '真的。另外 ' + n + ' 张还不知道。' : '假的！现在拆台稳赢。');
  }
  /* 数牌：本话题的真牌你见过几张，都是你本来就知道的 */
  function countTip(s, h) {
    const own = s.hands[h].concat(...s.plays.filter(p => p.seat === h).map(p => p.cards)), n = own.filter(c => G.isTrue(c, s.topic)).length;
    const said = s.plays.filter(p => p.seat !== h).reduce((a, p) => a + p.k, 0);
    return '真牌共 11 张：你有 ' + n + '，外面 ' + (11 - n) + (said ? '；别人号称已打 ' + said + (said > 11 - n ? '，肯定有人在编！' : '') : '');
  }
  /* 口气：把街坊传言和今晚已公开的记录放在一起，帮 kk 判断上一手 */
  function toneTip(s, h) {
    const l = s.last; if (!l || l.seat === h) return '';
    const id = s.seats[l.seat].persona, r = D.rumorOf(id), c = toneStats(s.history, s.seats)[l.seat], n = c[l.tone], nm = s.seats[l.seat].name;
    return nm + '这次用「' + D.TONE_NAME[l.tone] + '」：传言' + (l.tone === r.lie ? '说假话时爱用' : l.tone === r.real ? '说真话时爱用' : '没提过') + (n[0] + n[1] ? '，今晚公开过真 ' + n[0] + ' 假 ' + n[1] : '，今晚还没露过底') + (MOOD(flipOf(c, id)) ? '；' + MOOD(flipOf(c, id)) : '') + '。';
  }
  const flipOf = (c, id) => A.flipProb(id, { T: D.TONES.map(t => c[t][0]), F: D.TONES.map(t => c[t][1]) });
  const MOOD = q => q >= 0.6 ? '看着像反着来' : q <= 0.12 ? '和传言对得上' : '';
  function raiseTip(s) {
    const x = s.history.filter(h => h.result.raise), f = x.filter(h => h.result.fake).length;
    return x.length ? '今晚嘴硬过 ' + x.length + ' 次，' + (f ? '其中 ' + f + ' 次是虚的。' : '全是真货。') : '今晚还没人嘴硬过。';
  }
  const LABEL = { play: '接着吹', challenge: '拆台', toast: '敬一杯', concede: '认了', peek: '偷瞄', pass: '不押', raise: '嘴硬', show: '让他翻', follow: '硬刚', fold: '缩了' };
  function showPanel() {
    const box = $('panel'), h = human(), s = S.show;
    $('center').classList.remove('saying');
    if (h < 0 || over()) { box.hidden = true; return; }
    box.hidden = false; box.replaceChildren();
    const mine = !S.queue.length && S.g.turn === h;
    if (!mine) S.ui = null; else if (!S.ui) S.ui = { sel: [], step: 1, tone: G.tonesOf(S.g)[0], tip: peekTip(h), lines: null, pick: 0, custom: '' };
    const u = S.ui, tip = el('div', 'tip');
    if (mine && S.rung !== S.g.log.length) { S.rung = S.g.log.length; sound('turn'); }
    if (S.gate) {
      add(tip, el('span', '', '这一段讲完了，看看大家刚才谁在编。')); add(box, tip, btn(s.round >= s.options.rounds ? '去结账' : '下一段', 'btn hot', () => humanAct({ type: 'next' })));
      box.lastChild.style.width = '100%'; box.lastChild.dataset.key = 'W'; return;
    }
    if (mine && u.step === 2) return sayPanel(box, u, h);
    const legal = {}; if (mine) G.legalActions(S.g, h).forEach(a => { legal[a.type] = a; });
    const betting = !!legal.bet, l = S.g.last, duel = !!(legal.raise || legal.follow), bad = l ? l.cards.filter(c => !G.isTrue(c, S.g.topic)).length : 0, nm = i => S.g.seats[i].name;
    add(tip, el('span', '', legal.raise ? nm(S.g.caller) + '拆了你的台！你这手' + (bad ? '掺了 ' + bad + ' 张假的' : '全是真的') + '。要不要嘴硬，把输赢翻倍？' : legal.follow ? nm(l.seat) + '拍了桌子，要把输赢翻倍。跟不跟？' : betting ? (S.g.raise ? '硬刚上了，输赢翻倍！' : '') + S.g.seats[S.g.caller].name + '拆了' + S.g.seats[l.seat].name + '的台（' + D.TONE_NAME[l.tone] + '，' + l.k + ' 张）。翻牌前要不要押一注？' : !mine ? (s.phase === 'act' ? '听着呢，注意口气。' : LIVE.includes(s.phase) ? '有人拆台了，看他们怎么收场。' : '翻牌结算中。') : legal.concede ? '对方手牌打光了：拆台，或者认了。' : !legal.challenge ? '你来吹：选 ' + legal.play.min + '～' + legal.play.max + ' 张牌。' : (legal.play.min > 1 ? '大碗：这段每手至少 2 张。' : '选牌接着吹，或者拆台、敬酒。')));
    if (mine) {
      const b = btn('参谋', 'btn', () => { const r = A.advise(S.g, S.t, h), a = r.action; u.tip = '参谋：建议' + (a.type === 'bet' ? (a.side === 'fake' ? '押假' : '押真') : LABEL[a.type]) + '。' + r.reason; if (a.type === 'play') { u.sel = a.cards.slice(); if (r.tone) { u.tone = r.tone; u.lines = null; } } showPanel(); });
      b.dataset.key = 'H'; tip.append(b);
    }
    if (mine) tip.append(btn('替我决定', 'btn', () => { const r = A.decideFor(S.g, S.t, h); humanAct(r.action, r); }));
    else tip.append(btn('离席', 'btn', () => seatClick(h)));
    const hand = el('div', 'hand');
    s.hands[h].forEach(c => {
      const n = cardEl(c, null, mine && legal.play ? 'button' : 'span'), sel = u && u.sel.includes(c);
      if (G.isTrue(c, s.topic)) n.classList.add('real');
      if (sel) n.classList.add('sel');
      if (mine && legal.play) {
        n.type = 'button'; n.dataset.card = c; n.dataset.key = hand.children.length + 1; n.setAttribute('aria-pressed', !!sel);
        n.onclick = () => { if (sel) u.sel = u.sel.filter(x => x !== c); else if (u.sel.length < legal.play.max) u.sel.push(c); else return; showPanel(); const f = box.querySelector('[data-card="' + c + '"]'); if (f) f.focus(); };
      }
      hand.append(n);
    });
    add(box, tip, u && u.tip ? el('p', 'advice', u.tip) : null, mine && !u.tip && !betting && !duel ? el('p', 'count', countTip(S.g, h)) : null, mine && !u.tip && (legal.challenge || betting || legal.follow) ? el('p', 'count tone', toneTip(S.g, h)) : null, mine && !u.tip && duel ? el('p', 'count', raiseTip(S.g) + (legal.raise ? '嘴硬一局只有一次。' : '')) : null, hand);
    if (!mine) return;
    const acts = el('div', 'acts'), b2 = (t, sub, cls, on, fn) => { const b = btn(t, 'btn ' + cls, fn); b.append(el('small', '', sub)); b.disabled = !on; return b; };
    const key = (b, k) => { b.dataset.key = k; return b; };
    if (duel) {
      const go = (type, target) => () => { if (type === 'show') return humanAct({ type, seat: h }); const o = T.line(type, '_', '', { 目标: nm(target) }, G.viewFor(S.g, h), h, Math.random); humanAct({ type, seat: h, text: o.text, tpl: o.tpl }); };
      acts.classList.add('two');
      if (legal.raise) add(acts, key(b2('嘴硬', '跟了' + (bad ? '赔 ' + legal.raise.lose : '赢 ' + legal.raise.win) + '，缩了得 ' + legal.raise.scare, 'hot', true, go('raise', S.g.caller)), 'Y'), key(b2('让他翻', bad ? '认赔 ' + legal.show.lose : '稳赢 ' + legal.show.win, '', true, go('show')), 'X'));
      else add(acts, key(b2('硬刚', '赢 ' + legal.follow.win + ' 赔 ' + legal.follow.lose, 'hot', true, go('follow', l.seat)), 'Y'), key(b2('缩了', '付 ' + legal.fold.cost + '，不翻牌', '', true, go('fold', l.seat)), 'X'));
      box.append(acts); return;
    }
    if (betting) {
      const wager = side => () => { const o = T.line('bet_' + side, '_', '', {}, G.viewFor(S.g, h), h, Math.random); humanAct({ type: 'bet', seat: h, side, text: o.text, tpl: o.tpl }); }, n = legal.bet.stake;
      add(acts, key(b2('押真', '猜对赢 ' + n + '，猜错赔 ' + n, '', true, wager('true')), 'Z'), key(b2('押假', '猜对赢 ' + n + '，猜错赔 ' + n, '', true, wager('fake')), 'J'), key(b2('不押', '只看热闹', '', true, () => humanAct({ type: 'pass', seat: h })), 'X'));
      box.append(acts); return;
    }
    const words = (intent) => T.line(intent, '_', '', { 目标: S.g.last ? S.g.seats[S.g.last.seat].name : '', 牛皮: S.g.V }, G.viewFor(S.g, h), h, Math.random);
    const simple = (type, intent) => () => { const o = words(intent); humanAct({ type, seat: h, text: o.text, tpl: o.tpl }); };
    const fake = u.sel.some(c => !G.isTrue(c, s.topic)), few = legal.play && u.sel.length && u.sel.length < legal.play.min;
    add(acts, key(b2(!u.sel.length ? '接着吹' : fake ? '吹个牛' : '说真的', !legal.play ? '现在不行' : few ? '至少选 ' + legal.play.min + ' 张' : u.sel.length ? u.sel.length + ' 张，挑台词' : '先选牌', u.sel.length && !few ? 'hot' : '', legal.play && u.sel.length && !few, () => { u.step = 2; u.lines = null; showPanel(); }), 'W'),
      key(b2('拆台', legal.challenge ? '赢 ' + legal.challenge.win + ' 赔 ' + legal.challenge.lose : '没得拆', '', legal.challenge, simple('challenge', 'call_gut')), 'C'),
      key(legal.concede ? b2('认了', '对方得 ' + legal.concede.gain, '', true, simple('concede', 'concede')) : b2('敬一杯', legal.toast ? (legal.toast.cost ? '付 1 跳过' : '免费跳过') : S.g.toasted[h] ? '敬过了' : '现在不行', '', legal.toast, simple('toast', 'toast')), 'D'));
    // 偷瞄一局只有一次：用过或没到时候也留着位置，免得按钮跳来跳去
    if (!S.g.peeked[h]) acts.append(key(b2('偷瞄', legal.peek ? '付 ' + legal.peek.cost + ' 看一张' : '需 2 张起', '', legal.peek, simple('peek', 'peek')), 'P'));
    acts.classList.toggle('four', acts.children.length > 3); box.append(acts);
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
    const okTones = G.tonesOf(S.g);
    D.TONES.forEach((t, i) => { const b = btn(D.TONE_NAME[t], 'btn', () => { u.tone = t; u.lines = null; showPanel(); const f = box.querySelector('[data-t=' + t + ']'); if (f) f.focus(); }); b.dataset.t = t; b.setAttribute('aria-pressed', u.tone === t); b.dataset.key = i + 1; b.disabled = !okTones.includes(t); if (b.disabled) b.title = '这一段忌口'; tones.append(b); });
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
    go.children[0].dataset.key = 'X'; go.children[1].dataset.key = 'R'; go.children[2].dataset.key = 'W';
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

  // 顶栏“上桌”：不用猜座位能不能点，随时加入
  $('btnSit').onclick = () => {
    if (!S.g || S.g.phase === 'over') return;
    const h = human(); if (h >= 0) return seatClick(h);
    ask('kk 坐哪儿？', '坐下就接手这个座位的手牌和瓶盖，原来的 AI 先去旁边站着。' + (S.usedGod ? '你已看过隐藏信息，这局对其他人不太公平，仍然可以加入。' : ''),
      G.ranking(S.show).order.map((i, n) => [P(i).name + '：第 ' + (n + 1) + ' 名，瓶盖 ' + S.show.caps[i] + '，手牌 ' + S.show.hands[i].length, () => sit(i, true)]).concat([['先不坐']]));
  };
  $('btnSound').onclick = () => { store.sound = !store.sound; save(); renderControls(); sound('toast'); };

  /* ---------- 小本子 ---------- */
  function buildNotes() {
    ['notes', 'notes2'].forEach(id => {
      const box = $(id); box.replaceChildren();
      box.append(el('p', 'dim', '传言全桌都听过，但每局每人有四分之一的机会正好反着来。下面的真假只记已经公开的。'));
      D.SEAT_ORDER.forEach((pid, i) => {
        const p = D.PERSONAS[pid], n = el('div', 'note'), tb = el('table'), r1 = el('tr'), r2 = el('tr');
        D.TONES.forEach(t => { r1.append(el('th', '', D.TONE_NAME[t])); const c = el('td'); c.dataset.c = i + t; r2.append(c); });
        add(tb, r1, r2); const h3 = el('h3'); const nm = el('span'); nm.dataset.n = i; add(h3, ava(p), nm);
        const inp = el('input'); inp.maxLength = 60; inp.placeholder = '手写备注'; inp.value = store.notes[pid] || ''; inp.dataset.p = pid; inp.setAttribute('aria-label', p.name + '的备注');
        inp.oninput = () => { store.notes[pid] = inp.value; save(); document.querySelectorAll('[data-p=' + pid + ']').forEach(x => { if (x !== inp) x.value = inp.value; }); };
        const ru = el('p', 'rumor'); ru.dataset.r = i; add(n, h3, ru, tb, inp); box.append(n);
      });
    });
  }
  /* 只统计现在坐在这个位置上的人：kk 的习惯跟着 kk 走，不和原来的 AI 混在一起 */
  function toneStats(history, seats) {
    const at = p => p.human ? seats.findIndex(x => x.human) : seats[p.seat].human ? -1 : p.seat;
    const c = D.SEAT_ORDER.map(() => { const o = {}; D.TONES.forEach(t => { o[t] = [0, 0]; }); return o; });
    history.forEach(h => h.plays.forEach(p => { const i = at(p); if (i >= 0) c[i][p.tone][p.cards.every(x => G.isTrue(x, h.topic)) ? 0 : 1]++; })); return c;
  }
  function updateNotes() {
    // “酒后真言”还没播出来之前，小本子不能先写上这一段的真假
    const wait = S.queue.some(e => e.data.ev === 'reveal' && e.data.index === S.show.history.length - 1), c = toneStats(wait ? S.show.history.slice(0, -1) : S.show.history, S.show.seats);
    document.querySelectorAll('[data-r]').forEach(n => {
      const i = +n.dataset.r, id = S.show.seats[i].persona, r = D.rumorOf(id); n.hidden = S.show.seats[i].human; if (n.hidden) return;
      n.replaceChildren('传言：假话爱', el('b', 'f', D.TONE_NAME[r.lie]), '，真话爱', el('b', 't', D.TONE_NAME[r.real]), '。今晚' + (MOOD(flipOf(c[i], id)) || '还说不准') + '。');
    });
    document.querySelectorAll('[data-c]').forEach(td => { const [t, f] = c[+td.dataset.c[0]][td.dataset.c.slice(1)]; td.replaceChildren(el('span', 't', '真' + t), ' ', el('span', 'f', '假' + f)); });
    document.querySelectorAll('[data-n]').forEach(n => { const i = +n.dataset.n; n.textContent = S.show.seats[i].name + (S.show.seats[i].human ? '（' + P(i).name + '的位置）' : ''); });
  }

  /* ---------- 记录、帮助、终局 ---------- */
  function buildLog() {
    const b = $('logBody'); b.replaceChildren(); const god = godOn() || over();
    b.append(el('p', 'dim', '种子：' + S.seed + (god ? '。已显示每个 AI 的决策理由。' : '')));
    shownEvents().forEach(e => {
      if (e.data.ev === 'round') { b.append(el('h3', '', e.text)); return; }
      const d = e.data, n = el('div', 'logline', (e.seat >= 0 ? nameOf(e) + (d.ev === 'play' ? '（' + D.TONE_NAME[d.tone] + '，' + d.k + ' 张）' : d.ev === 'toast' ? '（敬酒）' : d.ev === 'challenge' ? '（拆台）' : e.kind === 'duel' ? '（' + LABEL[d.ev] + '）' : d.ev === 'peek' ? '（偷瞄）' : d.ev === 'bet' ? (d.side === 'fake' ? '（押假）' : '（押真）') : '') + '：' : '') + e.text);
      if (god && S.info[e.id]) n.append(el('div', 'why', S.info[e.id].reason));
      b.append(n); if (d.ev === 'reveal') b.append(storyEl(S.g.history[d.index]));
    });
  }
  function leak(h) {
    const c = toneStats(S.g.history, S.g.seats)[h], n = [0, 0]; D.TONES.forEach(t => { n[0] += c[t][0]; n[1] += c[t][1]; });
    const say = (i, w) => {
      if (!n[i]) return '你一次' + w + '都没说过。';
      if (n[i] < 5) return '你说' + w + '只有 ' + n[i] + ' 次，样本太少，看不出习惯。';
      const t = D.TONES.slice().sort((a, b) => c[b][i] - c[a][i])[0]; return '你说' + w + '时有 ' + Math.round(c[t][i] / n[i] * 100) + '% 用了' + D.TONE_NAME[t] + '（共 ' + n[i] + ' 次）。';
    };
    return [say(1, '假话'), say(0, '真话')];
  }
  /* 今晚的称号：每项只给最突出的一个人，并列时取瓶盖多的 */
  function awards() {
    const g = S.g, order = G.ranking(g).order, n = g.seats.map(() => ({ fake: 0, free: 0, plays: 0 }));
    g.history.forEach(h => h.plays.forEach((p, i) => {
      const f = p.cards.some(c => !G.isTrue(c, h.topic)), x = n[p.seat]; x.plays++;
      if (f) { x.fake++; if (!(/bust|fold/.test(h.result.kind) && i === h.plays.length - 1)) x.free++; }
    }));
    const best = (f, min) => { const i = order.reduce((a, b) => f(b) > f(a) ? b : a); return f(i) >= min ? i : -1; };
    return [
      ['测谎仪', best(i => g.stats[i].callWin, 2), i => '拆穿了 ' + g.stats[i].callWin + ' 手假牌'],
      ['影帝', best(i => n[i].free, 3), i => n[i].free + ' 手假牌混了过去，没人拆'],
      ['大嗓门', best(i => g.history.filter(h => h.result.kind === 'fold' && h.result.liar === i && h.result.fake).length, 1), i => '手里是假的，拍桌子把人吓缩了'],
      ['押宝高手', best(i => g.stats[i].betWin - g.stats[i].betLose, 2), i => '押中 ' + g.stats[i].betWin + ' 次，押错 ' + g.stats[i].betLose + ' 次'],
      ['冤大头', best(i => g.stats[i].callLose, 2), i => '拆错 ' + g.stats[i].callLose + ' 次，学费交足'],
      ['实在人', best(i => n[i].plays >= 5 ? 1 - n[i].fake / n[i].plays : 0, 0.8), i => n[i].plays + ' 手里只有 ' + n[i].fake + ' 手掺假']
    ].filter(x => x[1] >= 0);
  }
  const LEVEL = { easy: '新手', normal: '普通', hard: '高手' };
  function badgeList(ids, fresh) {
    return B.LIST.filter(b => !ids || ids.includes(b.id)).map(b => add(el('li', store.badges[b.id] ? 'on' : ''), el('b', '', b.name + (fresh ? '' : store.badges[b.id] > 1 ? ' ×' + store.badges[b.id] : '')), el('span', '', b.how)));
  }
  function finish() {
    if (S.ended) return; S.ended = true; clear(); dropSave();
    const r = G.isOver(S.g), h = human(), b = $('endBody'), nm = i => S.g.seats[i].name; b.replaceChildren();
    store.games++; if (h >= 0) { store.kkGames++; if (r.winners.includes(h)) store.kkWins++; }
    const got = h < 0 ? [] : B.earned(S.g, S.cfg.diff), fresh = got.filter(id => !store.badges[id]); got.forEach(id => { store.badges[id] = (store.badges[id] || 0) + 1; }); save();
    b.append(el('h2', '', '今晚的吹牛王：' + r.winners.map(nm).join('、'))); b.append(el('p', 'dim', r.reason + '。'));
    const ol = el('ol', 'final');
    r.order.forEach(i => { const s = S.g.stats[i]; ol.append(add(el('li', r.winners.includes(i) ? 'win' : ''), ava(P(i)), el('span', '', nm(i) + (S.cfg.diff === 'mix' && i !== h ? '（' + LEVEL[S.t.mem[i].difficulty] + '）' : '')), el('span', '', r.scores[i] + ' 枚，拆对 ' + s.callWin + '，被拆穿 ' + s.busted))); });
    b.append(ol);
    if (fresh.length) { b.append(el('h3', '', '新徽章')); b.append(add(el('ul', 'badges'), ...badgeList(fresh, true))); }
    if (h >= 0) { b.append(el('h3', '', '你的破绽')); leak(h).forEach(t => b.append(el('p', '', t))); }
    const odd = S.t.mem.map((m, i) => m.flipped && !S.g.seats[i].human ? nm(i) : '').filter(Boolean);
    b.append(el('h3', '', '传言准不准')); b.append(el('p', '', odd.length ? '今晚' + odd.join('、') + '正好反着来，听出来了吗？' : '今晚没人反着来，街坊说的都准。'));
    const aw = awards(); if (aw.length) { b.append(el('h3', '', '今晚的称号')); const ul = el('ul', 'awards'); aw.forEach(([t, i, f]) => ul.append(add(el('li'), el('b', '', t), el('span', '', nm(i) + '：' + f(i))))); b.append(ul); }
    const tn = B.turning(S.g); if (tn) { b.append(el('h3', '', '今晚的转折')); b.append(el('p', '', '第 ' + tn.round + ' 段，' + nm(tn.seat) + '一口气' + (tn.d > 0 ? '进账 ' : '赔掉 ') + Math.abs(tn.d) + ' 枚，' + (tn.from === tn.to ? '名次还是第 ' + tn.to : '从第 ' + tn.from + ' 名' + (tn.to < tn.from ? '冲到' : '掉到') + '第 ' + tn.to) + ' 名。')); }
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
    '<h3>轮到你时，三选一</h3><ul><li><b>接着吹</b>：扣着打出 1～3 张，说它们全是本话题，可真可假。牛皮值加上张数。同时要选一种语气，所有人都会记住。</li><li><b>拆台</b>：翻开上一手的牌。翻牌之前，没参与的三个人可以各押 2 枚瓶盖，猜真还是假，和老板结算。</li><li><b>敬一杯</b>：付 1 枚瓶盖跳过，牛皮值加 1，每段一次。</li></ul><h3>偷瞄：每局一次</h3><p>上一手打了 2 张以上时，可以付 ' + D.PEEK + ' 枚瓶盖，随机看其中一张。大家知道你看了，但不知道看到什么；看完仍然轮到你。看过再拆台，旁席就不能押注了。</p><h3>嘴硬：每局一次</h3><p>牛皮值到了 ' + D.RAISE_V + '，被拆台的人可以拍桌子，把这次输赢翻倍。拆台的人要么<b>硬刚</b>（翻牌，翻倍结算），要么<b>缩了</b>（不翻牌，付 V 的四分之一，向上取整，并起头下一段）。真货假货都能嘴硬，唬人就靠它。押注不翻倍。</p>' +
    '<h3>结算（V 是牛皮值）</h3><ul><li>翻出假牌：吹牛的付给拆台的 V 枚。</li><li>全是真的：拆台的付给对方 V 的一半，向上取整。</li><li>有人打光手牌，下一位只能拆台或认了。认了，打光的人从老板那里得 V + ' + D.PERFECT_BONUS + ' 枚。</li></ul><p>输的人起头下一段；认了的话，由打光者的下一位起头。瓶盖可以欠成负数。</p>' +
    '<h3>特别段</h3><ul><li>第 4、7 段随机一种：<b>满上</b>（牛皮值从 3 开始）、<b>老板请酒</b>（敬酒免费）、<b>忌口</b>（有一种语气不能用）、<b>大碗</b>（每手至少 2 张）。</li><li>第 10 段<b>压轴</b>：输赢和押注全部翻倍，落后也能翻盘。</li></ul>' +
    '<h3>怎么听出假话</h3><p>每个人说真话和说假话时，爱用的语气不一样。小本子上写着街坊传言，不过每局每人有四分之一的机会正好反着来，得自己听。每段结束有“酒后真言”，公开所有打出的牌，小本子会自动记下来。AI 也在记你的：不光记语气，还记你打几张牌、牛皮多大时爱编。拿不准可以点“参谋”。</p>' +
    '<h3>观战与入座</h3><p>随时点顶上的“上桌”，或者直接点任意座位就能接管；再点自己的座位可以离席。中途关掉页面，下次打开能接着打。只观战时可切到“上帝”视角，看到手牌、真假和 AI 的想法。</p>' +
    '<h3>快捷键</h3><p>空格暂停；1～5 选牌或选语气；W 接着吹 / 确认；C 拆台；D 敬酒或认了；P 偷瞄；H 参谋；押注时 Z 真、J 假、X 不押；嘴硬或硬刚按 Y，让他翻或缩了按 X；挑台词时 R 换一批、X 返回。</p>';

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

  document.addEventListener('keydown', e => {
    if (!S.g || e.ctrlKey || e.metaKey || e.altKey || e.repeat || document.querySelector('dialog[open]') || /^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) return;
    const b = $('panel').querySelector('[data-key="' + e.key.toUpperCase().replace(/[^0-9A-Z]/g, '') + '"]');
    if (b && !b.disabled && !$('panel').hidden) { e.preventDefault(); b.click(); }
  });
  root.addEventListener('pagehide', saveGame);
  document.addEventListener('visibilitychange', () => { if (document.hidden) saveGame(); });

  /* ---------- 开局页 ---------- */
  function buildHome() {
    const box = $('seatPick'); box.replaceChildren();
    [-1, 0, 1, 2, 3, 4].forEach(i => {
      const l = el('label'), r = el('input'), p = D.PERSONAS[D.SEAT_ORDER[i]], t = el('span'); r.type = 'radio'; r.name = 'seat'; r.value = i; r.checked = +store.seat === i;
      add(t, i < 0 ? '我只观战' : p.name, el('small', '', i < 0 ? '看五个 AI 吹，随时可以入座' : p.role + '，' + p.quirk)); box.append(add(l, r, p ? ava(p) : null, t));
    });
    $('diff').value = store.diff; $('auto0').checked = !!store.auto; $('seed').value = '';
    const sv = loadSave(), kk = sv && sv.g.seats.some(x => x.human); $('btnResume').hidden = !sv; if (sv) $('btnResume').textContent = '接着上一局（第 ' + sv.g.round + ' 段，' + (kk ? 'kk 在座' : '观战') + '）';
    $('career').textContent = store.games ? '这台设备上打过 ' + store.games + ' 局' + (store.kkGames ? '，kk 上桌 ' + store.kkGames + ' 局，当过 ' + store.kkWins + ' 次吹牛王。' : '。') : '';
    const n = B.LIST.filter(b => store.badges[b.id]).length; $('badgeBox').hidden = !store.games; $('badgeBox').firstElementChild.textContent = '徽章 ' + n + ' / ' + B.LIST.length; $('badges').replaceChildren(...badgeList());
  }
  $('btnResume').onclick = () => { const x = loadSave(); if (x) resume(x); else buildHome(); };
  $('setup').onsubmit = e => {
    e.preventDefault(); const c = document.querySelector('[name=seat]:checked');
    store.seat = c ? +c.value : -1; store.diff = $('diff').value; store.auto = $('auto0').checked; save();
    start({ seat: store.seat, diff: store.diff, seed: $('seed').value.trim() });
  };
  buildHome(); buildNotes();
  NS.ui = { state: S };
})(typeof window !== 'undefined' ? window : globalThis);

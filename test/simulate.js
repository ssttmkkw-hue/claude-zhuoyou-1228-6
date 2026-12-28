/* 无头测试：node test/simulate.js [局数=200] */
'use strict';
const assert = require('assert');
['data', 'dialogue', 'game', 'ai', 'badges'].forEach(f => require('../js/' + f + '.js'));
const { data: D, game: G, ai: A, dialogue: T, badges: B } = globalThis.ChuiNiu;
const GAMES = Math.max(1, +process.argv[2] || 200), MAX_STEPS = 1500;
const real = (c, topic) => G.isTrue(c, topic);
let passed = 0;
const test = (name, fn) => { fn(); passed++; console.log('  ✓ ' + name); };

/* ---------- 规则单元测试 ---------- */
// 造一个指定手牌的局面：0 号起头，话题“海里”。海里 0-6，山里 7-13，公司 14-20，灵异 21-27，亲历 28-31
function setup(hands, caps) {
  const s = JSON.parse(JSON.stringify(G.createGame({ seed: 7 })));
  const used = new Set(hands.flat()), pool = D.CARDS.map(c => c.id).filter(c => !used.has(c)).reverse();
  s.hands = [0, 1, 2, 3, 4].map(i => hands[i] ? hands[i].slice() : pool.splice(0, 5)); s.rest = pool;
  s.topic = 'sea'; s.starter = s.turn = 0; if (caps) s.caps = caps;
  return s;
}
const play = (s, seat, cards, tone) => G.applyAction(s, { type: 'play', seat, cards, tone: tone || 'flat', text: '测试' });
const step = (s, a) => G.applyAction(s, a);
// 拆台后默认没人押注，直接翻牌
const act = (s, seat, type) => { s = step(s, { type, seat }); while (s.phase === 'bet') s = step(s, { type: 'pass', seat: s.turn }); return s; };
const types = (s, i) => G.legalActions(s, i).map(a => a.type).sort().join();

console.log('规则测试');
test('32 张牌：四类各 7 张，亲身经历 4 张', () => {
  assert.equal(D.CARDS.length, 32); D.TOPICS.forEach(t => assert.equal(D.CARDS.filter(c => c.topic === t).length, 7));
});
test('首手只能接着吹；不轮到则无行动', () => {
  const s = setup([[0, 1, 2, 3, 4]]); assert.equal(types(s, 0), 'play'); assert.equal(types(s, 1), '');
  assert.throws(() => act(s, 0, 'toast'), /不能/); assert.throws(() => play(s, 1, [s.hands[1][0]]), /轮到/);
});
test('万能牌算真；⌈V/2⌉ 向上取整；拆错者起头', () => {
  let s = setup([[28, 0, 1, 7, 8]]); s = play(s, 0, [28, 0, 1]); assert.equal(s.V, 3); s = act(s, 1, 'challenge');
  assert.deepEqual(s.caps, [22, 18, 20, 20, 20]); assert.equal(s.nextStarter, 1); assert.equal(s.history[0].result.kind, 'solid');
  s = G.applyAction(s, { type: 'next' }); assert.equal(s.turn, 1); assert.equal(s.round, 2); assert.equal(s.V, 0);
});
test('混入一张假牌即为假；吹牛者全额赔付并起头', () => {
  let s = setup([[28, 0, 7, 8, 9]]); s = act(play(s, 0, [28, 0, 7]), 1, 'challenge');
  assert.deepEqual(s.caps, [17, 23, 20, 20, 20]); assert.equal(s.nextStarter, 0); assert.equal(s.history[0].result.fake, 1);
});
test('四人敬酒后回到本人：只能接着吹，不能自拆；敬酒每段一次', () => {
  let s = setup([[0, 1, 2, 3, 4]]); s = play(s, 0, [0]);
  for (let i = 1; i < 5; i++) s = act(s, i, 'toast');
  assert.equal(s.V, 5); assert.equal(s.house, 4); assert.equal(types(s, 0), 'play'); assert.throws(() => act(s, 0, 'challenge'), /不能/);
  s = play(s, 0, [1]); assert.equal(types(s, 1), 'challenge,play');
});
test('打光手牌：下家只能拆台或认了；认了得 V+奖励，打光者下一位起头', () => {
  let s = setup([[0, 1, 2, 3, 4], [5, 7, 8, 9, 10], [11, 12, 13, 14, 15], [16, 17, 18, 19, 20], [21, 22, 23, 24, 25]]);
  s = play(s, 0, [0, 1, 2]); s = play(s, 1, [5]); s = play(s, 2, [11]); s = play(s, 3, [16]); s = play(s, 4, [21]); s = play(s, 0, [3, 4]);
  assert.equal(types(s, 1), 'challenge,concede,peek'); const V = s.V; s = act(s, 1, 'concede');
  assert.equal(s.caps[0], 20 + V + D.PERFECT_BONUS); assert.equal(s.nextStarter, 1); assert.equal(s.house, -(V + D.PERFECT_BONUS));
});
test('瓶盖可以为负', () => {
  let s = setup([[7, 8, 9, 10, 11]], [1, 0, 20, 20, 20]); s = play(s, 0, [7, 8, 9]);
  assert.equal(act(s, 1, 'toast').caps[1], -1); assert.equal(act(s, 1, 'challenge').caps[0], -2);
});
test('非法出牌抛中文错误，且不改动旧状态', () => {
  const s = setup([[0, 1, 2, 3, 4]]), j = JSON.stringify(s);
  [[], [0, 1, 2, 3], [0, 0], [31]].forEach(c => assert.throws(() => play(s, 0, c), /[一-龥]/));
  assert.throws(() => play(s, 0, [0], 'shout'), /语气/); play(s, 0, [0, 1]); assert.equal(JSON.stringify(s), j);
});
test('平分依次比较拆台成功、被拆穿，再平则并列', () => {
  const s = setup([]); s.phase = 'over'; s.stats[1].callWin = 2; s.stats[3].callWin = 2; s.stats[1].busted = 1;
  assert.deepEqual(G.isOver(s).winners, [3]); s.stats[3].busted = 1; assert.deepEqual(G.isOver(s).winners, [1, 3]);
});
test('押注：只问没参与的三席；翻牌前不泄露；押中得 2、押错赔 2；庄家守恒', () => {
  let s = setup([[0, 7, 8, 9, 10]]); s = play(s, 0, [0, 7]); s = step(s, { type: 'challenge', seat: 1 });
  assert.equal(s.phase, 'bet'); assert.equal(s.turn, 2); assert.equal(types(s, 2), 'bet,pass'); assert.equal(types(s, 0), '');
  assert.equal(G.viewFor(s, 2).last.cards, undefined); assert.equal(s.history.length, 0);
  assert.throws(() => step(s, { type: 'bet', seat: 2, side: '?' }), /押/); assert.throws(() => step(s, { type: 'toast', seat: 2 }), /押/); assert.throws(() => step(s, { type: 'pass', seat: 3 }), /轮到/);
  s = step(s, { type: 'bet', seat: 2, side: 'fake' }); s = step(s, { type: 'pass', seat: 3 }); s = step(s, { type: 'bet', seat: 4, side: 'true' });
  assert.equal(s.phase, 'settle'); assert.deepEqual(s.caps, [18, 22, 22, 20, 18]); assert.equal(s.house, 0); assert.equal(s.stats[2].betWin, 1); assert.equal(s.stats[4].betLose, 1);
});
test('特别段：压轴翻倍、满上从 3 起、老板请酒、忌口', () => {
  let s = setup([[0, 7, 8, 9, 10]]); s.twist = { id: 'double' }; s.mult = 2; s = play(s, 0, [0, 7]);
  assert.deepEqual(G.legalActions(s, 1)[1], { type: 'challenge', win: 4, lose: 2 }); s = step(s, { type: 'challenge', seat: 1 }); s = step(s, { type: 'bet', seat: 2, side: 'fake' });
  s = step(s, { type: 'pass', seat: 3 }); s = step(s, { type: 'pass', seat: 4 }); assert.deepEqual(s.caps, [16, 24, 24, 20, 20]);
  s = setup([[0, 1, 2, 3, 4]]); s.twist = { id: 'free' }; s = act(play(s, 0, [0]), 1, 'toast'); assert.equal(s.caps[1], 20); assert.equal(s.V, 2);
  s = setup([[0, 1, 2, 3, 4]]); s.twist = { id: 'ban', tone: 'oath' }; assert.throws(() => play(s, 0, [0], 'oath'), /语气/); assert.equal(G.legalActions(s, 0)[0].tones.length, 4);
  const seen = new Set();
  for (let i = 0; i < 40; i++) {
    let g = G.createGame({ seed: 'tw' + i }); const t = A.createTable({ seed: i });
    while (!G.isOver(g)) { g = step(g, A.nextStep(g, t).action); if (g.twist) { seen.add(g.twist.id); assert([4, 7, 10].includes(g.round)); if (g.round === 10) assert.equal(g.mult, 2); } if (g.twist && g.twist.id === 'full') assert(g.V >= 3); if (g.twist && g.twist.id === 'ban') g.plays.forEach(p => assert.notEqual(p.tone, g.twist.tone)); }
  }
  assert.equal(seen.size, 5);
});
test('偷瞄：付 2 枚看一张，每局一次，只有自己知道；看过再拆不开盘', () => {
  let s = setup([[0, 7, 8, 9, 10]]); s = play(s, 0, [0]); assert(!types(s, 1).includes('peek')); assert.throws(() => act(s, 1, 'peek'), /不能/);
  s = setup([[0, 7, 8, 9, 10]]); s = step(play(s, 0, [0, 7]), { type: 'peek', seat: 1, text: '看一眼' });
  assert.equal(s.turn, 1); assert.equal(s.caps[1], 18); assert.equal(s.house, 2); assert(!types(s, 1).includes('peek'));
  assert([0, 7].includes(G.viewFor(s, 1).peek.card)); [0, 2, 3, 4, -1].forEach(i => { const v = G.viewFor(s, i); assert.equal(v.peek, null); assert(!('peeks' in v)); });
  const e = s.log[s.log.length - 1]; assert.equal(e.data.ev, 'peek'); assert(!('card' in e.data));
  const c = act(s, 1, 'challenge'); assert.equal(s.phase, 'act'); assert.equal(step(s, { type: 'challenge', seat: 1 }).phase, 'settle'); assert.equal(c.history[0].result.peeked, true);
  s = step(s, { type: 'toast', seat: 1 }); assert.equal(step(s, { type: 'challenge', seat: 2 }).phase, 'bet');
  s = play(s, 2, s.hands[2].slice(0, 2)); assert.equal(s.peek, null); assert(s.peeked[1]);
});
test('偷瞄看见假牌，任何难度都会拆；看见真牌会降低怀疑', () => {
  ['easy', 'normal', 'hard'].forEach(difficulty => { for (let i = 0; i < 20; i++) {
    let s = setup([[0, 7, 8, 9, 10]]); s = step(play(s, 0, [0, 7]), { type: 'peek', seat: 1 }); const t = A.createTable({ seed: i, difficulty });
    s.peek = { seat: 1, card: 7 }; assert.equal(A.decideFor(s, t, 1).action.type, 'challenge');
    const p = c => { s.peek = c == null ? null : { seat: 1, card: c }; return A.lieProb(G.viewFor(s, 1), t.mem[1], D.PERSONAS.bao).p; }; assert(p(0) < p(null)); assert.equal(p(7), 1);
  } });
});
test('大碗：每手至少 2 张，只剩 1 张时除外', () => {
  let s = setup([[0, 1, 2, 3, 4]]); s.twist = { id: 'big' }; assert.throws(() => play(s, 0, [0]), /至少打 2 张/); play(s, 0, [0, 1]);
  s.hands[0] = [0]; assert.equal(G.legalActions(s, 0)[0].min, 1); play(s, 0, [0]);
});
test('混搭：同种子同分布，高手 2、普通 2、新手 1，座位会变', () => {
  const lv = i => A.createTable({ seed: i, difficulty: 'mix' }).mem.map(m => m.difficulty), all = new Set();
  for (let i = 0; i < 20; i++) { assert.deepEqual(lv(i), lv(i)); assert.equal(lv(i).slice().sort().join(), 'easy,hard,hard,normal,normal'); all.add(lv(i).join()); } assert(all.size > 5);
});
test('kk 代打时被拆穿，不影响原来 AI 的情绪和破绽记录', () => {
  let s = setup([[7, 8, 9, 10, 11]]); s = step(s, { type: 'seat', seat: 0, human: true }); s = act(play(s, 0, [7, 8]), 1, 'challenge');
  const t = A.createTable({ seed: 1 }); A.observe(t.mem[0], G.viewFor(s, 0)); assert.equal(t.mem[0].mood, '平静'); assert.equal(t.mem[0].bustRun, 0);
  A.observe(t.mem[1], G.viewFor(s, 1)); assert.equal(t.mem[1].mood, '得意');
});
test('徽章：观战不发；只算 kk 亲自打的；转折取单段变化最大者', () => {
  let s = setup([[0, 7, 8, 9, 10]]); s.V = 11; s.options.rounds = 1; s = step(s, { type: 'seat', seat: 1, human: true });
  s = step(play(s, 0, [0, 7]), { type: 'peek', seat: 1 }); s = step(act(s, 1, 'challenge'), { type: 'next' });
  assert.deepEqual(B.earned(s, 'hard'), ['first', 'king', 'whale', 'peek', 'master']); assert.deepEqual(B.turning(s), { round: 1, seat: 0, d: -13, from: 1, to: 5 });
  s = JSON.parse(JSON.stringify(s)); s.history[0].human = -1; assert.deepEqual(B.earned(s, 'normal'), ['first', 'king']); s.seats[1].human = false; assert.deepEqual(B.earned(s, 'hard'), []);
});
test('换人不改写往事；kk 的习惯跟着 kk，不和原来的 AI 混', () => {
  let s = setup([[0, 7, 8, 9, 10]]); s = play(s, 0, [0]); s = step(s, { type: 'seat', seat: 1, human: true });
  s = play(s, 1, [s.hands[1][0]], 'oath'); s = step(s, { type: 'seat', seat: 3, human: true }); s = act(s, 2, 'challenge');
  const say = s.log.filter(e => e.data.ev === 'play'); assert.deepEqual(say.map(e => e.name), ['老秦', 'kk']); assert.equal(s.seats[1].name, '小鲍');
  const m = A.createTable({ seed: 1 }).mem[0]; A.observe(m, G.viewFor(s, 0)); const n = x => x.T.concat(x.F).reduce((a, b) => a + b);
  assert.deepEqual([0, 1, 3, 5].map(i => n(m.tone[i])), [21, 20, 20, 21]);
});
test('参谋不改动牌局、AI 记忆和随机数，且只给合法建议', () => {
  let s = G.createGame({ seed: 'adv' }), k = 0; const t = A.createTable({ seed: 'adv' });
  while (!G.isOver(s)) {
    if (s.turn >= 0) { const a = JSON.stringify([s, t]), r = A.advise(s, t, s.turn); assert.equal(JSON.stringify([s, t]), a); assert(r.reason); step(s, r.action); k++; }
    s = step(s, A.nextStep(s, t).action);
  }
  assert(k > 50);
});
test('续局：存成 JSON 再读回，后续行动完全一致', () => {
  let s = G.createGame({ seed: 'save' }), t = A.createTable({ seed: 'save' });
  for (let i = 0; i < 45; i++) s = step(s, A.nextStep(s, t).action);
  let s2 = JSON.parse(JSON.stringify(s)); const t2 = JSON.parse(JSON.stringify(t)); t2.rng = () => G.nextRandom(t2, 'rngState');
  while (!G.isOver(s)) { const a = A.nextStep(s, t).action, b = A.nextStep(s2, t2).action; assert.deepEqual(b, a); s = step(s, a); s2 = step(s2, b); }
  assert.deepEqual(s2.caps, s.caps);
});
test('公平性：调换隐藏牌，视图与 AI 决策都不变', () => {
  let checked = 0;
  for (let seed = 1; seed <= 25; seed++) {
    let s = G.createGame({ seed }); const t = A.createTable({ seed, difficulty: seed % 2 ? 'normal' : 'hard' });
    for (let n = 0; n < 60 && !G.isOver(s); n++) {
      if (s.phase === 'act' || s.phase === 'bet') {
        const me = s.turn, o = JSON.parse(JSON.stringify(s)), x = (me + 1) % 5, y = (me + 2) % 5;
        [o.hands[x], o.rest] = [o.rest.slice(0, o.hands[x].length), o.rest.slice(o.hands[x].length).concat(o.hands[x])];
        const p = o.plays.filter(q => q.seat !== me).pop();
        if (p && o.hands[y].length) { [p.cards[0], o.hands[y][0]] = [o.hands[y][0], p.cards[0]]; o.last = o.plays[o.plays.length - 1]; }
        assert.deepEqual(G.viewFor(o, me), G.viewFor(s, me)); assert.deepEqual(G.viewFor(o, -1), G.viewFor(s, -1));
        const run = st => { const m = JSON.parse(JSON.stringify(t.mem[me])), h = { r: seed * 100 + n }; return A.decide(G.viewFor(st, me), m, D.PERSONAS[st.seats[me].persona], () => G.nextRandom(h, 'r')); };
        assert.deepEqual(run(o), run(s)); checked++;
      }
      s = G.applyAction(s, A.nextStep(s, t).action);
    }
  }
  assert(checked > 300);
});
test('语料：每句长度与槽位、条数下限', () => {
  assert(T.count() >= 250);
  D.TOPICS.forEach(t => { const b = D.STORIES[t]; assert.deepEqual([b.open.length, b.bust.length, b.solid.length, b.perfect.length], [8, 8, 8, 8]); assert.equal(b.up.flat().length, 40); assert.equal(new Set(b.up.flat()).size, 40); });
  assert(T.LINES.bet_fake._.length >= 6 && T.LINES.bet_true._.length >= 6);
  ['call_gut', 'toast', 'busted', 'solid', 'concede', 'heckle'].forEach(k => D.SEAT_ORDER.forEach(p => assert(T.LINES[k][p].length >= 4)));
  Object.values(T.LINES).forEach(b => assert(b._.length >= 6));
});

/* ---------- 整局模拟 ---------- */
function simulate(seed, opt) {
  opt = opt || {};
  const seats = D.SEAT_ORDER.map((p, i) => ({ persona: p, human: i === opt.human }));
  let s = G.createGame({ seed, seats }), steps = 0; const t = A.createTable({ seed, difficulty: opt.difficulty, noLearn: opt.noLearn }), actions = [];
  const h = { r: G.hashSeed('kk' + seed) }, rng = () => G.nextRandom(h, 'r');
  while (!G.isOver(s)) {
    assert(++steps < MAX_STEPS, '步数超限 seed=' + seed);
    if (opt.swap && steps === 40) s = G.applyAction(s, { type: 'seat', seat: opt.swap, human: true });
    if (opt.swap && steps === 120 && s.seats[opt.swap].human) s = G.applyAction(s, { type: 'seat', seat: opt.swap, human: false });
    const before = s.caps.reduce((a, b) => a + b, 0) + s.house; let a;
    const r = A.nextStep(s, t);
    if (r) a = r.action;
    else {
      const seat = s.turn, legal = G.legalActions(s, seat), c = legal[Math.floor(rng() * legal.length)];
      a = { type: c.type, seat, text: c.type === 'peek' ? 'kk 掀起一角瞄了瞄' : 'kk 随便说一句' }; if (c.type === 'bet') a.side = rng() < 0.5 ? 'fake' : 'true';
      if (c.type === 'play') {
        const hand = s.hands[seat].slice(), k = c.min + Math.floor(rng() * (c.max - c.min + 1)); a.cards = [];
        while (a.cards.length < k) a.cards.push(hand.splice(Math.floor(rng() * hand.length), 1)[0]);
        a.tone = c.tones[Math.floor(rng() * c.tones.length)];
        const o = T.storyLine(G.viewFor(s, seat), seat, k, a.tone, rng); a.text = o.text; a.clauses = o.clauses; a.tpl = o.tpl;
      }
    }
    actions.push(a); s = G.applyAction(s, a);
    if (a.text) { const n = Array.from(a.text).length; assert(n >= 4 && n <= 45, '台词长度 ' + a.text); assert(!/[{}]|undefined|NaN/.test(a.text), a.text); }
    assert.equal(s.caps.reduce((x, y) => x + y, 0) + s.house, before, '瓶盖不守恒');
    if (s.phase === 'act') assert.equal(new Set([...s.hands.flat(), ...s.rest, ...s.plays.flatMap(p => p.cards)]).size, 32);
  }
  assert.equal(s.history.length, D.ROUNDS); assert(G.isOver(s).winners.length >= 1); JSON.parse(JSON.stringify(s));
  // 台词不连续重复；同一段故事不重复用句；引用语气必须属实
  const says = s.log.filter(e => e.seat >= 0 && e.text);
  says.forEach((e, i) => { if (i) assert.notEqual(e.text, says[i - 1].text); });
  s.history.forEach(q => { const c = q.plays.flatMap(p => p.clauses); assert.equal(new Set(c).size, c.length, '同段重复用句'); });
  s.log.filter(e => e.data.ev === 'challenge' && /^call_tone/.test(e.data.tpl || '')).forEach(e => {
    const n = +e.text.match(/第(\d+)段/)[1], q = s.history[n - 1], cur = s.history[e.round - 1].plays.slice(-1)[0];
    assert(q.plays.some(p => p.seat === cur.seat && p.human === cur.human && p.tone === cur.tone && !p.cards.every(c => real(c, q.topic))), '引用了不存在的往事');
  });
  return { s, actions, steps };
}

console.log('整局模拟');
const S = { act: 0, seg: 0, V: 0, win: 0, lose: 0, perfect: 0, plays: 0, fake: 0, toast: 0, wins: [0, 0, 0, 0, 0], maxSteps: 0 };
const t0 = Date.now();
for (let i = 0; i < GAMES; i++) {
  const { s, steps } = simulate(i + 1); S.maxSteps = Math.max(S.maxSteps, steps);
  S.act += s.log.filter(e => e.kind === 'action').length; S.toast += s.stats.reduce((a, x) => a + x.toasts, 0);
  s.history.forEach(h => { S.seg++; S.V += h.result.V; S[{ bust: 'win', solid: 'lose', perfect: 'perfect' }[h.result.kind]]++; h.plays.forEach(p => { S.plays++; if (!p.cards.every(c => real(c, h.topic))) S.fake++; }); });
  G.isOver(s).winners.forEach(w => S.wins[w]++);
}
const pc = x => (x * 100).toFixed(1) + '%', stat = { act: S.act / S.seg, hit: S.win / (S.win + S.lose), fake: S.fake / S.plays, wins: S.wins.map(w => w / GAMES) };
console.log('  ' + GAMES + ' 局全 AI 全部正常终局，最长 ' + S.maxSteps + ' 步，平均每局 ' + ((Date.now() - t0) / GAMES).toFixed(1) + ' ms');
console.log('  每段行动 ' + stat.act.toFixed(2) + '（目标 4～9）  平均牛皮 ' + (S.V / S.seg).toFixed(2) + '  敬酒/段 ' + (S.toast / S.seg).toFixed(2));
console.log('  拆台命中 ' + pc(stat.hit) + '（目标 35～60%）  假话率 ' + pc(stat.fake) + '（目标 20～45%）  圆满率 ' + pc(S.perfect / S.seg));
console.log('  胜率 ' + D.SEAT_ORDER.map((p, i) => D.PERSONAS[p].name + ' ' + pc(stat.wins[i])).join('  ') + '（目标 12～28%）');
if (GAMES >= 500) {
  assert(stat.act >= 4 && stat.act <= 9); assert(stat.hit >= 0.35 && stat.hit <= 0.6); assert(stat.fake >= 0.2 && stat.fake <= 0.45);
  stat.wins.forEach(w => assert(w >= 0.12 && w <= 0.28)); console.log('  ✓ 平衡目标达成');
}
['easy', 'hard'].forEach(d => { for (let i = 0; i < 20; i++) simulate(i + 9000, { difficulty: d }); });
{
  // 一个高手对四个普通：随机水平是 20%。全高手桌也不能互相读反
  let win = 0, n = 0, bust = 0, call = 0; const M = GAMES >= 500 ? 60 : 16;
  for (let i = 0; i < M; i++) for (let h = 0; h < 5; h++) {
    const seats = D.SEAT_ORDER.map((p, k) => ({ persona: p, difficulty: k === h ? 'hard' : 'normal' })); let s = G.createGame({ seed: 'lv' + i }); const t = A.createTable({ seed: 'lv' + i + h, seats });
    while (!G.isOver(s)) s = step(s, A.nextStep(s, t).action);
    const w = G.isOver(s).winners; n++; if (w.includes(h)) win += 1 / w.length;
  }
  for (let i = 0; i < M; i++) simulate('hh' + i, { difficulty: 'hard' }).s.history.forEach(h => { if (h.result.kind !== 'perfect') { call++; if (h.result.kind === 'bust') bust++; } });
  console.log('  高手对四个普通：胜率 ' + pc(win / n) + '（' + n + ' 局）；全高手桌拆台命中 ' + pc(bust / call));
  assert(win / n > 0.3, '高手不够强'); assert(bust / call > 0.25 && bust / call < 0.65, '高手桌失衡');
  passed++; console.log('  ✓ 难度梯度有效');
}
test('同种子两次模拟的行动序列完全一致', () => { for (let i = 1; i <= 10; i++) assert.deepEqual(simulate(i).actions, simulate(i).actions); });
test('kk 坐每个座位各 10 局；中途接管再离席各 5 局', () => { for (let h = 0; h < 5; h++) { for (let i = 0; i < 10; i++) simulate(500 + i, { human: h }); for (let i = 0; i < 5; i++) simulate(700 + i, { swap: h }); } });

/* 语气有效性：同一批种子，一半座位学习语气，另一半不学，再对调 */
{
  const n = Math.max(GAMES, 200), on = [0, 0], off = [0, 0];
  for (let i = 0; i < n; i++) [[0, 2, 4], [1, 3]].forEach(noLearn => {
    simulate(20000 + i, { noLearn }).s.stats.forEach((x, k) => { const b = noLearn.includes(k) ? off : on; b[0] += x.callWin; b[1] += x.callWin + x.callLose; });
  });
  const a = on[0] / on[1], b = off[0] / off[1];
  console.log('  语气学习：开启 ' + pc(a) + '，关闭 ' + pc(b) + (n < 1000 ? '（样本较少，1000 局时才作断言）' : ''));
  if (n >= 1000) { assert(a > b, '语气学习没有提高命中率'); passed++; console.log('  ✓ 语气学习有效'); }
}
console.log('全部通过（' + passed + ' 项）');

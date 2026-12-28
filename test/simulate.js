/* 无头测试：node test/simulate.js [局数=200] */
'use strict';
const assert = require('assert');
['data', 'dialogue', 'game', 'ai'].forEach(f => require('../js/' + f + '.js'));
const { data: D, game: G, ai: A, dialogue: T } = globalThis.ChuiNiu;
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
const act = (s, seat, type) => G.applyAction(s, { type, seat });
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
  assert.equal(types(s, 1), 'challenge,concede'); const V = s.V; s = act(s, 1, 'concede');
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
test('公平性：调换隐藏牌，视图与 AI 决策都不变', () => {
  let checked = 0;
  for (let seed = 1; seed <= 25; seed++) {
    let s = G.createGame({ seed }); const t = A.createTable({ seed });
    for (let n = 0; n < 60 && !G.isOver(s); n++) {
      if (s.phase === 'act') {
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
      a = { type: c.type, seat, text: 'kk 随便说一句' };
      if (c.type === 'play') {
        const hand = s.hands[seat].slice(), k = 1 + Math.floor(rng() * c.max); a.cards = [];
        while (a.cards.length < k) a.cards.push(hand.splice(Math.floor(rng() * hand.length), 1)[0]);
        a.tone = D.TONES[Math.floor(rng() * 5)];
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
    assert(q.plays.some(p => p.seat === cur.seat && p.tone === cur.tone && !p.cards.every(c => real(c, q.topic))), '引用了不存在的往事');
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

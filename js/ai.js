/* 吹牛大排档 · 本地 AI：信念、决策、人格、台面主持（不碰 DOM） */
(function (root) {
  const NS = root.ChuiNiu = root.ChuiNiu || {};
  const D = NS.data, G = NS.game, T = NS.dialogue;
  const N = 5, TEMP = { easy: 1.2, normal: 0.6, hard: 0.25 };
  /* 以下常数由 1000 局统计校准：
     WAIT 早拆的机会成本；FLOW 把难题传给下家的价值；NERVE 牛皮越大越敢硬撑；SIP 敬酒观望的价值 */
  const WAIT = 0.3, FLOW = 0.5, NERVE = 0.25, SIP = 1;
  const clamp = (x, a, b) => Math.max(a, Math.min(b, x));
  const sum = a => a.reduce((x, y) => x + y, 0);

  /* ---------- 记忆：每席一份，只由 view 更新 ---------- */
  function createMemory(seat, persona, rng, opt) {
    const jitter = a => { const b = a.map(x => x * (0.7 + 0.6 * rng())), t = sum(b); return b.map(x => x / t); };
    let own = { T: jitter(persona.T), F: jitter(persona.F) };
    if (rng() < 0.25) own = { T: own.F, F: own.T };
    opt = opt || {};
    return {
      seat, own, difficulty: opt.difficulty || 'normal', learnTone: opt.learnTone !== false,
      tone: Array.from({ length: N }, () => ({ T: [2, 2, 2, 2, 2], F: [2, 2, 2, 2, 2] })),
      lie: Array.from({ length: N }, () => ({ n: 0, lies: 0 })),
      call: Array.from({ length: N }, () => ({ exp: 0, did: 0 })),
      mood: '平静', idle: 0, seenHist: 0, seenLog: 0, bustTone: null, bustRun: 0
    };
  }

  const baseCall = (k, V) => clamp(0.1 + 0.08 * (k - 1) + 0.03 * V, 0.05, 0.9);

  function observe(mem, view) {
    for (; mem.seenLog < view.log.length; mem.seenLog++) {
      const e = view.log[mem.seenLog], d = e.data;
      if (e.kind !== 'action' || d.lastSeat < 0 || d.lastSeat === e.seat || d.ev === 'concede') continue;
      const c = mem.call[e.seat]; c.exp += baseCall(d.lastK, d.vBefore); if (d.ev === 'challenge') c.did++;
    }
    for (; mem.seenHist < view.history.length; mem.seenHist++) {
      const h = view.history[mem.seenHist], r = h.result, me = mem.seat;
      h.plays.forEach((p, i) => {
        const real = p.cards.every(c => G.isTrue(c, h.topic));
        mem.tone[p.seat][real ? 'T' : 'F'][D.TONES.indexOf(p.tone)]++;
        // 只有能证明其当时握有真牌，才算“主动说谎”的证据
        const could = h.plays.slice(i).some(q => q.seat === p.seat && q.cards.some(c => G.isTrue(c, h.topic)));
        if (could) { mem.lie[p.seat].n++; if (!real) mem.lie[p.seat].lies++; }
      });
      if (r.kind === 'bust' && r.liar === me) {
        const t = h.plays[h.plays.length - 1].tone;
        mem.bustRun = mem.bustTone === t ? mem.bustRun + 1 : 1; mem.bustTone = t;
      }
      const gap = Math.max(...h.caps) - h.caps[me];
      if (r.from === me) { mem.mood = '恼火'; mem.idle = 0; }
      else if (r.to === me) { mem.mood = '得意'; mem.idle = 0; }
      else if (++mem.idle >= 2 && (mem.mood === '恼火' || mem.mood === '得意')) mem.mood = '平静';
      if (mem.mood === '平静' && gap >= 16) mem.mood = '焦虑';
      else if (mem.mood === '焦虑' && gap < 10) mem.mood = '平静';
    }
  }

  /* 超几何分布：total 张中有 good 张真牌，抽 n 张，至少 k 张为真 */
  function atLeast(total, good, n, k) {
    const C = (a, b) => { if (b < 0 || b > a) return 0; let r = 1; for (let i = 1; i <= b; i++) r = r * (a - b + i) / i; return r; };
    let p = 0; for (let i = k; i <= Math.min(n, good); i++) p += C(good, i) * C(total - good, n - i);
    return p / C(total, n);
  }

  function myTrueCount(view) {
    const all = view.hand.slice();
    view.plays.forEach(p => { if (p.seat === view.me) all.push(...p.cards); });
    return all.filter(c => G.isTrue(c, view.topic)).length;
  }

  function lieProb(view, mem, persona) {
    const l = view.last; if (!l) return null;
    const m = myTrueCount(view), P = atLeast(27, 11 - m, l.handBefore, l.k), q = mem.lie[l.seat];
    const lieRate = (1 + q.lies) / (10 + q.n);
    const prior = clamp(1 - P * (1 - lieRate), 0.02, 0.98);
    const t = mem.tone[l.seat], i = D.TONES.indexOf(l.tone);
    let lr = 1;
    if (mem.learnTone) lr = clamp(Math.pow((t.F[i] / sum(t.F)) / (t.T[i] / sum(t.T)), persona.learn), 0.33, 3);
    const odds = prior / (1 - prior) * lr;
    return { p: odds / (1 + odds), prior, lr, m };
  }

  function softmax(cands, temp, rng) {
    const us = cands.map(c => c.u), avg = sum(us) / us.length;
    const sd = Math.sqrt(sum(us.map(u => (u - avg) ** 2)) / us.length) || 1, mx = Math.max(...us);
    const w = us.map(u => Math.exp((u - mx) / sd / temp));
    let r = rng() * sum(w);
    for (let i = 0; i < w.length; i++) if ((r -= w[i]) <= 0) return cands[i];
    return cands[cands.length - 1];
  }
  const sample = (dist, rng) => { let r = rng(); for (let i = 0; i < dist.length; i++) if ((r -= dist[i]) <= 0) return i; return dist.length - 1; };

  /* 唯一决策入口：只看 view 与自己的 memory */
  function decide(view, mem, persona, rng) {
    observe(mem, view);
    const me = view.me, V = view.V, legal = {}; view.legal.forEach(a => { legal[a.type] = a; });
    if (!view.legal.length) throw new Error('没有轮到该座位');
    const est = lieProb(view, mem, persona), cands = [], pct = x => Math.round(x * 100) + '%';

    if (legal.challenge) {
      let u = est.p * V - (1 - est.p) * Math.ceil(V / 2);
      if (mem.mood === '恼火') u += Math.abs(u) * 0.1;
      if (mem.mood === '焦虑') u -= Math.abs(u) * 0.1;
      // 牛皮还小时拆台等于放弃“养肥再拆”的机会；人格门槛也随牛皮变大才完全生效
      u -= WAIT * Math.max(0, 7 - V) + persona.threshold * Math.min(1, V / 7);
      cands.push({ type: 'challenge', u });
    }
    if (legal.toast) cands.push({ type: 'toast', u: -1 - 0.08 * V + persona.toast + SIP });
    if (legal.concede) cands.push({ type: 'concede', u: -(V + view.bonus) / 4 });
    if (legal.play) {
      const good = view.hand.filter(c => G.isTrue(c, view.topic)), bad = view.hand.filter(c => !G.isTrue(c, view.topic));
      const nxt = mem.call[(me + 1) % N], adj = clamp((nxt.did + 3) / (nxt.exp + 3), 0.5, 1.8);
      const wantLie = good.length > 0 && bad.length > 0 && rng() < persona.lie * (mem.mood === '焦虑' ? 1.15 : 1);
      for (let k = 1; k <= legal.play.max; k++) for (let f = 0; f <= k; f++) {
        const t = k - f; if (t > good.length || f > bad.length) continue;
        const left = view.hand.length - k, v = V + k;
        let c = clamp(baseCall(k, v) * adj, 0.05, 0.9); if (!left) c = Math.max(c, 0.7);
        let u = f ? -c * v : c * Math.ceil(v / 2);
        u += left ? 0.6 * Math.min(2, good.length - t) + (left <= 2 ? 0.05 * v : 0) : (1 - c) * (v + view.bonus);
        u += FLOW + (f ? NERVE * v : 0);
        if (good.length && bad.length && (f > 0) !== wantLie) u -= 4;   // 说谎冲动由人格决定
        cands.push({ type: 'play', u, k, f, c, good, bad });
      }
    }
    const ch = softmax(cands, TEMP[mem.difficulty] || 0.6, rng);
    let action = { type: ch.type, seat: me }, reason, o, bluff = false;

    if (ch.type === 'play') {
      const take = (a, n) => { const b = a.slice(), r = []; while (r.length < n) r.push(b.splice(Math.floor(rng() * b.length), 1)[0]); return r; };
      const lying = ch.f > 0; let dist = lying ? mem.own.F : mem.own.T, mask = false;
      if (mem.difficulty === 'hard' && mem.bustRun >= 2 && rng() < 0.3) { dist = lying ? mem.own.T : mem.own.F; mask = true; }
      const tone = D.TONES[sample(dist, rng)];
      o = T.storyLine(view, me, ch.k, tone, rng);
      Object.assign(action, { cards: take(ch.good, ch.k - ch.f).concat(take(ch.bad, ch.f)).sort((a, b) => a - b), tone, clauses: o.clauses });
      reason = (lying ? (ch.good.length ? '手里有真牌，但故意' : '没有真牌，只好') + '掺 ' + ch.f + ' 张假的' : '老实打出 ' + ch.k + ' 张真牌') +
        '，估计下家有 ' + pct(ch.c) + ' 会拆' + (mask ? '；最近语气总被识破，这次反着来' : '') + '。';
    } else {
      const l = view.last, target = view.seats[l.seat].name, slots = { 目标: target, 牛皮: V, 张数: T.cn(l.k) };
      let intent = ch.type;
      if (ch.type === 'challenge') {
        // 引用语气必须对应真实的已公开记录
        const past = []; view.history.forEach(h => h.plays.forEach(p => { if (p.seat === l.seat && p.tone === l.tone && !p.cards.every(c => G.isTrue(c, h.topic))) past.push(h.round); }));
        if (est.lr > 1.05 && past.length) { intent = 'call_tone'; slots.段 = past[past.length - 1]; slots.语气 = D.TONE_NAME[l.tone]; }
        else if (est.m >= 2 && est.m + l.k >= 4) {
          intent = 'call_count'; let say = est.m;
          if (rng() < persona.lie && say < 5) { say++; bluff = true; }
          slots.数字 = T.cn(say);
        } else if (legal.concede) intent = 'call_empty';
        else intent = V >= 8 && rng() < 0.5 ? 'call_big' : 'call_gut';
        reason = '估计这手有 ' + pct(est.p) + ' 是假的（牌面 ' + pct(est.prior) + '，语气' + (est.lr > 1.05 ? '更可疑' : est.lr < 0.95 ? '偏老实' : '看不出') + '），拆对赢 ' + V + '，拆错赔 ' + Math.ceil(V / 2) + (bluff ? '；报的手牌数是虚张声势' : '') + '。';
      } else if (ch.type === 'toast') reason = '估计上一手 ' + pct(est.p) + ' 是假的，拿不准，花 1 枚瓶盖躲一轮。';
      else reason = '估计只有 ' + pct(est.p) + ' 是假的，拆台不划算，认了。';
      o = T.line(intent, persona.id, mem.mood, slots, view, me, rng);
    }
    action.text = o.text; action.tpl = o.tpl;
    return { action, say: o.text, reason, p: est ? est.p : null, bluff };
  }

  /* ---------- 台面主持：替所有 AI 座位推进对局，UI 与测试共用 ---------- */
  function createTable(opt) {
    opt = opt || {};
    const t = { rngState: G.hashSeed('ai:' + opt.seed), handled: 0, queue: [] };
    t.rng = () => G.nextRandom(t, 'rngState');
    t.mem = D.SEAT_ORDER.map((p, i) => createMemory(i, D.PERSONAS[(opt.seats && opt.seats[i].persona) || p], t.rng, { difficulty: opt.difficulty, learnTone: !(opt.noLearn && opt.noLearn.includes(i)) }));
    return t;
  }
  const personaOf = (s, i) => D.PERSONAS[s.seats[i].persona];

  function speak(s, t, seat, intent, slots) {
    const v = G.viewFor(s, seat); observe(t.mem[seat], v);
    const o = T.line(intent, s.seats[seat].persona, t.mem[seat].mood, slots, v, seat, t.rng);
    return { action: { type: 'say', seat, text: o.text, tpl: o.tpl, intent } };
  }

  /* 返回下一步 {action, reason?, p?}；轮到 kk 时返回 null */
  function nextStep(s, t) {
    if (s.phase === 'over') return null;
    const e = s.log[s.log.length - 1], nm = i => s.seats[i].name;
    if (e.id > t.handled && e.data.ev !== 'say') {
      t.handled = e.id; t.queue = [];
      const bigger = D.NUMS[D.NUMS.indexOf(s.story.num) + 1] || '五十';
      if (e.data.ev === 'reveal') {
        const r = s.history[s.history.length - 1].result;
        if (r.kind === 'bust') t.queue.push([r.liar, 'busted', { 更大: bigger }]);
        if (r.kind === 'solid') t.queue.push([r.liar, 'solid', {}]);
        if (r.kind !== 'perfect' && t.rng() < 0.4) t.queue.push([r.caller, r.kind === 'bust' ? 'right' : 'wrong', { 目标: nm(r.liar) }]);
      } else if (e.kind === 'action' && s.phase === 'act' && t.rng() < 0.25) {
        const others = [0, 1, 2, 3, 4].filter(i => i !== e.seat && i !== s.turn);
        t.queue.push([others[Math.floor(t.rng() * others.length)], 'heckle', { 目标: nm(e.seat) }]);
      }
    }
    while (t.queue.length) { const q = t.queue.shift(); if (!s.seats[q[0]].human) return speak(s, t, q[0], q[1], q[2]); }
    if (s.phase === 'settle') return { action: { type: 'next' } };
    if (s.seats[s.turn].human) return null;
    return decideFor(s, t, s.turn);
  }
  const decideFor = (s, t, seat) => decide(G.viewFor(s, seat), t.mem[seat], personaOf(s, seat), t.rng);

  NS.ai = { decide, createMemory, observe, lieProb, atLeast, createTable, nextStep, decideFor };
})(typeof window !== 'undefined' ? window : globalThis);

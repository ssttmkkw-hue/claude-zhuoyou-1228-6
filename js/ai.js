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

  const ALL = 6, bucket = v => Math.min(3, Math.floor(v / 3));
  /* 习惯跟着人走：0～4 是各席的 AI，5 是 kk（不管坐在哪儿） */
  const KK = 5, who = (view, i) => view.seats[i].human ? KK : i, whoPlay = p => p.human ? KK : p.seat;

  /* ---------- 记忆：每席一份，只由 view 更新 ---------- */
  function createMemory(seat, persona, rng, opt) {
    const jitter = a => { const b = a.map(x => x * (0.7 + 0.6 * rng())), t = sum(b); return b.map(x => x / t); };
    let own = { T: jitter(persona.T), F: jitter(persona.F) };
    const flipped = rng() < D.FLIP; if (flipped) own = { T: own.F, F: own.T };
    opt = opt || {};
    return {
      seat, own, flipped, difficulty: opt.difficulty || 'normal', learnTone: opt.learnTone !== false,
      tone: Array.from({ length: N + 1 }, () => ({ T: [2, 2, 2, 2, 2], F: [2, 2, 2, 2, 2] })),
      lie: Array.from({ length: N + 1 }, () => ({ n: 0, lies: 0 })),
      call: Array.from({ length: N + 1 }, () => ({ exp: 0, did: 0 })),
      peers: opt.peers || [], mix: !!opt.mix, rumor: opt.rumor || [], raise: { T: 0, F: 0 }, answer: { n: 0, fold: 0 },
      // 下注习惯：谁打几张时（0～3）、牛皮多大时（4～7）爱说谎，末位是全桌合计；以及全桌对几张牌爱拆
      size: Array.from({ length: N + 2 }, () => Array.from({ length: 8 }, () => ({ n: 0, lies: 0, exp: 0 }))),
      callSize: [0, 1, 2, 3].map(() => ({ exp: 0, did: 0 })),
      mood: '平静', idle: 0, seenHist: 0, seenLog: 0, bustTone: null, bustRun: 0
    };
  }

  const baseCall = (k, V) => clamp(0.1 + 0.08 * (k - 1) + 0.03 * V, 0.05, 0.9);

  function observe(mem, view) {
    for (; mem.seenLog < view.log.length; mem.seenLog++) {
      const e = view.log[mem.seenLog], d = e.data;
      if (e.kind !== 'action' || d.lastSeat < 0 || d.lastSeat === e.seat || d.ev === 'concede') continue;
      const c = mem.call[e.human ? KK : e.seat]; const z = mem.callSize[d.lastK], x = baseCall(d.lastK, d.vBefore);
      c.exp += x; z.exp += x; if (d.ev === 'challenge') { c.did++; z.did++; }
    }
    for (; mem.seenHist < view.history.length; mem.seenHist++) {
      const h = view.history[mem.seenHist], r = h.result, me = h.human === mem.seat ? -2 : mem.seat;   // kk 代打的输赢不算在自己头上
      h.plays.forEach((p, i) => {
        const real = p.cards.every(c => G.isTrue(c, h.topic));
        mem.tone[whoPlay(p)][real ? 'T' : 'F'][D.TONES.indexOf(p.tone)]++;
        const guess = 1 - atLeast(32, 11, p.handBefore, p.k) * 0.88;
        [whoPlay(p), ALL].forEach(w => [p.k, 4 + bucket(p.vBefore)].forEach(x => { const z = mem.size[w][x]; z.n++; z.exp += guess; if (!real) z.lies++; }));
        // 只有能证明其当时握有真牌，才算“主动说谎”的证据
        const could = h.plays.slice(i).some(q => q.seat === p.seat && q.cards.some(c => G.isTrue(c, h.topic)));
        if (could) { const q = mem.lie[whoPlay(p)]; q.n++; if (!real) q.lies++; }
      });
      if (r.raise) { mem.raise[r.fake ? 'F' : 'T']++; mem.answer.n++; if (r.raise === 'fold') mem.answer.fold++; }
      if (r.kind === 'bust' && r.liar === me) {
        const t = h.plays[h.plays.length - 1].tone;
        mem.bustRun = mem.bustTone === t ? mem.bustRun + 1 : 1; mem.bustTone = t;
      }
      const gap = Math.max(...h.caps) - h.caps[mem.seat];
      if (r.from === me) { mem.mood = '恼火'; mem.idle = 0; }
      else if (r.to === me) { mem.mood = '得意'; mem.idle = 0; }
      else if (++mem.idle >= 2 && (mem.mood === '恼火' || mem.mood === '得意')) mem.mood = '平静';
      if (mem.mood === '平静' && gap >= 16) mem.mood = '焦虑';
      else if (mem.mood === '焦虑' && gap < 10) mem.mood = '平静';
    }
  }

  /* 街坊传言 + 今晚的公开记录：先估这个人今晚是不是反着来，再得出说真 / 说假时各语气的比例。
     counts 为 {T:[5],F:[5]}；没有传言的人（kk，或听不懂传言的新手）只看记录 */
  const RUMOR = 10, SURE = 0.8;
  function flipProb(personaId, counts) {
    const p = D.PERSONAS[personaId]; let g = Math.log(D.FLIP / (1 - D.FLIP));
    counts.T.forEach((n, i) => { g += SURE * n * Math.log(p.F[i] / p.T[i]); }); counts.F.forEach((n, i) => { g += SURE * n * Math.log(p.T[i] / p.F[i]); });
    return 1 / (1 + Math.exp(-g));
  }
  /* 高手会避开自己已经露馅的语气，所以高手听高手，语气只信一小部分 */
  const PEERTONE = 0.2, isPeer = (mem, w) => mem.difficulty === 'hard' && mem.peers[w] === 'hard';
  function toneModel(mem, w) {
    const t = mem.tone[w], id = w === KK ? null : mem.rumor[w], norm = a => { const s = sum(a); return a.map(x => x / s); };
    if (!id) return { T: norm(t.T), F: norm(t.F) };
    const c = { T: t.T.map(x => x - 2), F: t.F.map(x => x - 2) }, q = flipProb(id, c), p = D.PERSONAS[id];
    const mix = (a, b, n) => norm(a.map((x, i) => RUMOR * ((1 - q) * x + q * b[i]) / 100 + n[i]));
    return { T: mix(p.T, p.F, c.T), F: mix(p.F, p.T, c.F) };
  }

  /* 超几何分布：total 张中有 good 张真牌，抽 n 张，至少 k 张为真 */
  function atLeast(total, good, n, k) {
    const C = (a, b) => { if (b < 0 || b > a) return 0; let r = 1; for (let i = 1; i <= b; i++) r = r * (a - b + i) / i; return r; };
    let p = 0; for (let i = k; i <= Math.min(n, good); i++) p += C(good, i) * C(total - good, n - i);
    return p / C(total, n);
  }

  /* 下注证据：按公开记录，这个人（和全桌）在这个张数、这个牛皮大小时说谎的胜算，是牌面推算的多少倍。
     高手之间互相知道套路：牛皮小时垫假牌，牛皮大了才亮真货，所以对高手另有起点 */
  const PEER = [[1, 3.4, 1.5, 0.45], [1, 0.95, 0.42, 0.12], [1, 0.6, 0.28, 0.1], [1, 0.5, 0.2, 0.08]];
  /* 打几张不是随机的：手里真牌多的人才爱一次打三张，所以张数越多，实际比牌面推算的老实。
     PICK 对新手和普通，BLEND 对混搭桌（不知道谁是高手）；行是牛皮大小四档，列是张数，都由统计校准 */
  const PICK = [[1, 0.8, 0.63, 0.43], [1, 1.3, 0.42, 0.21], [1, 1.9, 0.5, 0.17], [1, 1.5, 0.5, 0.33]], BLEND = [[1, 2, 1.2, 0.5], [1, 1.3, 0.55, 0.2], [1, 1.1, 0.4, 0.14], [1, 1, 0.27, 0.2]], EVID = 0.7;
  function sizeOdds(mem, w, k, v) {
    const f = (z, c) => ((z.lies + c) / (z.n - z.lies + c)) / ((z.exp + c) / (z.n - z.exp + c)), b = bucket(v);
    const peer = isPeer(mem, w), base = (peer ? PEER : mem.mix ? BLEND : PICK)[b][k], c = peer ? 8 : 3;
    return clamp(base * Math.sqrt(f(mem.size[ALL][k], c) * f(mem.size[w][k], c)) * Math.sqrt(f(mem.size[ALL][4 + b], c) * f(mem.size[w][4 + b], c)), 0.03, 8);
  }

  function myTrueCount(view) {
    const all = view.hand.slice();
    view.plays.forEach(p => { if (p.seat === view.me) all.push(...p.cards); });
    return all.filter(c => G.isTrue(c, view.topic)).length;
  }

  function lieProb(view, mem, persona) {
    const l = view.last; if (!l) return null;
    const m = myTrueCount(view), P = atLeast(27, 11 - m, l.handBefore, l.k), q = mem.lie[who(view, l.seat)];
    const lieRate = (1 + q.lies) / (10 + q.n);
    const prior = clamp(1 - P * (1 - lieRate), 0.02, 0.98);
    const t = toneModel(mem, who(view, l.seat)), i = D.TONES.indexOf(l.tone);
    let lr = 1;
    if (mem.learnTone) lr = clamp(Math.pow(t.F[i] / t.T[i], persona.learn * EVID * (isPeer(mem, who(view, l.seat)) ? PEERTONE : 1)), 0.33, 3);
    const size = mem.difficulty === 'easy' ? 1 : sizeOdds(mem, who(view, l.seat), l.k, l.vBefore);
    let odds = prior / (1 - prior) * lr * size;
    // 偷瞄过：看到假的就是铁证；看到真的，按“掺了假却恰好翻到真”的可能性打折
    const seen = view.peek ? (G.isTrue(view.peek.card, view.topic) ? 'true' : 'fake') : null;
    if (seen === 'fake') return { p: 1, prior, lr, size, m, seen };
    if (seen) odds *= l.k === 2 ? 0.4 : 0.45;
    return { p: odds / (1 + odds), prior, lr, size, m, seen };
  }

  /* ---------- 高手：抽样可能的牌局，再把每个候选行动往下推演 ----------
     只用公开信息、自己的手牌和自己的记忆。牌只分“真 / 假”两种，所以很快。 */
  const WORLDS = 240, TRUST = 0.8, MIX = 0.5, SAVE = 1, HIDE = 0.6, CALLER = 1, memo = {};   // SAVE 留着偷瞄机会的价值；HIDE 避开自己已暴露语气的力度
  const chance = (good, n, k) => { const key = good * 100 + n * 10 + k; return memo[key] != null ? memo[key] : (memo[key] = atLeast(27, good, n, k)); };
  const lieRateOf = (mem, w) => (1 + mem.lie[w].lies) / (10 + mem.lie[w].n);

  function sampleWorlds(view, mem, rng, count) {
    const me = view.me, m = myTrueCount(view), ids = [0, 1, 2, 3, 4].map(i => who(view, i)), out = [];
    const like = ids.map(w => { return toneModel(mem, w); });
    const trust = ids.map(w => TRUST * (isPeer(mem, w) ? PEERTONE : 1));
    const mine = view.hand.filter(c => G.isTrue(c, view.topic)).length;
    const size = view.plays.map(p => p.seat === me ? 1 : sizeOdds(mem, ids[p.seat], p.k, p.vBefore));
    for (let n = 0; n < count; n++) {
      let good = 11 - m, total = 27, w = 1, fake = false, bad = 0;
      const t = [0, 0, 0, 0, 0], b = [0, 0, 0, 0, 0], all = [0, 0, 0, 0, 0];
      for (let i = 0; i < N; i++) if (i !== me) for (let j = 0; j < D.HAND; j++) { if (rng() * total < good) { good--; t[i]++; } else b[i]++; total--; }
      for (let i = 0; i < N; i++) all[i] = t[i];
      t[me] = mine; b[me] = view.hand.length - mine; all[me] = m;
      for (let j = 0; j < view.plays.length; j++) {
        const p = view.plays[j], i = p.seat; if (i === me) continue;
        const lo = Math.max(1, p.k - t[i]), hi = Math.min(p.k, b[i]);
        const lie = hi > 0 && (t[i] < p.k || rng() < lieRateOf(mem, ids[i]));
        const f = lie ? lo + Math.floor(rng() * (hi - lo + 1)) : 0;
        if (mem.learnTone) w *= Math.pow(like[i][lie ? 'F' : 'T'][D.TONES.indexOf(p.tone)] * 5, trust[i]);
        if (lie) w *= size[j];
        t[i] -= p.k - f; b[i] -= f; fake = lie; bad = f;
      }
      const share = view.last ? bad / view.last.k : 0;   // 上一手里假牌占几成，也就是随手翻一张翻到假牌的概率
      if (view.peek && view.last.seat !== me) w *= G.isTrue(view.peek.card, view.topic) ? 1 - share : share;
      out.push({ w, t, b, all, fake, share });
    }
    return out;
  }

  /* 从世界 wd 出发执行 cand，按“普通玩家”的打法推到翻牌，返回各席瓶盖变化 */
  function rollout(view, mem, wd, cand, ids, rng, d, odds) {
    const me = view.me, mult = view.mult || 1, least = view.twist && view.twist.id === 'big' ? 2 : 1, t = wd.t.slice(), b = wd.b.slice(), sip = view.toasted.slice();
    let V = view.V, turn = me, last = view.last ? { seat: view.last.seat, k: view.last.k, hb: view.last.handBefore, vb: view.last.vBefore, fake: wd.fake } : null, move = cand;
    d.fill(0);
    for (let n = 0; n < 60; n++) {
      const own = last && last.seat === turn, empty = last && !own && t[last.seat] + b[last.seat] === 0;
      let type = move && move.type, k = 0, f = 0;
      if (!type) {
        type = 'play';
        if (last && !own) {
          const P = chance(Math.max(0, 11 - wd.all[turn]), last.hb, last.k), q0 = 1 - P * (1 - lieRateOf(mem, ids[last.seat])), o = q0 / (1.0001 - q0) * odds[last.seat][bucket(last.vb)][last.k], p = o / (1 + o);
          const u = p * V - (1 - p) * Math.ceil(V / 2) - WAIT * Math.max(0, 7 - V), c = mem.call[ids[turn]], z = mem.callSize[last.k];
          const q = clamp((c.did + 3) / (c.exp + 3), 0.6, 1.6) * clamp((z.did + 3) / (z.exp + 3), 0.3, 1.8) / (1 + Math.exp(-u / (1 + 0.2 * V)));
          if (rng() < (empty ? Math.max(q, 0.6) : q * 0.8)) type = 'challenge';
          else if (empty) type = 'concede';
          else if (!sip[turn] && rng() < 0.12) type = 'toast';
        }
      }
      if (type === 'challenge') {
        const l = last.seat; let pay = (last.fake ? V : -Math.ceil(V / 2)) * mult;
        if (view.raises && !view.raised[l] && V >= D.RAISE_V && rng() < (last.fake ? 0.23 : HONEST)) pay = rng() < FOLLOW ? pay * 2 : -Math.ceil(V / 4) * mult;
        d[turn] += pay; d[l] -= pay; return d;
      }
      if (type === 'concede') { d[last.seat] += (V + view.bonus) * mult; return d; }
      if (type === 'toast') { d[turn] -= view.twist && view.twist.id === 'free' ? 0 : 1; V++; sip[turn] = true; turn = (turn + 1) % N; move = null; continue; }
      if (move) { k = move.k; f = move.f; } else {
        const h = t[turn] + b[turn], x = rng(); k = Math.min(h, Math.max(least, x < 0.6 ? 1 : x < 0.87 ? 2 : 3));
        if (t[turn] >= Math.min(least, h) && k > t[turn] && rng() < 0.7) k = t[turn];
        if (t[turn] < k || (b[turn] && rng() < lieRateOf(mem, ids[turn]))) { const lo = Math.max(1, k - t[turn]), hi = Math.min(k, b[turn]); f = lo + Math.floor(rng() * (hi - lo + 1)); }
      }
      last = { seat: turn, k, hb: t[turn] + b[turn], vb: V, fake: f > 0 }; t[turn] -= k - f; b[turn] -= f; V += k; turn = (turn + 1) % N; move = null;
    }
    return d;
  }

  /* 一组瓶盖变化对我值多少：平时看净赚，最后一段看能不能当上吹牛王 */
  function worth(view, d) {
    const me = view.me, u = d[me] - (sum(d) - d[me]) / 4; if (view.round < view.rounds) return u;
    let top = -Infinity; for (let j = 0; j < N; j++) if (j !== me) top = Math.max(top, view.caps[j] + d[j]);
    const g = view.caps[me] + d[me] - top; return 0.25 * u + (g > 0 ? 14 : g === 0 ? 7 : 0);
  }

  /* 给每个候选行动打分：平时看净赚多少，最后一段看能不能当上吹牛王 */
  function searchValues(view, mem, cands, rng) {
    const me = view.me, worlds = sampleWorlds(view, mem, rng, WORLDS), ids = [0, 1, 2, 3, 4].map(i => who(view, i)), d = [0, 0, 0, 0, 0];
    const odds = ids.map(w => [0, 1, 2, 3].map(b => [0, 1, 2, 3].map(k => k ? sizeOdds(mem, w, k, b * 3) : 1)));
    const final = view.round >= view.rounds, val = cands.map(() => 0), ifFake = cands.map(() => 0); let W = 0, F = 0;
    for (const wd of worlds) {
      W += wd.w; if (wd.fake) F += wd.w;
      cands.forEach((c, i) => {
        rollout(view, mem, wd, c, ids, rng, d, odds);
        const u = worth(view, d);
        val[i] += wd.w * u; ifFake[i] += wd.w * u * wd.share;
      });
    }
    // 偷瞄的价值：先看到真或假，再各自挑最好的行动，比现在就决定多赚多少
    const peek = (Math.max(...ifFake) + Math.max(...val.map((x, i) => x - ifFake[i]))) / W - D.PEEK * (final ? 0.3 : 1);
    return { val: val.map(x => x / W), p: F / W, peek };
  }

  /* 高手的语气：说真话和说假话的习惯互相掺三成，破绽变小但没有消失 */
  function disguise(mem, lying) {
    const a = lying ? mem.own.F : mem.own.T, b = lying ? mem.own.T : mem.own.F, s = suspicion(mem, mem.seat);
    return a.map((x, i) => (0.7 * x + 0.3 * b[i]) * (lying ? Math.pow(s[i], -HIDE) : 1));
  }
  /* 按公开记录，某人用每种语气时有多可疑：1 是看不出，越大越像假话 */
  function suspicion(mem, w) { const t = toneModel(mem, w); return t.F.map((x, i) => x / t.T[i]); }

  function softmax(cands, temp, rng) {
    const us = cands.map(c => c.u), avg = sum(us) / us.length;
    const sd = Math.sqrt(sum(us.map(u => (u - avg) ** 2)) / us.length) || 1, mx = Math.max(...us);
    const w = us.map(u => Math.exp((u - mx) / sd / temp));
    let r = rng() * sum(w);
    for (let i = 0; i < w.length; i++) if ((r -= w[i]) <= 0) return cands[i];
    return cands[cands.length - 1];
  }
  const sample = (dist, rng) => { let r = rng(); for (let i = 0; i < dist.length; i++) if ((r -= dist[i]) <= 0) return i; return dist.length - 1; };

  /* ---------- 嘴硬：被拆的人要不要翻倍，拆台的人跟不跟 ----------
     BLUFF / HONEST：掺了假、说真话时嘴硬的大致比例；FOLLOW：被硬刚的比例。实际比例会随公开记录调整。
     缩了付 V/4，所以只要假牌的可能超过约四分之一就值得硬刚，嘴硬的人正是靠这条线唬人 */
  const BLUFF = 0.33, HONEST = 0.6, FOLLOW = 0.57;
  /* 听的人怎么看：实测掺假时只有约两成会嘴硬，说真话时约六成，所以拍桌子的多半是真货 */
  const HEARD = 0.23 / 0.6;
  const odds = p => clamp(p, 0.01, 0.99) / (1 - clamp(p, 0.01, 0.99)), prob = o => o / (1 + o);
  /* 嘴硬过、或明明能嘴硬却没吭声，都透露了一点真假 */
  function duelOdds(view, mem) {
    const l = view.last.seat, r = mem.raise;
    if (view.raise && view.raise.seat === l) return clamp(HEARD * ((r.F + 2) / (r.T + 4)) * 2, 0.15, 1.2);
    return view.raises && !view.raised[l] && view.V >= D.RAISE_V ? 1.9 : 1;
  }
  /* 轮到押注或回应嘴硬时，这手牌已经被人挑出来拆了，和随便一手不一样：把估计往实测收一收，免得过分自信。
     [斜率, 偏移, 嘴硬后的斜率, 嘴硬后的偏移] */
  const TEMPER = { normal: [0.8, -0.05, 0.7, -0.2], mix: [0.55, -0.1, 0.55, -0.6], peer: [0.35, -0.15, 0.4, -1.1] };
  function temper(view, mem, p) {
    if (mem.difficulty === 'easy') return p;
    const w = who(view, view.last.seat), [a, b, c, d] = TEMPER[w === KK ? 'normal' : isPeer(mem, w) ? 'peer' : mem.mix ? 'mix' : 'normal'], g = Math.log(odds(p) * duelOdds(view, mem));
    return prob(Math.exp(view.raise ? c * g + d : a * g + b));
  }
  const fakeShare = (view, mem, rng) => { let W = 0, F = 0; sampleWorlds(view, mem, rng, WORLDS).forEach(wd => { W += wd.w; if (wd.fake) F += wd.w; }); return F / W; };
  const swing = (view, from, to, n) => { const d = [0, 0, 0, 0, 0]; d[from] -= n; d[to] += n; return worth(view, d); };

  function decideRaise(view, mem, persona, rng) {
    const me = view.me, c = view.caller, up = view.legal[0], hide = view.legal[1], fake = view.last.cards.some(x => !G.isTrue(x, view.topic)), saw = view.peekedBy === c, easy = mem.difficulty === 'easy';
    let q = clamp(1 - (mem.answer.fold + 5 * (1 - FOLLOW)) / (mem.answer.n + 5), 0.3, 0.9); if (saw && fake) q = 0.95;
    const pay = n => fake ? swing(view, me, c, n) : swing(view, c, me, n), scare = swing(view, c, me, up.scare);
    const gain = q * pay(fake ? up.lose : up.win) + (1 - q) * scare - pay(fake ? hide.lose : hide.win), g = gain / (view.V * view.mult);
    // 机会一局只有一次，前面几段、牛皮不大时先留着；说真话时多嚷几次，假的时候才唬得住人
    const save = view.round >= view.rounds ? 0 : (1 - view.round / view.rounds) * Math.max(0, 9 - view.V) * 0.12;
    let p = fake ? BLUFF + 0.5 * (persona.lie - 0.15) + clamp(g * 0.4, -0.15, 0.3) : HONEST + clamp(g * 0.4, -0.15, 0.2);
    if (easy) p = fake ? 0.25 : 0.4; else p = clamp(p - save, saw && fake ? 0.02 : 0.05, 0.95);
    const on = rng() < p, seen = '估计对方有 ' + Math.round(q * 100) + '% 会硬刚', o = on && T.line('raise', persona.id, mem.mood, { 目标: view.seats[c].name }, view, me, rng);
    const reason = (fake ? '这手掺了假' : '这手全是真的') + '，' + seen + '，' + (on ? (fake ? '拍桌子赌他缩，唬住了白赚 ' + up.scare : '翻倍，等他来跟') : (fake ? '硬撑不划算，认命翻牌' : '先不声张，机会留着')) + '。';
    return { action: on ? { type: 'raise', seat: me, text: o.text, tpl: o.tpl } : { type: 'show', seat: me }, reason, p: fake ? 1 : 0 };
  }

  function decideAnswer(view, mem, persona, rng) {
    const me = view.me, l = view.last.seat, [go, out] = view.legal, est = lieProb(view, mem, persona), hard = mem.difficulty === 'hard';
    const p = est.seen === 'fake' ? 1 : mem.difficulty === 'easy' ? clamp(est.p + (rng() - 0.5) * 0.4, 0, 1) : temper(view, mem, hard ? fakeShare(view, mem, rng) : est.p);
    const gain = p * swing(view, l, me, go.win) + (1 - p) * swing(view, me, l, go.lose) - swing(view, me, l, out.cost) - persona.threshold * 0.6;
    // 差不多的时候掷个骰子，免得被人摸准“一拍桌子就缩”
    // 给 kk 当参谋时不掷，直接说哪边更划算
    const on = p === 1 || (persona.id === '_' ? gain > 0 : rng() < 1 / (1 + Math.exp(-gain / (0.12 * view.V * view.mult + 0.3)))), type = on ? 'follow' : 'fold';
    const o = T.line(type, persona.id, mem.mood, { 目标: view.seats[l].name }, view, me, rng);
    return { action: { type, seat: me, text: o.text, tpl: o.tpl }, reason: (p === 1 ? '偷瞄时亲眼看见了假牌，' : '对方嘴硬之后，估计还有 ' + Math.round(p * 100) + '% 是假的，') + (on ? '硬刚：赢 ' + go.win + '，输 ' + go.lose : '缩了只付 ' + out.cost + '，止损') + '。', p };
  }

  /* 旁席押注：有把握才押，新手常凭感觉。高手用抽样牌局估真假，再参考拆台的人平时准不准；压轴段看押哪边更可能当上吹牛王 */
  function decideBet(view, mem, persona, rng) {
    const me = view.me, est = lieProb(view, mem, persona), stake = view.legal[0].stake, hard = mem.difficulty === 'hard';
    let guess = est.p;
    if (hard) {
      const c = view.stats[view.caller], o = odds(fakeShare(view, mem, rng)) * CALLER * Math.sqrt((c.callWin + 3) / (c.callLose + 3));
      guess = o / (1 + o);
    }
    guess = temper(view, mem, guess);
    const p = clamp(guess + (mem.difficulty === 'easy' ? (rng() - 0.5) * 0.6 : 0), 0, 1);
    const say = '估计这手有 ' + Math.round(guess * 100) + '% 是假的';
    let side = Math.abs(p - 0.5) < (hard ? 0.05 : 0.08) + persona.threshold * 0.02 ? null : p > 0.5 ? 'fake' : 'true', why = '';
    if (hard && view.round >= view.rounds) {
      const l = view.last.seat, win = (fake, d) => {
        const c = view.caps.slice(), pay = (fake ? view.V : -Math.ceil(view.V / 2)) * view.mult * (view.raise ? 2 : 1); c[view.caller] += pay; c[l] -= pay; c[me] += d;
        const top = Math.max(...c.filter((_, i) => i !== me)); return c[me] > top ? 1 : c[me] === top ? 0.5 : 0;
      };
      const val = d => p * win(true, d) + (1 - p) * win(false, -d) + 0.01 * d * (2 * p - 1);
      const best = [[null, val(0)], ['fake', val(stake)], ['true', val(-stake)]].reduce((a, b) => b[1] > a[1] + 1e-9 ? b : a);
      if (best[0] !== side) why = '；最后一段，看名次决定';
      side = best[0];
    }
    if (!side) return { action: { type: 'pass', seat: me }, reason: say + (why || '，拿不准') + '，不押。', p: guess };
    const o = T.line('bet_' + side, persona.id, mem.mood, {}, view, me, rng);
    return { action: { type: 'bet', seat: me, side, text: o.text, tpl: o.tpl }, reason: say + why + '，押' + (side === 'fake' ? '假' : '真') + ' ' + stake + ' 枚。', p: guess };
  }

  /* 新手和普通的偷瞄：牛皮够大、又拿不准时才舍得花钱；越到后面越不留着 */
  function wantPeek(view, mem, persona, est, rng) {
    const late = view.round / view.rounds, easy = mem.difficulty === 'easy';
    if (easy) return view.V >= 4 && rng() < 0.08;
    return view.V >= 9 - 2 * late && Math.abs(est.p - 0.5) < 0.25 && rng() < 0.2 + 0.4 * late + (persona.id === 'miao' ? 0.15 : 0);
  }

  /* 唯一决策入口：只看 view 与自己的 memory */
  function decide(view, mem, persona, rng) {
    observe(mem, view);
    if (view.phase === 'bet' && view.legal.length) return decideBet(view, mem, persona, rng);
    if (view.phase === 'raise' && view.legal.length) return decideRaise(view, mem, persona, rng);
    if (view.phase === 'answer' && view.legal.length) return decideAnswer(view, mem, persona, rng);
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
      const nxt = mem.call[who(view, (me + 1) % N)], adj = clamp((nxt.did + 3) / (nxt.exp + 3), 0.5, 1.8);
      const wantLie = good.length > 0 && bad.length > 0 && rng() < persona.lie * (mem.mood === '焦虑' ? 1.15 : 1);
      for (let k = legal.play.min; k <= legal.play.max; k++) for (let f = 0; f <= k; f++) {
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
    let ch;
    if (legal.challenge && est.seen === 'fake') ch = cands[0];   // 亲眼看见假牌，稳赢，不用再想
    else if (legal.peek && mem.difficulty !== 'hard' && wantPeek(view, mem, persona, est, rng)) ch = { type: 'peek' };
    else if (mem.difficulty === 'hard' && cands.length > 1) {
      const o = searchValues(view, mem, cands, rng);
      cands.forEach((c, i) => {
        // 末项是混合策略的随机量，免得套路被摸透；人格只作微调：阿坤手快、大彭爱喝、老秦爱吹
        c.u = o.val[i] - (c.type === 'challenge' ? persona.threshold * 0.3 : 0) + (c.type === 'toast' ? persona.toast * 0.5 : 0) + (c.f ? persona.lie : 0) - Math.log(-Math.log(rng() * 0.9998 + 0.0001)) * MIX;
      });
      if (legal.peek) cands.push({ type: 'peek', u: o.peek - SAVE * (1 - view.round / view.rounds) + (persona.id === 'miao' ? 0.3 : 0) });
      ch = cands.reduce((a, b) => b.u > a.u ? b : a);
    } else ch = softmax(cands, TEMP[mem.difficulty] || 0.6, rng);
    const action = { type: ch.type, seat: me }; let reason, o, bluff = false;

    if (ch.type === 'play') {
      const take = (a, n) => { const b = a.slice(), r = []; while (r.length < n) r.push(b.splice(Math.floor(rng() * b.length), 1)[0]); return r; };
      const lying = ch.f > 0; let dist = lying ? mem.own.F : mem.own.T, mask = false;
      if (mem.difficulty === 'hard' && mem.bustRun >= 2 && rng() < 0.3) { dist = lying ? mem.own.T : mem.own.F; mask = true; }
      if (mem.difficulty === 'hard' && !mask) dist = disguise(mem, lying);
      // 被“忌口”的语气不能用，其余按比例分摊
      dist = dist.map((x, i) => legal.play.tones.includes(D.TONES[i]) ? x : 0); const all = sum(dist); dist = dist.map(x => x / all);
      const tone = D.TONES[sample(dist, rng)];
      o = T.storyLine(view, me, ch.k, tone, rng);
      Object.assign(action, { cards: take(ch.good, ch.k - ch.f).concat(take(ch.bad, ch.f)).sort((a, b) => a - b), tone, clauses: o.clauses });
      reason = (lying ? (ch.good.length ? '手里有真牌，但故意' : '没有真牌，只好') + '掺 ' + ch.f + ' 张假的' : '老实打出 ' + ch.k + ' 张真牌') +
        '，估计下家有 ' + pct(ch.c) + ' 会拆' + (mask ? '；最近语气总被识破，这次反着来' : '') + '。';
    } else {
      const l = view.last, target = view.seats[l.seat].name, slots = { 目标: target, 牛皮: V, 张数: T.cn(l.k) };
      let intent = ch.type;
      if (ch.type === 'peek') reason = '估计上一手 ' + pct(est.p) + ' 是假的，拿不准，花 ' + legal.peek.cost + ' 枚瓶盖掀开一角看看再说。';
      else if (ch.type === 'challenge' && est.seen === 'fake') {
        intent = 'call_peek'; reason = '偷瞄时看见了一张假牌，稳赢 ' + legal.challenge.win + '。';
      } else if (ch.type === 'challenge') {
        // 引用语气必须对应真实的已公开记录
        const past = []; view.history.forEach(h => h.plays.forEach(p => { if (whoPlay(p) === whoPlay(l) && p.tone === l.tone && !p.cards.every(c => G.isTrue(c, h.topic))) past.push(h.round); }));
        if (est.lr > 1.05 && past.length) { intent = 'call_tone'; slots.段 = past[past.length - 1]; slots.语气 = D.TONE_NAME[l.tone]; }
        else if (est.m >= 2 && est.m + l.k >= 4) {
          intent = 'call_count'; let say = est.m;
          if (rng() < persona.lie && say < 5) { say++; bluff = true; }
          slots.数字 = T.cn(say);
        } else if (legal.concede) intent = 'call_empty';
        else intent = V >= 8 && rng() < 0.5 ? 'call_big' : 'call_gut';
        reason = '估计这手有 ' + pct(est.p) + ' 是假的（牌面 ' + pct(est.prior) + '，语气' + (est.lr > 1.05 ? '更可疑' : est.lr < 0.95 ? '偏老实' : '看不出') + '），拆对赢 ' + legal.challenge.win + '，拆错赔 ' + legal.challenge.lose + (bluff ? '；报的手牌数是虚张声势' : '') + '。';
      } else if (ch.type === 'toast') reason = '估计上一手 ' + pct(est.p) + ' 是假的，拿不准，' + (legal.toast.cost ? '花 1 枚瓶盖' : '反正老板请，') + '躲一轮。';
      else reason = '估计只有 ' + pct(est.p) + ' 是假的，拆台不划算，认了。';
      o = T.line(intent, persona.id, mem.mood, slots, view, me, rng);
    }
    action.text = o.text; action.tpl = o.tpl;
    return { action, say: o.text, reason, p: est ? est.p : null, bluff };
  }

  const MIXED = ['easy', 'normal', 'normal', 'hard', 'hard'];
  /* ---------- 台面主持：替所有 AI 座位推进对局，UI 与测试共用 ---------- */
  function createTable(opt) {
    opt = opt || {};
    const t = { rngState: G.hashSeed('ai:' + opt.seed), handled: 0, queue: [] };
    t.rng = () => G.nextRandom(t, 'rngState');
    const mix = opt.difficulty === 'mix', pool = MIXED.slice(), h = { r: G.hashSeed('mix:' + opt.seed) };
    if (mix) for (let i = 4; i > 0; i--) { const j = Math.floor(G.nextRandom(h, 'r') * (i + 1)); [pool[i], pool[j]] = [pool[j], pool[i]]; }
    const level = i => (opt.seats && opt.seats[i].difficulty) || (mix ? pool[i] : opt.difficulty) || 'normal', peers = mix ? [] : [0, 1, 2, 3, 4].map(level);
    const ids = D.SEAT_ORDER.map((p, i) => (opt.seats && opt.seats[i].persona) || p);
    // 混搭：高低手随机入座，谁是什么水平，连 AI 自己也不知道
    t.mem = D.SEAT_ORDER.map((p, i) => createMemory(i, D.PERSONAS[ids[i]], t.rng, { peers, mix, rumor: level(i) === 'easy' ? [] : ids, difficulty: level(i), learnTone: !(opt.noLearn && opt.noLearn.includes(i)) }));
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
        if (r.kind === 'fold') t.queue.push([r.liar, r.fake ? 'bluffed' : 'honest', { 目标: nm(r.caller) }]);
        else if (r.kind !== 'perfect' && t.rng() < 0.4) t.queue.push([r.caller, r.kind === 'bust' ? 'right' : 'wrong', { 目标: nm(r.liar) }]);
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

  /* 参谋：按高手的算法给 kk 出主意。用记忆的副本和独立随机数，不影响牌局 */
  function advise(s, t, seat) {
    const mem = JSON.parse(JSON.stringify(t.mem[seat])), h = { r: G.hashSeed('advise:' + s.log.length + ':' + s.seed) };
    // 街坊传言写在小本子上，kk 也看得到，所以新手桌的参谋也能用
    mem.difficulty = 'hard'; mem.rumor = s.seats.map(x => x.persona);
    const view = G.viewFor(s, seat), r = decide(view, mem, { id: '_', threshold: 0, lie: 0, learn: 1, toast: 0 }, () => G.nextRandom(h, 'r'));
    if (r.action.type === 'play') {
      // 语气按 kk 自己的公开记录来挑：说假话用最像真话的，说真话用最招人拆的
      const lying = r.action.cards.some(c => !G.isTrue(c, s.topic)), sus = suspicion(mem, who(view, seat)), ok = G.tonesOf(s), at = t => sus[D.TONES.indexOf(t)] * (lying ? 1 : -1);
      const best = ok.reduce((a, b) => at(b) < at(a) - 1e-9 ? b : a), flat = ok.every(t => Math.abs(at(t) - at(ok[0])) < 1e-9);
      if (flat) r.reason += '语气随便挑，大家还没摸清你。';
      else { r.action.tone = best; r.reason += '按大家手里的记录，用「' + D.TONE_NAME[best] + '」' + (lying ? '最不容易露馅。' : '最容易引人来拆。'); }
      r.tone = r.action.tone;
    }
    return r;
  }

  NS.ai = { flipProb, toneModel, advise, decide, createMemory, observe, lieProb, atLeast, createTable, nextStep, decideFor };
})(typeof window !== 'undefined' ? window : globalThis);

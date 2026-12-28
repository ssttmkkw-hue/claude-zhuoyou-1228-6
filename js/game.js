/* 吹牛大排档 · 规则引擎（不碰 DOM、不碰 AI） */
(function (root) {
  const NS = root.ChuiNiu = root.ChuiNiu || {};
  const D = NS.data;
  const N = 5;

  function hashSeed(x) {
    const s = String(x); let h = 2166136261;
    for (let i = 0; i < s.length; i++) { h ^= s.charCodeAt(i); h = Math.imul(h, 16777619); }
    return h >>> 0;
  }
  /* mulberry32，状态存放在 holder[key] */
  function next(holder, key) {
    let t = holder[key] = (holder[key] + 0x6D2B79F5) >>> 0;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  }
  const rnd = s => next(s, 'rngState');
  const pick = (s, a) => a[Math.floor(rnd(s) * a.length)];

  const isTrue = (cardId, topic) => { const t = D.CARDS[cardId].topic; return t === topic || t === 'wild'; };

  function push(s, e) {
    // name / human 记下“当时是谁说的”，之后换人也不会改写往事
    const x = e.seat >= 0 ? { name: s.seats[e.seat].name, human: s.seats[e.seat].human } : {};
    s.log.push(Object.assign({ id: s.log.length + 1, round: s.round, phase: s.phase, seat: -1, kind: 'system', text: '', data: {}, visibleTo: 'all' }, x, e));
  }

  function createGame(cfg) {
    cfg = cfg || {};
    const seats = (cfg.seats || D.SEAT_ORDER.map(p => ({ persona: p }))).map(x => ({
      persona: x.persona, name: x.human ? 'kk' : (x.name || D.PERSONAS[x.persona].name), human: !!x.human
    }));
    if (seats.length !== N) throw new Error('必须是 5 个座位');
    const o = cfg.options || {};
    const s = {
      seed: cfg.seed == null ? 1 : cfg.seed, rngState: hashSeed(cfg.seed == null ? 1 : cfg.seed),
      options: { rounds: o.rounds || D.ROUNDS, bonus: o.bonus == null ? D.PERFECT_BONUS : o.bonus, bets: o.bets !== false, twists: o.twists !== false, raises: o.raises !== false },
      seats, phase: 'act', round: 0, turn: 0, starter: 0, nextStarter: 0,
      topic: null, story: null, V: 0, hands: [], rest: [], caps: seats.map(() => D.START_CAPS), house: 0,
      last: null, toasted: [], plays: [], history: [], twist: null, mult: 1, caller: -1, bets: [], peeks: [], peek: null, peeked: seats.map(() => false), raise: null, raised: seats.map(() => false),
      stats: seats.map(() => ({ callWin: 0, callLose: 0, busted: 0, solid: 0, perfect: 0, toasts: 0, peeks: 0, betWin: 0, betLose: 0, raises: 0, scared: 0, folds: 0 })), log: []
    };
    s.nextStarter = Math.floor(rnd(s) * N);
    deal(s);
    return s;
  }

  function deal(s) {
    s.round++; s.phase = 'act'; s.V = 0; s.twist = null; s.mult = 1; s.caller = -1; s.peek = null; s.raise = null; s.bets = s.seats.map(() => null); s.last = null; s.plays = []; s.toasted = s.seats.map(() => false);
    s.starter = s.turn = s.nextStarter;
    const deck = D.CARDS.map(c => c.id);
    for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(rnd(s) * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
    s.hands = s.seats.map((_, i) => deck.slice(i * D.HAND, (i + 1) * D.HAND).sort((a, b) => a - b));
    s.rest = deck.slice(N * D.HAND);
    s.topic = pick(s, D.TOPICS);
    const b = D.STORIES[s.topic];
    s.story = { hero: pick(s, b.hero), place: pick(s, b.place), item: pick(s, b.item), num: pick(s, D.NUMS) };
    let extra = '';
    if (s.options.twists) {
      if (s.round === s.options.rounds) s.twist = { id: 'double' };
      else if (D.TWIST_ROUNDS.includes(s.round)) s.twist = { id: pick(s, D.TWIST_POOL) };
      if (s.twist) {
        if (s.twist.id === 'double') s.mult = 2;
        if (s.twist.id === 'full') s.V = D.FULL_V;
        if (s.twist.id === 'ban') s.twist.tone = pick(s, D.TONES);
        extra = twistText(s.twist);
      }
    }
    push(s, {
      kind: 'system', data: { ev: 'round', topic: s.topic, starter: s.starter, twist: s.twist, extra },
      text: '第 ' + s.round + ' 段，老板点题：' + D.TOPIC_NAME[s.topic] + '。今晚的料是' + s.story.hero + '、' + s.story.place + '、' + s.story.item + '和数字「' + s.story.num + '」。' + s.seats[s.starter].name + '起头。' + (extra ? '【' + D.TWISTS[s.twist.id].name + '】' + extra : '')
    });
  }

  const twistText = t => D.TWISTS[t.id].text.replace('{语气}', t.tone ? D.TONE_NAME[t.tone] : '');
  const tonesOf = s => D.TONES.filter(t => !(s.twist && s.twist.tone === t));
  const stakeOf = s => D.BET * s.mult;
  const foldPay = s => Math.ceil(s.V / 4) * s.mult;
  /* 嘴硬之后被硬刚，这次拆台的输赢再翻一倍（押注不变） */
  const duelMult = s => s.mult * (s.raise && s.raise.answer === 'follow' ? 2 : 1);

  function legalActions(s, seat) {
    if (s.phase === 'settle') return seat === -1 ? [{ type: 'next' }] : [];
    if (s.phase === 'bet' && seat === s.turn) return [{ type: 'bet', stake: stakeOf(s) }, { type: 'pass' }];
    if (s.phase === 'raise' && seat === s.turn) return [{ type: 'raise', win: Math.ceil(s.V / 2) * s.mult * 2, lose: s.V * s.mult * 2, scare: foldPay(s) }, { type: 'show', win: Math.ceil(s.V / 2) * s.mult, lose: s.V * s.mult }];
    if (s.phase === 'answer' && seat === s.turn) return [{ type: 'follow', win: s.V * s.mult * 2, lose: Math.ceil(s.V / 2) * s.mult * 2 }, { type: 'fold', cost: foldPay(s) }];
    if (s.phase !== 'act' || seat !== s.turn) return [];
    const out = [], l = s.last, own = l && l.seat === seat;
    const empty = l && !own && s.hands[l.seat].length === 0;
    if (!empty) out.push({ type: 'play', min: Math.min(s.twist && s.twist.id === 'big' ? 2 : 1, s.hands[seat].length), max: Math.min(3, s.hands[seat].length), tones: tonesOf(s) });
    if (l && !own) {
      out.push({ type: 'challenge', win: s.V * s.mult, lose: Math.ceil(s.V / 2) * s.mult });
      if (empty) out.push({ type: 'concede', gain: (s.V + s.options.bonus) * s.mult });
      else if (!s.toasted[seat]) out.push({ type: 'toast', cost: s.twist && s.twist.id === 'free' ? 0 : 1 });
      // 偷瞄：每局一次，只能看两张以上的牌里随机一张；看完仍轮到自己
      if (!s.peeked[seat] && l.k >= 2) out.push({ type: 'peek', cost: D.PEEK });
    }
    return out;
  }

  const cleanText = t => Array.from(String(t == null ? '' : t).replace(/[\u0000-\u001f]/g, ' ')).slice(0, 80).join('');

  function applyAction(state, a) {
    if (!a || typeof a !== 'object') throw new Error('行动无效');
    const s = Object.assign({}, state, {
      seats: state.seats.map(x => Object.assign({}, x)), hands: state.hands.map(h => h.slice()), caps: state.caps.slice(),
      toasted: state.toasted.slice(), plays: state.plays.slice(), history: state.history.slice(), bets: state.bets.slice(), peeks: state.peeks.slice(), peeked: state.peeked.slice(), raised: state.raised.slice(),
      stats: state.stats.map(x => Object.assign({}, x)), log: state.log.slice()
    });
    const seatOk = Number.isInteger(a.seat) && a.seat >= 0 && a.seat < N;

    if (a.type === 'say') {                       // 闲聊：不改变局面
      if (!seatOk) throw new Error('座位无效');
      if (s.phase === 'over') throw new Error('对局已结束');
      push(s, { kind: 'say', seat: a.seat, text: cleanText(a.text), data: { ev: 'say', intent: a.intent || '', tpl: a.tpl } });
      return s;
    }
    if (a.type === 'seat') {                      // kk 入座 / 离席
      if (!seatOk) throw new Error('座位无效');
      s.seats.forEach((x, i) => {
        if (i === a.seat) x.human = !!a.human; else if (a.human) x.human = false;
        x.name = x.human ? 'kk' : D.PERSONAS[x.persona].name;
      });
      push(s, { data: { ev: 'seat', seat: a.seat, human: !!a.human }, text: a.human ? 'kk 拉开凳子，坐到了' + D.PERSONAS[s.seats[a.seat].persona].name + '的位置。' : 'kk 离席，' + s.seats[a.seat].name + '坐了回来。' });
      return s;
    }
    if (a.type === 'next') {
      if (s.phase !== 'settle') throw new Error('这一段还没有结束');
      if (s.round >= s.options.rounds) finish(s); else deal(s);
      return s;
    }

    if (s.phase === 'bet') {                      // 旁席押注：翻牌之前猜真假，与老板结算
      if (a.seat !== s.turn) throw new Error('还没有轮到这个座位');
      if (a.type === 'bet') {
        if (a.side !== 'true' && a.side !== 'fake') throw new Error('请选择押真或押假');
        s.bets[a.seat] = { side: a.side, stake: stakeOf(s) };
        push(s, { kind: 'bet', seat: a.seat, text: cleanText(a.text), data: { ev: 'bet', side: a.side, stake: stakeOf(s), tpl: a.tpl } });
      } else if (a.type !== 'pass') throw new Error('翻牌之前只能押注或者不押');
      nextBettor(s, a.seat);
      return s;
    }
    if (s.phase === 'raise' || s.phase === 'answer') {   // 被拆的人嘴硬，拆台的人硬刚或缩了
      if (a.seat !== s.turn) throw new Error('还没有轮到这个座位');
      const x = legalActions(s, a.seat).find(y => y.type === a.type);
      if (!x) throw new Error(s.phase === 'raise' ? '被拆台了：只能嘴硬，或者让他翻' : '对方嘴硬：只能硬刚，或者缩了');
      if (a.type === 'show') { openBets(s); return s; }
      const say = target => push(s, { kind: 'duel', seat: a.seat, text: cleanText(a.text), data: Object.assign({ ev: a.type, target, targetName: s.seats[target].name, tpl: a.tpl }, a.type === 'fold' ? { cost: x.cost } : {}) });
      if (a.type === 'raise') {
        s.raise = { seat: a.seat, answer: null }; s.raised[a.seat] = true; s.stats[a.seat].raises++;
        say(s.caller); s.phase = 'answer'; s.turn = s.caller; return s;
      }
      s.raise = { seat: s.raise.seat, answer: a.type }; say(s.last.seat);
      if (a.type === 'follow') openBets(s); else { s.stats[a.seat].folds++; s.stats[s.last.seat].scared++; settle(s, a.seat, 'fold'); }
      return s;
    }
    if (s.phase !== 'act') throw new Error('现在不能行动');
    if (a.seat !== s.turn) throw new Error('还没有轮到这个座位');
    const legal = legalActions(s, a.seat).find(x => x.type === a.type);
    if (!legal) throw new Error('现在不能这样做：' + ({ play: '接着吹', challenge: '拆台', toast: '敬一杯', concede: '认了', peek: '偷瞄' }[a.type] || a.type));
    const me = a.seat, base = { ev: a.type, vBefore: s.V, lastK: s.last ? s.last.k : 0, lastSeat: s.last ? s.last.seat : -1, tpl: a.tpl };

    if (a.type === 'play') {
      const cards = a.cards;
      if (!Array.isArray(cards) || cards.length < legal.min || cards.length > legal.max) throw new Error(legal.min > 1 ? '这一段每手至少打 ' + legal.min + ' 张' : '每次只能打出 1～3 张牌');
      if (new Set(cards).size !== cards.length || cards.some(c => !s.hands[me].includes(c))) throw new Error('只能打出自己手里的牌');
      if (!D.TONES.includes(a.tone)) throw new Error('请选择一种语气');
      if (!legal.tones.includes(a.tone)) throw new Error('这一段老板不让用这种语气');
      const handBefore = s.hands[me].length;
      s.hands[me] = s.hands[me].filter(c => !cards.includes(c));
      s.V += cards.length;
      const play = { seat: me, name: s.seats[me].name, human: s.seats[me].human, cards: cards.slice(), k: cards.length, tone: a.tone, handBefore, vBefore: base.vBefore, text: cleanText(a.text), clauses: (a.clauses || []).slice(), custom: !!a.custom, logId: s.log.length + 1 };
      s.plays.push(play); s.last = play; s.peek = null;
      push(s, { kind: 'action', seat: me, text: play.text, data: Object.assign(base, { k: play.k, tone: a.tone, V: s.V, left: s.hands[me].length, topic: s.topic, clauses: play.clauses }) });
      s.turn = (me + 1) % N;
    } else if (a.type === 'peek') {
      s.caps[me] -= legal.cost; s.house += legal.cost; s.peeked[me] = true; s.stats[me].peeks++;
      // 看到了哪张只存在 peeks 里，公开的日志只说“有人瞄了一眼”
      s.peek = { seat: me, card: pick(s, s.last.cards), logId: s.log.length + 1 }; s.peeks.push(s.peek);
      push(s, { kind: 'peek', seat: me, text: cleanText(a.text), data: { ev: 'peek', cost: legal.cost, target: s.last.seat, targetName: s.seats[s.last.seat].name, tpl: a.tpl } });
    } else if (a.type === 'toast') {
      s.caps[me] -= legal.cost; s.house += legal.cost; s.V++; s.toasted[me] = true; s.stats[me].toasts++;
      push(s, { kind: 'action', seat: me, text: cleanText(a.text), data: Object.assign(base, { V: s.V, cost: legal.cost }) });
      s.turn = (me + 1) % N;
    } else {
      push(s, { kind: 'action', seat: me, text: cleanText(a.text), data: base });
      if (a.type === 'concede') settle(s, me, a.type);
      else {
        s.caller = me;
        // 嘴硬每人每局一次，牛皮太小就不值得拍桌子了
        if (s.options.raises && !s.raised[s.last.seat] && s.V >= D.RAISE_V) { s.phase = 'raise'; s.turn = s.last.seat; } else openBets(s);
      }
    }
    return s;
  }

  /* 拆台的人已经瞄过这手牌，旁席就不开盘了，免得白捡 */
  function openBets(s) {
    if (s.options.bets && !(s.peek && s.peek.seat === s.caller)) { s.phase = 'bet'; nextBettor(s, s.caller); } else settle(s, s.caller, 'challenge');
  }

  /* 从 from 的下家起，依次问没有参与这次拆台的三个人；都问过就翻牌 */
  function nextBettor(s, from) {
    for (let i = (from + 1) % N; i !== s.caller; i = (i + 1) % N) if (i !== s.last.seat) { s.turn = i; return; }
    settle(s, s.caller, 'challenge');
  }

  function settle(s, me, type) {
    const l = s.last, liar = l.seat, nm = i => s.seats[i].name;
    const fake = l.cards.filter(c => !isTrue(c, s.topic)).length;
    const shown = l.cards.map(c => D.TOPIC_NAME[D.CARDS[c].topic]).join('、');
    let r, text; const dm = duelMult(s);
    if (type === 'challenge') {
      if (fake > 0) {
        r = { kind: 'bust', from: liar, to: me, pay: s.V * dm }; s.nextStarter = liar;
        s.stats[me].callWin++; s.stats[liar].busted++;
        text = '翻开是' + shown + '，有 ' + fake + ' 张假牌！' + nm(liar) + '付给' + nm(me) + ' ' + r.pay + ' 枚瓶盖。';
      } else {
        r = { kind: 'solid', from: me, to: liar, pay: Math.ceil(s.V / 2) * dm }; s.nextStarter = me;
        s.stats[me].callLose++; s.stats[liar].solid++;
        text = '翻开是' + shown + '，全是真的！' + nm(me) + '付给' + nm(liar) + ' ' + r.pay + ' 枚瓶盖。';
      }
      s.caps[r.from] -= r.pay; s.caps[r.to] += r.pay;
    } else if (type === 'fold') {
      r = { kind: 'fold', from: me, to: liar, pay: foldPay(s) }; s.nextStarter = me; s.caps[me] -= r.pay; s.caps[liar] += r.pay;
      text = nm(me) + '缩了，牌没翻。' + nm(me) + '付给' + nm(liar) + ' ' + r.pay + ' 枚瓶盖。';
    } else {
      r = { kind: 'perfect', from: -1, to: liar, pay: (s.V + s.options.bonus) * s.mult }; s.nextStarter = (liar + 1) % N;
      s.caps[liar] += r.pay; s.house -= r.pay; s.stats[liar].perfect++;
      text = nm(me) + '认了！这一段圆满收场，' + nm(liar) + '从老板那里领走 ' + r.pay + ' 枚瓶盖。';
    }
    r.bets = [];
    if (type === 'challenge') {
      s.bets.forEach((b, i) => {
        if (!b) return;
        const win = (b.side === 'fake') === (fake > 0), d = win ? b.stake : -b.stake;
        s.caps[i] += d; s.house -= d; s.stats[i][win ? 'betWin' : 'betLose']++;
        r.bets.push({ seat: i, name: nm(i), side: b.side, win, stake: b.stake });
      });
      const say = (w, t) => { const x = r.bets.filter(b => b.win === w); return x.length ? x.map(b => b.name).join('、') + t + x[0].stake + ' 枚。' : ''; };
      text += say(true, '押中了，各得 ') + say(false, '押错了，各赔 ');
    }
    s.phase = 'settle'; s.turn = -1;
    const slots = { 主: s.story.hero, 地: s.story.place, 物: s.story.item, 数: s.story.num };
    const ending = pick(s, r.kind === 'fold' ? D.FOLD_END : D.STORIES[s.topic][r.kind]).replace(/\{(.)\}/g, (m, k) => slots[k]);
    Object.assign(r, { liar, caller: me, V: s.V, cards: l.cards.slice(), fake, peeked: !!(s.peek && s.peek.seat === me), raise: s.raise ? s.raise.answer : null });
    if (type !== 'challenge') delete r.cards;
    if (type === 'concede') delete r.fake;
    // 缩了就没翻牌：这手是真是假，等“酒后真言”再揭
    const shownR = Object.assign({}, r); if (type === 'fold') delete shownR.fake;
    push(s, { kind: 'result', text, data: Object.assign({ ev: 'result', topic: s.topic }, shownR) });
    s.history.push({ round: s.round, topic: s.topic, story: s.story, starter: s.starter, twist: s.twist, plays: s.plays, result: r, ending, human: s.seats.findIndex(x => x.human), caps: s.caps.slice() });
    push(s, { kind: 'result', text: '酒后真言：' + (type === 'fold' ? foldTruth(fake) : '') + ending, data: { ev: 'reveal', index: s.history.length - 1 } });
  }

  const foldTruth = fake => fake ? '那手其实掺了 ' + fake + ' 张假的，全靠嗓门！' : '那手还真是真的，缩得明智。';

  function ranking(s) {
    const key = i => [s.caps[i], s.stats[i].callWin, -s.stats[i].busted];
    const cmp = (a, b) => { const x = key(a), y = key(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return y[i] - x[i]; return 0; };
    const order = s.seats.map((_, i) => i).sort((a, b) => cmp(a, b) || a - b);
    return { order, winners: order.filter(i => cmp(i, order[0]) === 0) };
  }

  function finish(s) {
    s.phase = 'over'; s.turn = -1;
    const w = ranking(s).winners;
    push(s, { kind: 'result', text: '打烊！' + w.map(i => s.seats[i].name).join('、') + '以 ' + s.caps[w[0]] + ' 枚瓶盖成为今晚的吹牛王。', data: { ev: 'over', winners: w } });
  }

  function isOver(s) {
    if (s.phase !== 'over') return null;
    const r = ranking(s), top = s.caps[r.winners[0]], same = s.caps.filter(c => c === top).length;
    return { winners: r.winners, order: r.order, scores: s.caps.slice(), reason: r.winners.length > 1 ? '瓶盖、拆台次数都相同，并列' : same > 1 ? '瓶盖相同，比较拆台成功与被拆穿次数' : '瓶盖最多' };
  }

  /* 视角：0～4 为座位，-1 为普通观众，'god' 为上帝 */
  function viewFor(s, seat) {
    const god = seat === 'god';
    const pub = p => {
      const o = { seat: p.seat, k: p.k, tone: p.tone, human: p.human, vBefore: p.vBefore, handBefore: p.handBefore, text: p.text, logId: p.logId };
      if (god || p.seat === seat) o.cards = p.cards.slice();
      return o;
    };
    return {
      seat, me: god ? -1 : seat, phase: s.phase, round: s.round, rounds: s.options.rounds, bonus: s.options.bonus, turn: s.turn, starter: s.starter,
      topic: s.topic, story: s.story, V: s.V, twist: s.twist, mult: s.mult, caller: s.caller, bets: s.bets.slice(), caps: s.caps.slice(), house: s.house, seats: s.seats.map(x => Object.assign({}, x)),
      handCounts: s.hands.map(h => h.length), hand: god || seat < 0 ? [] : s.hands[seat].slice(),
      hands: god ? s.hands.map(h => h.slice()) : null, rest: god ? s.rest.slice() : null,
      last: s.last ? pub(s.last) : null, plays: s.plays.map(pub), toasted: s.toasted.slice(), peeked: s.peeked.slice(), raise: s.raise ? Object.assign({}, s.raise) : null, raised: s.raised.slice(), raises: s.options.raises,
      peekedBy: s.peek ? s.peek.seat : -1,   // 谁瞄过这一手是公开的，看到什么不是
      peek: s.peek && (god || s.peek.seat === seat) ? { seat: s.peek.seat, card: s.peek.card } : null,
      history: s.history, stats: s.stats.map(x => Object.assign({}, x)),
      legal: god || seat < 0 ? [] : legalActions(s, seat),
      log: s.log.filter(e => god || e.visibleTo === 'all' || e.visibleTo.includes(seat))
    };
  }

  NS.game = { createGame, legalActions, applyAction, viewFor, isOver, isTrue, ranking, foldTruth, tonesOf, hashSeed, nextRandom: next, N };
})(typeof window !== 'undefined' ? window : globalThis);

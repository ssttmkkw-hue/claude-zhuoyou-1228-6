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
    s.log.push(Object.assign({ id: s.log.length + 1, round: s.round, phase: s.phase, seat: -1, kind: 'system', text: '', data: {}, visibleTo: 'all' }, e));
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
      options: { rounds: o.rounds || D.ROUNDS, bonus: o.bonus == null ? D.PERFECT_BONUS : o.bonus },
      seats, phase: 'act', round: 0, turn: 0, starter: 0, nextStarter: 0,
      topic: null, story: null, V: 0, hands: [], rest: [], caps: seats.map(() => D.START_CAPS), house: 0,
      last: null, toasted: [], plays: [], history: [],
      stats: seats.map(() => ({ callWin: 0, callLose: 0, busted: 0, solid: 0, perfect: 0, toasts: 0 })), log: []
    };
    s.nextStarter = Math.floor(rnd(s) * N);
    deal(s);
    return s;
  }

  function deal(s) {
    s.round++; s.phase = 'act'; s.V = 0; s.last = null; s.plays = []; s.toasted = s.seats.map(() => false);
    s.starter = s.turn = s.nextStarter;
    const deck = D.CARDS.map(c => c.id);
    for (let i = deck.length - 1; i > 0; i--) { const j = Math.floor(rnd(s) * (i + 1)); [deck[i], deck[j]] = [deck[j], deck[i]]; }
    s.hands = s.seats.map((_, i) => deck.slice(i * D.HAND, (i + 1) * D.HAND).sort((a, b) => a - b));
    s.rest = deck.slice(N * D.HAND);
    s.topic = pick(s, D.TOPICS);
    const b = D.STORIES[s.topic];
    s.story = { hero: pick(s, b.hero), place: pick(s, b.place), item: pick(s, b.item), num: pick(s, D.NUMS) };
    push(s, {
      kind: 'system', data: { ev: 'round', topic: s.topic, starter: s.starter },
      text: '第 ' + s.round + ' 段，老板点题：' + D.TOPIC_NAME[s.topic] + '。今晚的料是' + s.story.hero + '、' + s.story.place + '、' + s.story.item + '和数字「' + s.story.num + '」。' + s.seats[s.starter].name + '起头。'
    });
  }

  function legalActions(s, seat) {
    if (s.phase === 'settle') return seat === -1 ? [{ type: 'next' }] : [];
    if (s.phase !== 'act' || seat !== s.turn) return [];
    const out = [], l = s.last, own = l && l.seat === seat;
    const empty = l && !own && s.hands[l.seat].length === 0;
    if (!empty) out.push({ type: 'play', min: 1, max: Math.min(3, s.hands[seat].length), tones: D.TONES.slice() });
    if (l && !own) {
      out.push({ type: 'challenge', win: s.V, lose: Math.ceil(s.V / 2) });
      if (empty) out.push({ type: 'concede', gain: s.V + s.options.bonus });
      else if (!s.toasted[seat]) out.push({ type: 'toast', cost: 1 });
    }
    return out;
  }

  const cleanText = t => Array.from(String(t == null ? '' : t).replace(/[\u0000-\u001f]/g, ' ')).slice(0, 80).join('');

  function applyAction(state, a) {
    if (!a || typeof a !== 'object') throw new Error('行动无效');
    const s = Object.assign({}, state, {
      seats: state.seats.map(x => Object.assign({}, x)), hands: state.hands.map(h => h.slice()), caps: state.caps.slice(),
      toasted: state.toasted.slice(), plays: state.plays.slice(), history: state.history.slice(),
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

    if (s.phase !== 'act') throw new Error('现在不能行动');
    if (a.seat !== s.turn) throw new Error('还没有轮到这个座位');
    const legal = legalActions(s, a.seat).find(x => x.type === a.type);
    if (!legal) throw new Error('现在不能这样做：' + ({ play: '接着吹', challenge: '拆台', toast: '敬一杯', concede: '认了' }[a.type] || a.type));
    const me = a.seat, base = { ev: a.type, vBefore: s.V, lastK: s.last ? s.last.k : 0, lastSeat: s.last ? s.last.seat : -1, tpl: a.tpl };

    if (a.type === 'play') {
      const cards = a.cards;
      if (!Array.isArray(cards) || cards.length < legal.min || cards.length > legal.max) throw new Error('每次只能打出 1～3 张牌');
      if (new Set(cards).size !== cards.length || cards.some(c => !s.hands[me].includes(c))) throw new Error('只能打出自己手里的牌');
      if (!D.TONES.includes(a.tone)) throw new Error('请选择一种语气');
      const handBefore = s.hands[me].length;
      s.hands[me] = s.hands[me].filter(c => !cards.includes(c));
      s.V += cards.length;
      const play = { seat: me, name: s.seats[me].name, cards: cards.slice(), k: cards.length, tone: a.tone, handBefore, text: cleanText(a.text), clauses: (a.clauses || []).slice(), custom: !!a.custom, logId: s.log.length + 1 };
      s.plays.push(play); s.last = play;
      push(s, { kind: 'action', seat: me, text: play.text, data: Object.assign(base, { k: play.k, tone: a.tone, V: s.V, left: s.hands[me].length, topic: s.topic, clauses: play.clauses }) });
      s.turn = (me + 1) % N;
    } else if (a.type === 'toast') {
      s.caps[me]--; s.house++; s.V++; s.toasted[me] = true; s.stats[me].toasts++;
      push(s, { kind: 'action', seat: me, text: cleanText(a.text), data: Object.assign(base, { V: s.V }) });
      s.turn = (me + 1) % N;
    } else {
      push(s, { kind: 'action', seat: me, text: cleanText(a.text), data: base });
      settle(s, me, a.type);
    }
    return s;
  }

  function settle(s, me, type) {
    const l = s.last, liar = l.seat, nm = i => s.seats[i].name;
    const fake = l.cards.filter(c => !isTrue(c, s.topic)).length;
    const shown = l.cards.map(c => D.TOPIC_NAME[D.CARDS[c].topic]).join('、');
    let r, text;
    if (type === 'challenge') {
      if (fake > 0) {
        r = { kind: 'bust', from: liar, to: me, pay: s.V }; s.nextStarter = liar;
        s.stats[me].callWin++; s.stats[liar].busted++;
        text = '翻开是' + shown + '，有 ' + fake + ' 张假牌！' + nm(liar) + '付给' + nm(me) + ' ' + r.pay + ' 枚瓶盖。';
      } else {
        r = { kind: 'solid', from: me, to: liar, pay: Math.ceil(s.V / 2) }; s.nextStarter = me;
        s.stats[me].callLose++; s.stats[liar].solid++;
        text = '翻开是' + shown + '，全是真的！' + nm(me) + '付给' + nm(liar) + ' ' + r.pay + ' 枚瓶盖。';
      }
      s.caps[r.from] -= r.pay; s.caps[r.to] += r.pay;
    } else {
      r = { kind: 'perfect', from: -1, to: liar, pay: s.V + s.options.bonus }; s.nextStarter = (liar + 1) % N;
      s.caps[liar] += r.pay; s.house -= r.pay; s.stats[liar].perfect++;
      text = nm(me) + '认了！这一段圆满收场，' + nm(liar) + '从老板那里领走 ' + r.pay + ' 枚瓶盖。';
    }
    s.phase = 'settle'; s.turn = -1;
    const slots = { 主: s.story.hero, 地: s.story.place, 物: s.story.item, 数: s.story.num };
    const ending = pick(s, D.STORIES[s.topic][r.kind]).replace(/\{(.)\}/g, (m, k) => slots[k]);
    Object.assign(r, { liar, caller: me, V: s.V, cards: l.cards.slice(), fake });
    if (type !== 'challenge') { delete r.cards; delete r.fake; }
    push(s, { kind: 'result', text, data: Object.assign({ ev: 'result', topic: s.topic }, r) });
    s.history.push({ round: s.round, topic: s.topic, story: s.story, starter: s.starter, plays: s.plays, result: r, ending, caps: s.caps.slice() });
    push(s, { kind: 'result', text: '酒后真言：' + ending, data: { ev: 'reveal', index: s.history.length - 1 } });
  }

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
      const o = { seat: p.seat, k: p.k, tone: p.tone, handBefore: p.handBefore, text: p.text, logId: p.logId };
      if (god || p.seat === seat) o.cards = p.cards.slice();
      return o;
    };
    return {
      seat, me: god ? -1 : seat, phase: s.phase, round: s.round, rounds: s.options.rounds, bonus: s.options.bonus, turn: s.turn, starter: s.starter,
      topic: s.topic, story: s.story, V: s.V, caps: s.caps.slice(), house: s.house, seats: s.seats.map(x => Object.assign({}, x)),
      handCounts: s.hands.map(h => h.length), hand: god || seat < 0 ? [] : s.hands[seat].slice(),
      hands: god ? s.hands.map(h => h.slice()) : null, rest: god ? s.rest.slice() : null,
      last: s.last ? pub(s.last) : null, plays: s.plays.map(pub), toasted: s.toasted.slice(),
      history: s.history, stats: s.stats.map(x => Object.assign({}, x)),
      legal: god || seat < 0 ? [] : legalActions(s, seat),
      log: s.log.filter(e => god || e.visibleTo === 'all' || e.visibleTo.includes(seat))
    };
  }

  NS.game = { createGame, legalActions, applyAction, viewFor, isOver, isTrue, ranking, hashSeed, nextRandom: next, N };
})(typeof window !== 'undefined' ? window : globalThis);

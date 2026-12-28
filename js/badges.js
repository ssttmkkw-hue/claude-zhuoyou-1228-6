/* 吹牛大排档 · 徽章：终局时根据公开的整局记录，判定 kk 拿到哪些（纯函数，不碰 DOM） */
(function (root) {
  const NS = root.ChuiNiu = root.ChuiNiu || {};
  const G = NS.game;

  const LIST = [
    ['first', '头回上桌', '坐着打完一局'],
    ['king', '吹牛王', '当一次吹牛王'],
    ['ears', '顺风耳', '一局拆对 3 次'],
    ['whale', '戳破大牛', '拆穿一个牛皮值 12 以上的牛'],
    ['poker', '面不改色', '牛皮值 10 以上时掺假，没人敢拆'],
    ['finale', '圆满收场', '打光手牌，让下家认了'],
    ['clean', '滴水不漏', '一局出手 8 次以上，一次没被拆穿'],
    ['peek', '眼见为实', '偷瞄之后拆对'],
    ['nose', '押宝鼻', '一局押中 4 次，一次没押错'],
    ['bluff', '全靠嗓门', '拿着假牌嘴硬，把对方吓缩了'],
    ['steel', '头铁', '对方嘴硬，你硬刚赢了'],
    ['comeback', '压轴翻盘', '最后一段之前不是第一，最后当上吹牛王'],
    ['master', '虎口拔牙', '在高手桌当上吹牛王']
  ].map(([id, name, how]) => ({ id, name, how }));

  /* 只算 kk 亲自坐着的那些段；返回这一局达成的徽章 id */
  function earned(g, difficulty) {
    const over = G.isOver(g), me = g.seats.findIndex(x => x.human); if (!over || me < 0) return [];
    const got = new Set(['first']), n = { call: 0, plays: 0, bust: 0, hit: 0, miss: 0 };
    g.history.forEach(h => {
      const r = h.result, kk = h.human, last = h.plays[h.plays.length - 1];
      h.plays.forEach(p => {
        if (!p.human) return; n.plays++;
        const fake = p.cards.some(c => !G.isTrue(c, h.topic));
        if (fake && p.vBefore + p.k >= 10 && !(p === last && (r.kind === 'bust' || r.kind === 'fold'))) got.add('poker');
      });
      if (last.human && r.kind === 'bust') n.bust++;
      if (last.human && r.kind === 'perfect') got.add('finale');
      if (last.human && r.kind === 'fold' && r.fake) got.add('bluff');
      if (kk < 0) return;
      if (r.caller === kk && r.raise === 'follow' && r.kind === 'bust') got.add('steel');
      if (r.caller === kk && r.kind === 'bust') { n.call++; if (r.V >= 12) got.add('whale'); if (r.peeked) got.add('peek'); }
      (r.bets || []).forEach(b => { if (b.seat === kk) n[b.win ? 'hit' : 'miss']++; });
    });
    if (n.call >= 3) got.add('ears');
    if (n.plays >= 8 && !n.bust) got.add('clean');
    if (n.hit >= 4 && !n.miss) got.add('nose');
    if (over.winners.includes(me)) {
      got.add('king'); if (difficulty === 'hard') got.add('master');
      const prev = g.history[g.history.length - 2]; if (prev && prev.caps[me] < Math.max(...prev.caps)) got.add('comeback');
    }
    return LIST.map(b => b.id).filter(id => got.has(id));
  }

  /* 今晚的转折：一段之内瓶盖变化最大的那个人 */
  function turning(g) {
    let best = null, was = g.caps.map(() => NS.data.START_CAPS);
    g.history.forEach(h => {
      const from = was; h.caps.forEach((c, i) => { const d = c - from[i]; if (!best || Math.abs(d) > Math.abs(best.d)) best = { round: h.round, seat: i, d, rank: x => 1 + x.filter(v => v > x[i]).length, a: from, b: h.caps }; });
      was = h.caps;
    });
    return best && { round: best.round, seat: best.seat, d: best.d, from: best.rank(best.a), to: best.rank(best.b) };
  }
  NS.badges = { LIST, earned, turning };
})(typeof window !== 'undefined' ? window : globalThis);

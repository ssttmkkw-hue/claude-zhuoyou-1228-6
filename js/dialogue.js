/* 吹牛大排档 · 对话语料、选句器、故事接龙 */
(function (root) {
  const NS = root.ChuiNiu = root.ChuiNiu || {};
  const D = NS.data;
  const L = s => s.trim().split('\n').map(x => x.trim()).filter(Boolean);

  /* ---------- 语气外壳：{c} 为故事内容；行首 + 表示只能接在别人后面 ---------- */
  const SHELLS = {
    flat: { _: L(`
      就那么回事，{c}。
      {c}，没什么稀奇的。
      说出来也平常，{c}。
      {c}，我看见了，就这样。
      + 嗯，后来{c}。
      + {上家}说得没错，{c}。`),
      qin: L(`钓鱼的都知道，{c}。`), bao: L(`跟您如实介绍，{c}。`), peng: L(`登记本上写着，{c}。`), miao: L(`我记录一下，{c}。`), kun: L(`那天我正好路过，{c}。`) },
    wild: { _: L(`
      好家伙！{c}！
      我的天！{c}！全看傻了！
      你们坐稳了！{c}！
      {c}！当场就炸了锅！
      + 何止啊！{c}！
      + {上家}说的还算轻的！{c}！`),
      qin: L(`那场面！{c}！我还往少了说！`), bao: L(`稀缺啊各位！{c}！`), peng: L(`哎呀妈呀！{c}！`), miao: L(`全科室都惊了！{c}！`), kun: L(`我一脚刹车！{c}！`) },
    oath: { _: L(`
      骗你我明天就戒宵夜，{c}。
      我发誓，{c}。
      {c}，有半句假的我买单。
      拿我的瓶盖担保，{c}。
      + {上家}可以作证，{c}。
      天地良心，{c}。`),
      qin: L(`骗你我三年钓不着鱼，{c}。`), bao: L(`我拿从业资格担保，{c}。`), peng: L(`我拿这身制服保证，{c}。`), miao: L(`我以夜班的名义发誓，{c}。`), kun: L(`骗你我单单一星，{c}。`) },
    vague: { _: L(`
      大概……{c}吧，反正差不多。
      好像是……{c}，记不太清了。
      怎么说呢……{c}，应该是。
      {c}……吧？反正挺邪乎的。
      + {上家}那段我不清楚，但好像{c}。
      当时太乱了，似乎{c}。`),
      qin: L(`水声大没听清，好像{c}。`), bao: L(`具体以现场为准，大概{c}。`), peng: L(`我那会儿有点困，好像{c}。`), miao: L(`不能确诊，疑似{c}。`), kun: L(`导航没说清，好像{c}。`) },
    ask: { _: L(`
      {c}，你们没见过？不会吧？
      难道你们不知道？{c}。
      {c}，这还用我说？
      {c}，换你你不慌？
      + 那算什么？你们没听说{c}？
      + {上家}没告诉你们？{c}。`),
      qin: L(`没钓过鱼吧？{c}。`), bao: L(`{c}，这样的上哪儿找？`), peng: L(`{c}，你说我该不该登记？`), miao: L(`{c}，你们平时不体检吗？`), kun: L(`{c}，你坐我车没听过？`) }
  };

  /* ---------- 意图语料：意图 → 人格 / 人格:情绪 / 通用 ---------- */
  const LINES = {
    /* 引用真实历史：第{段}段，{目标}用过{语气}且翻出来是假的 */
    call_tone: {
      _: L(`
        第{段}段你也是{语气}，后来一看是假的。翻吧。
        {目标}，你一{语气}我就想起第{段}段，翻开。
        又是{语气}？第{段}段那手假牌我可没忘。
        这口气耳熟，第{段}段你{语气}的时候也在编。
        {语气}这招第{段}段用过了，{目标}，亮牌吧。
        我对{目标}的{语气}过敏，从第{段}段开始的。`),
      qin: L(`
        第{段}段你也{语气}，跟浮漂假抖一个样。提竿！
        {目标}这{语气}的口气，第{段}段就脱过钩，翻！`),
      bao: L(`
        {目标}，第{段}段你{语气}也是虚假房源，验房吧。
        这种{语气}话术第{段}段就露过馅，同行别骗同行。`),
      peng: L(`
        那个……第{段}段你也{语气}，是假的，我记着呢。
        不好意思啊{目标}，第{段}段你{语气}就没说实话。`),
      miao: L(`
        你第{段}段{语气}，牌是假的。这回又{语气}。翻吧。
        {目标}，{语气}，第{段}段有过同样症状。检查一下。`),
      kun: L(`
        停！第{段}段你就{语气}骗过人，又来这套？
        {目标}你换条路行不行，第{段}段{语气}就翻车了！`)
    },
    /* 我手里有几张真牌：策略发言，可真可假 */
    call_count: {
      _: L(`
        真的我手里就有{数字}张，你哪来的{张数}张？
        {目标}，我攥着{数字}张真的呢，你这{张数}张翻翻看。
        数不对吧，我这儿就{数字}张，你还能有{张数}张？
        真牌我占了{数字}张，{目标}你再说一遍？
        我低头一看手里{数字}张真的，再看你，不像。
        一共就那么些，我有{数字}张，你敢报{张数}张？`),
      qin: L(`
        真货{数字}张在我桶里，你那{张数}条是塑料的吧？
        {数字}张都在我网里了，{目标}你钓的是啥？`),
      bao: L(`
        实不相瞒，{数字}套真房源在我手上，你那是？
        库存我清楚，我这儿{数字}张，你{张数}张哪进的货？`),
      peng: L(`
        我数了三遍，我这儿有{数字}张，你那{张数}张不对。
        那个，真的有{数字}张在我这儿，麻烦你开一下包。`),
      miao: L(`
        我手里{数字}张真的，你报{张数}张，数据对不上。
        库存我点过，{数字}张在我这里。{目标}，请出示。`),
      kun: L(`
        我手里就攥着{数字}张，你哪来的{张数}张？
        少来，{数字}张在我后备箱呢，你那{张数}张打开看看！`)
    },
    call_big: { _: L(`
      牛皮都吹到{牛皮}了，再不戳要上天了。翻！
      {牛皮}个瓶盖摆在这儿，我赌{目标}是编的。
      差不多行了，吹到{牛皮}了，{目标}，亮牌。
      再听下去楼都要飘走了，翻开看看。
      这么大的牛皮，总得有人来扎一针。
      故事很好，但我更想看看牌。`) },
    call_empty: { _: L(`
      牌都打光了？哪有这么顺的事，翻！
      最后一手最可疑，{目标}，掀开看看。
      想就这么溜了？先让我看一眼牌。
      收尾收得太漂亮了，我不信，翻开。
      {目标}，走之前把最后这手亮一亮。
      一张不剩？那我更得看看了。`) },
    call_gut: {
      _: L(`
        等等，{目标}，这句我不信，翻开。
        我听着不对味，{目标}，亮一下。
        停一停，这段有毛病，翻牌吧。
        别往下编了，{目标}，看看你的牌。
        这话我得验验，掀开。
        {目标}，你自己信吗？翻开看看。`),
      qin: L(`
        这鱼咬钩太轻，八成是假的。提竿，翻！
        我钓了三十年鱼，{目标}这口不实，亮牌。
        水太浑了，{目标}，把网拉上来看看。
        我吹过的牛比你走的路都多，你这句不像真的。`),
      bao: L(`
        {目标}，咱们看房得看实物，翻开吧。
        图片仅供参考是吧？{目标}，我要看现场。
        这话术我天天用，{目标}你骗不了我。
        签合同之前先验货，来，掀开。`),
      peng: L(`
        那个……麻烦出示一下，我得登记。
        我想了半天，还是觉得不对，翻一下吧。
        {目标}，对不住啊，例行检查。
        我反应慢，可这句我听出来了，不像真的。`),
      miao: L(`
        心跳快了，{目标}。翻开吧。
        我听完了，结论是假的。亮牌。
        别紧张，就看一眼。{目标}，翻。
        语速、停顿都不对，{目标}，做个检查。`),
      kun: L(`
        停停停！靠边，{目标}，翻开我看看！
        我拉过那么多客人，数你最能编。翻！
        别绕路了{目标}，直接亮牌！
        我就不爱听这个，不信，翻开！`)
    },
    toast: {
      _: L(`
        这段我先不接，敬大家一杯。
        喝一口再说，你们继续，你们继续。
        这话太大，我得先压压惊，干。
        来，都在酒里了，下一位。
        我嗓子干，先敬一杯，不急。
        敬这个故事一杯，我旁听一轮。`),
      qin: L(`
        不急，钓鱼讲究等，我先抿一口。
        换个饵，先喝一杯，你们接着放线。
        浮漂没动，我不提竿，敬各位。
        风浪大，我先靠岸喝一杯。`),
      bao: L(`
        各位老板先聊，我敬一杯，交个朋友。
        这单我先不跟，来，喝一个，生意长久。
        我先敬为敬，好房源不怕晚。
        这杯算我的，优惠仅限今晚。`),
      peng: L(`
        我……我先敬各位一杯，你们继续。
        我嘴笨，接不上，我喝酒行吧。
        容我想想啊，先干一杯，马上想好。
        那什么，大家辛苦了，我敬一个。`),
      miao: L(`
        我先观察一下，这杯敬大家。
        暂不处理，留观。来，喝一口。
        这轮我不发言，多喝温水，我喝这个。
        敬各位的肝，少熬点夜。`),
      kun: L(`
        红灯，我停一下，敬各位一杯汽水。
        这单我不抢，让给后面的，干了！
        等会儿再收拾你们，先喝一口！
        行行行，让你们先编，我喝着。`)
    },
    busted: {
      _: L(`
        行吧，编得急了点，瓶盖拿去。
        细节有出入，精神是真实的嘛。
        哎，差一点就圆过去了。
        假是假了点，好听不就行了？
        你们怎么这么较真，喝酒喝酒。
        我就想看看有没有人在认真听。`),
      qin: L(`
        鱼是假的，但我对钓鱼的感情是真的！
        跑了，又跑了！本来比这还大！
        这次算脱钩，下回给你们看照片。
        说少了，要是说{更大}条你们就信了！`),
      bao: L(`
        图片仅供参考，最终以实物为准嘛。
        这叫适度包装，行业惯例，行业惯例。
        付，我付，买卖不成仁义在。
        这套不满意？我手里还有一套更离谱的！`),
      peng: L(`
        我就说我不会撒谎吧，手心全是汗。
        对不起对不起，我也是第一次……第几次来着。
        被看出来了啊，我这脸藏不住事。
        那我写份检查行吗，瓶盖给你。`),
      miao: L(`
        嗯，误诊。瓶盖给你。
        看得挺准，考虑来我们科吗？
        夜班后遗症，记忆有偏差。
        好，我认。下次我换个语速。`),
      kun: L(`
        翻就翻！谁还没绕过路啊！
        行，这单算我取消，扣钱吧！
        你给我等着，下一段我盯死你！
        导航骗的我，这事不赖我！`),
      '_:恼火': L(`
        又是我？你们今晚是商量好的吧！
        今天这桌风水不对，我要换凳子！
        行，这一笔我记下了，走着瞧。
        气得我多吃了两串，瓶盖拿走！`)
    },
    solid: {
      _: L(`
        看清楚了没有？真的。来，付钱。
        早说了是真的，非不信。
        承让承让，瓶盖放桌上就行。
        我这人最大的缺点就是太诚实。
        真金不怕火炼，真牛不怕扎针。
        下回信我一次，能省不少瓶盖。`),
      qin: L(`
        看见没！这鱼，实打实的！
        我老秦钓的鱼，从来只会说小！
        这一口咬得瓷实吧？来，瓶盖。
        三十年老钓友，头一回被人质疑，付钱！`),
      bao: L(`
        看清楚了？诚信经营。来，付钱。
        实景拍摄，绝无虚假，欢迎复购。
        这位客户，看房费麻烦结一下。
        好评记得写长一点，谢谢老板。`),
      peng: L(`
        我说的是真的呀，我又不会骗人。
        那……那这瓶盖我就收下了啊。
        你看，我登记得清清楚楚的。
        没事没事，查一查也是应该的。`),
      miao: L(`
        检查结果正常。请到窗口缴费。
        我说过了，是真的。瓶盖。
        多疑容易失眠，早点休息。
        指标都在这儿，你自己看。`),
      kun: L(`
        看见没有！我阿坤从不绕路！
        让你急！急就得付空驶费！
        五星好评，外加瓶盖，谢谢！
        哈！就等你来拆这一手！`)
    },
    concede: {
      _: L(`
        行，这牛我服，你吹得比我真。
        算了，这段让你圆满，我认。
        吹到这个份上，不认都不礼貌。
        我认了，{目标}，今晚你最能说。
        这故事值这个价，老板给钱！
        服气，我连拆的力气都没有了。`),
      qin: L(`
        这条鱼让你钓走了，我老秦认。
        行家！{目标}，改天一起出船。
        竿都折了，不拉了，算你的。
        认了，这牛比我那条鱼还大。`),
      bao: L(`
        成交！这故事我愿意全款拿下。
        {目标}，来我们店吧，提成好商量。
        我认，这话术我得学回去。
        没毛病，这套直接过户给你。`),
      peng: L(`
        我听着像真的，放行，放行。
        不查了，{目标}看着就是好人。
        我认了，反正我也没听懂。
        行，我给你开门，慢走啊。`),
      miao: L(`
        没查出问题，可以出院了。
        我认。记录：{目标}，状态极佳。
        证据不足，我不拆。恭喜。
        这次算你健康，瓶盖找老板领。`),
      kun: L(`
        行行行，你赢了，终点到了下车吧！
        我阿坤难得服人，{目标}，算你一个！
        不拆了，再拆我油钱都没了！
        认了！但下一段你别想这么走！`)
    },
    heckle: {
      _: L(`
        老板，再来两瓶，{目标}要圆不回来了！
        你们听，隔壁桌都不说话了。
        这话我得录下来，明天当闹钟。
        {目标}，你喝口水再编，不着急。
        花生米呢？这段得配花生米听。
        气球都快顶到灯泡了，悠着点！`),
      qin: L(`
        {目标}，你这个大小，我一般放生。
        慢慢收线，{目标}，别急别急。
        这要是条鱼，我得叫三个人来抬。
        我就静静看着，浮漂在动了。`),
      bao: L(`
        {目标}，这段打包卖给我，我能翻倍。
        各位抓紧，这么好的故事不多了！
        就这口才，不卖房可惜了。
        听完别走，我这儿有套海景地下室。`),
      peng: L(`
        等会儿，刚才那句我还没反应过来。
        那个……我到底该信谁啊？
        {目标}说得真好，我记到登记本上。
        你们慢点说，我记不过来了。`),
      miao: L(`
        {目标}，你刚才眨了好几下眼睛。
        我听着呢，你们继续。
        血压都上来了，大家深呼吸。
        有意思，这个停顿我记下了。`),
      kun: L(`
        快点快点，后面的车都按喇叭了！
        {目标}你就编吧，我看你往哪儿拐！
        我开车都没你跑得远！
        谁来拆一下，急死我了！`),
      '_:恼火': L(`
        笑什么笑，等会儿就轮到你们了。
        我现在看谁都像在编。
        别得意，气球大了总要破的。
        今晚这桌，一句实话都没有。`),
      '_:得意': L(`
        今晚手气不错，老板，加个烤茄子！
        你们慢慢吹，我数瓶盖呢。
        状态来了，挡都挡不住。
        瓶盖太多，口袋都坠下去了。`),
      '_:焦虑': L(`
        我瓶盖不多了，你们下手轻点。
        再这么输，今晚要留下来洗碗了。
        让我缓缓，我得翻一次身。
        老板，能先赊着吗？我快翻盘了。`)
    },
    peek: {
      _: L(`
        老板，这两个瓶盖你拿着，我就看一个角。
        哎，牌掉了，我帮你扶一下。
        借光借光，我瞄一眼就好。
        别动，你牌上有只蚊子。
        我就看一张，看完绝不声张。
        风大，我替你把牌按住。
        {目标}，你去拿双筷子，牌我帮你看着。`),
      qin: L(`提一下竿，看看钩上挂的什么。`), bao: L(`买房还得看样板间呢，我先验一眼。`), peng: L(`例行检查，请打开一个角。`),
      miao: L(`{目标}，张嘴，我看一眼就好。`), kun: L(`看一眼后视镜，不耽误开车！`)
    },
    call_peek: { _: L(`
      我刚才瞄见了，{目标}，别藏了，翻吧。
      两个瓶盖花得值，这里头有假的，翻开。
      不好意思，我看见了，{目标}，亮牌。
      那只角我看得清清楚楚，拆！
      蚊子没看见，假牌倒看见一张。
      证据确凿，{目标}，这回赖不掉了。`) },
    bet_fake: { _: L(`
      我押假的，这口气不对。
      假的，瓶盖搁这儿了。
      我跟一手，赌它是编的。
      这要是真的，我把签子吃了，押假。
      听着像临时编的，我押假。
      押假，我刚才看见有人手抖了。
      我站拆台的这边，押假。
      假的吧？我出点瓶盖凑个热闹。`) },
    bet_true: { _: L(`
      我押真的，这回像实话。
      真的，拆台的要赔了。
      我信这一手，瓶盖搁这儿。
      押真，编的人没这么稳。
      听着离谱，可我觉得是真的。
      拆急了吧，我押真。
      我站吹牛的这边，押真。
      这手底气挺足，押真的。`) },
    right: { _: L(`
      我就说吧，一听就不对劲。
      谢了{目标}，这几个瓶盖正好买串。
      耳朵还是好使的，收钱收钱。
      一针见效，气球都没来得及叫。
      故事不错，下次记得带真牌。
      {目标}，这一口气差了那么一点点。`) },
    wrong: { _: L(`
      居然是真的？这世道我看不懂了。
      好吧，是我心眼小了，瓶盖给你。
      这都能是真的？我去洗把脸。
      手快了手快了，这个算学费。
      {目标}，你说真话怎么也这么像假的。
      认栽，下回我先喝口水再开口。`) }
  };

  const pick = (arr, rng) => arr[Math.floor(rng() * arr.length)];
  const fill = (t, slots) => t.replace(/\{([^}]+)\}/g, (m, k) => slots[k] != null ? String(slots[k]) : m);
  const len = s => Array.from(s).length;
  const CN = ['零', '一', '两', '三', '四', '五', '六', '七', '八', '九', '十'];
  const cn = n => CN[n] || String(n);

  /* 最近用过的模板：同席 12 句、全桌 6 句 */
  function recent(view, seat) {
    const set = new Set(); let mine = 0, all = 0;
    for (let i = view.log.length - 1; i >= 0 && (mine < 12 || all < 6); i--) {
      const e = view.log[i];
      if (e.seat < 0 || !e.data || !e.data.tpl) continue;
      if (all < 6 || (e.seat === seat && mine < 12)) set.add(e.data.tpl);
      all++; if (e.seat === seat) mine++;
    }
    return set;
  }

  function line(intent, personaId, mood, slots, view, seat, rng) {
    const bank = LINES[intent], used = recent(view, seat);
    const keys = [personaId + ':' + mood, '_:' + mood, personaId, '_'];
    let tiers = keys.filter(k => bank[k]);
    if (rng() < 0.3) tiers = ['_', ...tiers.filter(k => k !== '_')];
    else if (tiers.length > 1 && tiers[0].includes(':') && rng() < 0.5) tiers.push(tiers.shift());
    const make = (k, i) => ({ tpl: intent + '/' + k + '/' + i, text: fill(bank[k][i], slots) });
    const ok = o => !/[{}]/.test(o.text) && len(o.text) <= 45;
    for (const k of tiers) {
      const c = bank[k].map((_, i) => make(k, i)).filter(o => ok(o) && !used.has(o.tpl));
      if (c.length) return pick(c, rng);
    }
    return pick(bank._.map((_, i) => make('_', i)).filter(ok), rng);
  }

  const storySlots = st => ({ 主: st.hero, 地: st.place, 物: st.item, 数: st.num });
  const clauseText = (topic, id, story) => {
    const b = D.STORIES[topic], [t, i] = id.split(':');
    return fill(t === 'o' ? b.open[+i] : b.up[+t][+i], storySlots(story));
  };

  /* 生成一句接龙。返回 {text, tpl, clauses}，clauses 供完整段子复用 */
  function storyLine(view, seat, k, tone, rng, avoid) {
    const b = D.STORIES[view.topic], first = !view.last, v = view.V + k, tier = v <= 4 ? 0 : v <= 8 ? 1 : 2;
    const usedAt = {};
    view.log.forEach((e, n) => (e.data && e.data.clauses || []).forEach(c => {
      usedAt[e.data.topic + c] = e.round === view.round ? Infinity : n + 1;
    }));
    (avoid || []).forEach(c => { usedAt[view.topic + c] = Infinity; });
    // 新鲜的优先；整局用尽时取最久未用的，同一段内绝不重复
    const fresh = (list, pre) => {
      const c = list.map((_, i) => pre + ':' + i).sort((x, y) => (usedAt[view.topic + x] || 0) - (usedAt[view.topic + y] || 0));
      const base = usedAt[view.topic + c[0]] || 0;
      const same = c.filter(x => (usedAt[view.topic + x] || 0) === base);
      if (base < Infinity && same.length >= 2) return same;
      // 这一档快用尽：只留本段没用过的，不够就向其他档借
      let left = c.filter(x => usedAt[view.topic + x] !== Infinity).slice(0, 3);
      if (left.length < 2) left = left.concat(b.up.flatMap((a, t) => a.map((_, i) => t + ':' + i)).filter(x => !left.includes(x) && usedAt[view.topic + x] !== Infinity).slice(0, 3));
      return left.length ? left : c.slice(0, 3);
    };
    const A = first ? fresh(b.open, 'o') : fresh(b.up[tier], tier), B = fresh(b.up[first ? 0 : tier], first ? 0 : tier);
    const used = recent(view, seat), pid = view.seats[seat].human ? '' : view.seats[seat].persona;
    let shells = [];
    ['_', pid].forEach(p => (SHELLS[tone][p] || []).forEach((t, i) => {
      const cont = t[0] === '+';
      if (cont && (first || view.last.seat === seat)) return;
      const o = { tpl: 'shell/' + tone + '/' + p + '/' + i, t: cont ? t.slice(1).trim() : t };
      shells.push(o); if (p !== '_') shells.push(o);
    }));
    const fs = shells.filter(s => !used.has(s.tpl)); if (fs.length) shells = fs;
    const up = view.last ? view.seats[view.last.seat].name : '';
    let best = null;
    for (let n = 0; n < 40; n++) {
      const ids = [pick(A, rng)];
      if (k >= 2 && n < 32) { const y = pick(B, rng); if (y === ids[0]) continue; ids.push(y); }
      const txt = ids.map(c => clauseText(view.topic, c, view.story));
      const c = (k === 3 ? '从头到尾我都在场，' : '') + txt.join(pick(k === 3 ? ['，'] : ['，后来', '，还有，', '，而且'], rng));
      const sh = pick(shells, rng), text = fill(sh.t, { c, 上家: up });
      best = { text, tpl: sh.tpl, clauses: ids };
      if (len(text) <= 45) break;
    }
    return best;
  }

  /* 把一段的全部句子连成小故事 */
  function fullStory(h) {
    const parts = h.plays.map(p => {
      if (p.custom || !p.clauses.length) return p.name + '插了一句：「' + p.text + '」';
      return p.clauses.map(c => clauseText(h.topic, c, h.story)).join('，') + '。';
    });
    return { title: '《' + h.story.hero + '与' + h.story.item + '》', body: parts.join(''), end: h.ending };
  }

  function count() {
    let n = 0;
    Object.values(LINES).forEach(b => Object.values(b).forEach(a => { n += a.length; }));
    Object.values(SHELLS).forEach(b => Object.values(b).forEach(a => { n += a.length; }));
    Object.values(D.STORIES).forEach(b => { n += b.open.length + b.bust.length + b.solid.length + b.perfect.length + b.up.reduce((x, a) => x + a.length, 0); });
    return n;
  }

  NS.dialogue = { line, storyLine, fullStory, clauseText, fill, cn, count, LINES, SHELLS };
})(typeof window !== 'undefined' ? window : globalThis);

/* 真浏览器冒烟测试（可选）：node test/browser.js [截图目录]
   零依赖，直接用本机 Chrome 的调试协议。找不到 Chrome 时用环境变量 CHROME 指定。 */
'use strict';
const { spawn } = require('child_process'), fs = require('fs'), os = require('os'), path = require('path'), assert = require('assert');
const bin = process.env.CHROME || ['/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'].find(f => fs.existsSync(f));
if (!bin) { console.log('没有找到 Chrome，跳过'); process.exit(0); }
const shots = process.argv[2], dir = fs.mkdtempSync(path.join(os.tmpdir(), 'chuiniu-')), sleep = ms => new Promise(r => setTimeout(r, ms));
const page = 'file://' + path.resolve(__dirname, '../index.html');
const chrome = spawn(bin, ['--headless=new', '--no-sandbox', '--disable-gpu', '--remote-debugging-port=0', '--user-data-dir=' + dir, 'about:blank'], { stdio: 'ignore' });

(async () => {
  const f = path.join(dir, 'DevToolsActivePort'); for (let i = 0; i < 150 && !(fs.existsSync(f) && fs.readFileSync(f, 'utf8').includes('\n')); i++) await sleep(100);
  const port = fs.readFileSync(f, 'utf8').split('\n')[0], tab = (await (await fetch('http://127.0.0.1:' + port + '/json')).json()).find(t => t.type === 'page');
  const ws = new WebSocket(tab.webSocketDebuggerUrl), wait = {}, errors = []; let id = 0; await new Promise(r => { ws.onopen = r; });
  ws.onmessage = m => {
    const d = JSON.parse(m.data); if (d.id) { wait[d.id](d); delete wait[d.id]; }
    if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception ? d.params.exceptionDetails.exception.description : d.params.exceptionDetails.text);
    if (d.method === 'Network.requestWillBeSent' && !/^(file|data|about):/.test(d.params.request.url)) errors.push('意外的网络请求 ' + d.params.request.url);
  };
  const cmd = (method, params) => new Promise(r => { wait[++id] = r; ws.send(JSON.stringify({ id, method, params: params || {} })); });
  const js = async e => { const r = (await cmd('Runtime.evaluate', { expression: e, returnByValue: true })).result; if (r.exceptionDetails) throw new Error(e + ' → ' + r.exceptionDetails.exception.description); return r.result.value; };
  const until = async (e, what, ms) => { for (let t = Date.now(); Date.now() - t < (ms || 20000); await sleep(40)) if (await js(e)) return; throw new Error('等不到：' + what); };
  const size = (w, h) => cmd('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 900 });
  const shot = async n => { if (!shots) return; fs.mkdirSync(shots, { recursive: true }); await sleep(250); fs.writeFileSync(path.join(shots, n + '.png'), Buffer.from((await cmd('Page.captureScreenshot')).result.data, 'base64')); };
  const key = async k => { await cmd('Input.dispatchKeyEvent', { type: 'keyDown', key: k, text: k }); await cmd('Input.dispatchKeyEvent', { type: 'keyUp', key: k }); };
  const load = async () => { await cmd('Page.navigate', { url: page }); await until("!!(window.ChuiNiu && ChuiNiu.ui && document.readyState === 'complete')", '页面加载'); };
  const begin = (seat, seed) => js(`document.querySelector('[name=seat][value="${seat}"]').click(); document.getElementById('seed').value='${seed}'; document.getElementById('setup').requestSubmit()`);
  const speed = v => js(`(() => { const x = document.getElementById('speed'); x.value = '${v}'; x.onchange(); })()`);
  const fits = async n => assert.equal(await js('document.documentElement.scrollWidth <= innerWidth'), true, n + ' 横向溢出');
  const click = t => js(`(() => { const b = [...document.querySelectorAll('#panel button, dialog[open] button')].find(x => x.firstChild && x.firstChild.textContent.startsWith('${t}') && !x.disabled); if (!b) throw new Error('没有按钮 ${t}'); b.click(); })()`);
  const S = 'ChuiNiu.ui.state', myTurn = `${S}.g && !${S}.queue.length && ${S}.g.turn >= 0 && ${S}.g.seats[${S}.g.turn].human`;
  await cmd('Page.enable'); await cmd('Runtime.enable'); await cmd('Network.enable');

  // 1. 手机观战 → 中途上桌
  await size(360, 740); await load(); await fits('开局页'); await shot('home-360');
  await begin(-1, 'demo'); await speed(4); await until(`${S}.g.round >= 2`, '观战推进到第 2 段', 60000); await fits('观战'); await shot('watch-360');
  await js("document.getElementById('btnSit').click()"); await shot('sit-360'); await js("document.querySelector('#askBtns button').click()");
  assert.equal(await js(`${S}.g.seats.filter(x => x.human).length`), 1); console.log('  ✓ 观战推进，中途上桌');

  // 2. kk 用快捷键和按钮打到终局，途中押注、问参谋、刷新续局
  await speed(0); const did = {}; let resumed = false;
  for (let n = 0; n < 400 && !(await js(`${S}.ended`)); n++) {
    await until(`${S}.ended || ${S}.gate || (${myTurn})`, '轮到 kk');
    if (await js(`${S}.ended`)) break;
    if (await js(`${S}.gate`)) { did.gate = 1; await key('w'); continue; }
    const st = JSON.parse(await js(`JSON.stringify({ phase: ${S}.g.phase, round: ${S}.g.round, types: ChuiNiu.game.legalActions(${S}.g, ${S}.g.turn).map(a => a.type) })`));
    if (!resumed && st.round >= 4) {
      const before = await js(`JSON.stringify(${S}.g)`); await load(); assert.equal(await js("document.getElementById('btnResume').hidden"), false); await shot('resume-360');
      await js("document.getElementById('btnResume').click()"); assert.equal(await js(`JSON.stringify(${S}.g)`), before); resumed = true; console.log('  ✓ 刷新后续局，局面一致'); continue;
    }
    if (st.phase === 'bet') {
      assert.equal(await js(`document.getElementById('panel').textContent.includes('押')`), true);
      if (!did.bet) { await fits('押注'); await shot('bet-360'); } did.bet = (did.bet || 0) + 1; await key(did.bet % 3 ? (did.bet % 2 ? 'j' : 'z') : 'x'); continue;
    }
    if (st.types.includes('peek') && !did.peek) { await key('p'); did.peek = 1; assert.match(await js("document.querySelector('.advice').textContent"), /瞄到/); assert.match(await js("document.getElementById('stream').lastElementChild.textContent"), /仅你可见/); await fits('偷瞄'); await shot('peek-360'); continue; }
    if (!did.advise) { await key('h'); assert.match(await js("document.querySelector('.advice').textContent"), /建议/); await fits('参谋'); await shot('advise-360'); did.advise = 1; }
    if (n % 4 === 3) { await click('替我决定'); continue; }
    if (st.types.includes('play')) {
      const c = await js("document.querySelectorAll('[data-card][aria-pressed=true]').length"); if (!c) { await key('1'); await key('2'); }
      await key('w'); assert.match(await js("document.querySelector('#panel .tip').textContent"), /打出 [123] 张/); if (!did.say) { await fits('选台词'); await shot('say-360'); did.say = 1; } await key('3'); await key('w');
    } else await key('c');
  }
  assert(await js(`${S}.ended`)); assert(resumed && did.bet && did.gate && did.peek); assert(await js("Object.keys(JSON.parse(localStorage.getItem('chuiniu-v1')).badges).includes('first')")); await fits('终局'); await shot('end-360');
  assert.equal(await js("localStorage.getItem('chuiniu-save-v3')"), null); console.log('  ✓ kk 打完整局：押注 ' + did.bet + ' 次、参谋、偷瞄、快捷键、徽章、结账');

  // 3. 翻牌前盘面不泄露结果；电脑布局
  await size(1280, 800); await load(); await begin(2, 'desk'); await speed(0);
  await until(`${S}.gate || (${myTurn})`, '电脑版轮到 kk'); await fits('电脑版'); await shot('desk-1280');
  await size(320, 640); await sleep(100); await shot('kk-320'); assert((await js("document.getElementById('stream').clientHeight")) >= 100, '故事流被面板挤没了'); await fits('320 宽');
  await load(); await size(1280, 800); await begin(-1, 'leak'); await speed(4);
  let leaks = 0, frames = 0;
  for (let i = 0; i < 600 && frames < 40; i++) {
    const x = await js(`(() => { const s = ${S}; return [s.queue.some(e => e.data.ev === 'result'), s.show.phase === 'settle' || s.show.history.length === s.g.history.length]; })()`);
    if (x[0]) { frames++; if (x[1]) leaks++; } await sleep(30);
  }
  assert(frames > 0); assert.equal(leaks, 0); await shot('watch-1280'); console.log('  ✓ 翻牌前盘面不提前泄露结果');

  // 4. 全 AI 自动打完并连播下一局
  await js("document.getElementById('btnView').click()"); await speed(0); await until(`${S}.ended`, '全 AI 终局', 60000); await shot('end-1280'); const no = await js(`${S}.no`);
  await js("document.getElementById('auto1').click()"); await until(`${S}.no > ${no}`, '自动连播', 15000); console.log('  ✓ 全 AI 打完一局并自动连播');
  assert.deepEqual(errors, []); console.log('浏览器测试全部通过，无报错、无网络请求');
})().then(() => 0, e => { console.error(e); return 1; }).then(c => { chrome.once('exit', () => { try { fs.rmSync(dir, { recursive: true, force: true }); } catch (e) { /* 忽略 */ } process.exit(c); }); chrome.kill(); });

// From repo root: npm install --no-save playwright-core@1.66.1 && node --test tests/*.test.cjs
// Requires Chrome. The temporary server exposes only the app's static assets.
const {test, before, after} = require('node:test');
const assert = require('node:assert/strict');
const {createServer} = require('node:http');
const {readFileSync} = require('node:fs');
const {chromium} = require('playwright-core');
const server = createServer((req, res) => {
  const path = req.url.split('?')[0].slice(1) || 'index.html';
  if (path === 'seed.html') return res.writeHead(200, {'Content-Type':'text/html'}).end('<!doctype html>');
  const types = {html:'text/html', js:'text/javascript', png:'image/png', svg:'image/svg+xml', webmanifest:'application/manifest+json'};
  if (!/^[\w.-]+$/.test(path) || !types[path.split('.').pop()]) return res.writeHead(404).end();
  try {
    const file = readFileSync(path);
    res.setHeader('Content-Type', types[path.split('.').pop()]);
    res.end(file);
  } catch { res.writeHead(404).end(); }
});
let browser, url;
before(async () => {
  await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
  url = 'http://localhost:' + server.address().port + '/';
  browser = await chromium.launch({channel:'chrome'});
});
after(async () => { await browser?.close(); server.close(); });
async function openApp(t, hash='') {
  const page = await browser.newPage({locale:'zh-CN'});
  t.after(() => page.close());
  page.setDefaultTimeout(5000);
  await page.goto(url+'index.html');
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  await page.goto(url+hash);
  return page;
}
test('activation cleans up only this app and preserves offline use', async t => {
  const page = await browser.newPage();
  t.after(() => page.close());
  page.setDefaultTimeout(5000);
  await page.goto(url+'seed.html');
  await page.evaluate(async prefix => {
    await caches.open(prefix+'0');
    await caches.open('neighbor-v1');
  }, prefix);
  await page.goto(url);
  await page.waitForFunction(() => navigator.serviceWorker.controller);
  const keys = await page.evaluate(() => caches.keys());
  assert.ok(keys.includes('neighbor-v1'));
  assert.ok(!keys.includes(prefix+'0'));
  await page.context().setOffline(true);
  assert.equal((await page.reload()).status(), 200);
});
const prefix = 'gymlog-v';
test('alt keeps finished sets on the original and carries remaining sets forward', async t => {
  const p = await openApp(t);
  await p.click('[data-a=startTpl][data-id=t_b_ul]');
  const card = '.card[data-ei="1"] ';
  const exercises = () => p.evaluate(() => JSON.parse(localStorage.gymlog_v1).active.exercises);
  await p.click(card+'[data-a=done]');
  const before = (await exercises())[1];
  await p.click(card+'[data-a=swapAlt]');
  const [,old,next] = await exercises();
  assert.equal(old.exId, before.exId);
  assert.deepEqual(old.sets,[before.sets[0]]);
  assert.equal(next.exId,before.alts[1]);
  assert.deepEqual(next.sets.map(s=>[s.n,s.done]),[[1,false],[2,false],[3,false]]);
  await p.click('.card[data-ei="2"] [data-a=swapAlt]');
  assert.equal((await exercises()).length,6);
  await p.reload();
  assert.deepEqual((await exercises())[1],old);
});
test('manual update keeps other apps and offline assets', async t => {
  const p = await openApp(t);
  await p.evaluate(async () => { await caches.open('neighbor-v1'); });
  await Promise.all([p.waitForEvent('load'), p.evaluate(() => { A.update(); })]);
  assert.ok(await p.evaluate(() => caches.has('neighbor-v1')));
  await p.context().setOffline(true);
  assert.equal((await p.reload()).status(),200);
});
test('the remaining superset stays paired after switching', async t => {
  const p=await openApp(t);
  await p.click('[data-a=startTpl][data-id=t_b_ul]');
  const card='.card[data-ei="3"] ';
  await p.click(card+'[data-a=done]');
  await p.click(card+'[data-a=swapAlt]');
  const [old,next,partner]=await p.evaluate(()=>JSON.parse(localStorage.gymlog_v1).active.exercises.slice(3));
  assert.ok(!old.ss);
  assert.ok(next.ss);
  assert.equal(next.sets.length,2);
  assert.equal(partner.exId,'b32');
});
test('resume never blurs a newly focused field or keeps stale keyboard state', async t => {
  const p = await openApp(t);
  await p.setViewportSize({width:390,height:844});
  await p.click('[data-a=startTpl][data-id=t_b_ul]');
  await p.evaluate(() => {
    window.dispatchEvent(new Event('pagehide'));
    window.dispatchEvent(new Event('pageshow'));
    document.querySelector('input[data-f=w]').focus();
  });
  await p.waitForTimeout(500);
  assert.ok(await p.evaluate(() => document.activeElement.matches('input[data-f=w]')));
  await p.evaluate(() => {
    window.dispatchEvent(new Event('pagehide'));
    window.dispatchEvent(new Event('pageshow'));
  });
  await p.waitForSelector('#tabs');
  assert.equal(await p.evaluate(() => document.body.classList.contains('kb')),false);
});
test('keyboard layout reaches the bottom of a panned visual viewport', async t => {
  const p = await openApp(t);
  await p.setViewportSize({width:390,height:844});
  await p.click('[data-a=startTpl][data-id=t_a_ul]');
  const field = p.locator('input[data-f=r]').first();
  await field.focus();
  const layout = async (height, offsetTop, pageTop, scrollEvent = false) => p.evaluate(values => {
    const v = window.visualViewport;
    for (const key of ['height', 'offsetTop', 'pageTop']) {
      Object.defineProperty(v, key, {configurable:true, value:values[key]});
    }
    if (values.scrollEvent) window.dispatchEvent(new Event('scroll'));
    else v.dispatchEvent(new Event('resize'));
    const main = document.querySelector('main').getBoundingClientRect();
    return [main.bottom + window.scrollY, getComputedStyle(document.querySelector('#tabs')).display];
  }, {height, offsetTop, pageTop, scrollEvent});
  assert.deepEqual(await layout(480, 0, 0), [480, 'none']);
  // The keyboard height is unchanged when iOS pans to reveal the field.
  assert.deepEqual(await layout(480, 180, 180), [660, 'none']);
  // A layout viewport scroll can also move the visible bottom independently of offsetTop.
  assert.deepEqual(await layout(480, 180, 230, true), [710, 'none']);
  await field.fill('12');
  assert.equal(await p.evaluate(() => S.active.exercises[0].sets[0].r), 12);
  await field.blur();
  await layout(844, 0, 0);
  await p.waitForSelector('#tabs');
  assert.equal(await p.locator('#tabs').evaluate(el => el.getBoundingClientRect().bottom), 844);
});
test('music mode has a single quiet foreground cue and no media playback',async t=>{
  const p=await openApp(t);
  await p.evaluate(()=>{
    window.plays=0;window.cues=[];
    HTMLMediaElement.prototype.play=()=>{window.plays++; return Promise.resolve()};
    AudioBufferSourceNode.prototype.start=function(){
      if(this.buffer.length>1) window.cues.push([this.buffer.duration,Math.max(...this.buffer.getChannelData(0))]);
    };
  });
  await p.click('[data-a=startTpl][data-id=t_b_ul]');
  await p.click('.card[data-ei="1"] [data-a=done]');
  await p.evaluate(()=>{S.timer.end=Date.now()-20;renderTimer();renderTimer()});
  await p.waitForFunction(()=>window.cues.length===1);
  const [plays,cues]=await p.evaluate(()=>[window.plays,window.cues]);
  assert.equal(plays,0);
  assert.ok(cues[0][0]<0.7 && cues[0][1]>0 && cues[0][1]<0.25);
  await p.evaluate(()=>{
    startTimer(90);
    window.dispatchEvent(new Event('pagehide'));
    S.timer.end=Date.now()-100;
    window.dispatchEvent(new Event('pageshow'));
  });
  await p.waitForTimeout(600);
  assert.deepEqual(await p.evaluate(()=>[window.plays,window.cues.length,S.timer.alerted]),[0,1,true]);
});
test('legacy playback mode migrates once and respects later choices',async t=>{
  const p=await openApp(t);
  assert.deepEqual(await p.evaluate(()=>{
    const legacy=sound=>migrate({settings:{sound}}).settings.sound;
    const state=migrate({settings:{sound:'bg'}});
    state.settings.sound='bg';
    return [legacy('bg'),legacy('clock'),legacy('off'),migrate(state).settings.sound];
  }),['mix','clock','off','bg']);
});
test('resume preserves list scroll and keeps bars in flow across resizes',async t=>{
  const p=await openApp(t);
  await p.setViewportSize({width:390,height:844});
  await p.click('[data-a=startTpl][data-id=t_b_ul]');
  await p.click('.card[data-ei="1"] [data-a=done]');
  for(const [width,height] of [[320,568],[390,844],[844,390]]){
    await p.setViewportSize({width,height});
    await p.evaluate(()=>{
      document.querySelector('main').scrollTop=320;
      window.dispatchEvent(new Event('pagehide'));
      window.dispatchEvent(new Event('pageshow'));
    });
    await p.waitForTimeout(380);
    const dims=await p.evaluate(()=>{
      const rect=s=>document.querySelector(s).getBoundingClientRect();
      return [scrollY,document.querySelector('main').scrollTop,rect('header').top,
        rect('main').bottom<=rect('#timer').top,rect('#timer').bottom<=rect('#tabs').top,
        rect('#tabs').bottom,document.documentElement.scrollWidth];
    });
    assert.deepEqual(dims,[0,320,0,true,true,height,width]);
  }
});
test('comparison aligns working sets and excludes estimates, changed weights and extra sets', async t => {
  const p = await openApp(t);
  const results = await p.evaluate(() => {
    const set = (w,r,opts={}) => ({w,r,done:true,...opts});
    const prev = {sets:[set(45,9),set(45,8),set(45,7,{est:true}),set(50,5),set(45,7)]};
    const now = [set(20,5,{warm:true}),set(45,10),set(45,9),set(45,9),set(45,8),set(45,8,{est:true}),set(45,9)];
    return [compareSets({},now,prev),compareSets({timed:true},[set(45,6)],prev,1),compareSets({},now,null)];
  });
  assert.deepEqual(results,['同重量 · 2 组比上次 +2次','同重量 · 1 组比上次 −2秒','']);
});
test('A day targets use a per-set cap, never recommend on estimated or mixed loads', async t => {
  const p = await openApp(t);
  await p.click('[data-a=startTpl][data-id=t_a_ul]');
  const card='.card[data-ei="0"] ';
  assert.match(await p.innerText(card+'.feedback'),/75 kg · 4×10/);
  const hints=await p.evaluate(()=>{
    const w=S.active,e=w.exercises[0],ex=exById(e.exId);
    const hint=()=>goalHint(w,ex);
    e.sets.forEach(s=>Object.assign(s,{w:75,r:10,done:true}));
    const met=hint();
    e.sets[0].r=11;e.sets[1].r=9;
    const gap=hint();
    e.sets[1].r=10;e.sets[0].est=true;
    const estimate=hint();
    delete e.sets[0].est;e.sets[0].w=80;
    return [met,gap,estimate,hint()];
  });
  assert.match(hints[0],/考虑加重/);
  assert.match(hints[1],/还差 1 次/);
  assert.doesNotMatch(hints.slice(2).join(''),/加重/);
});
test('custom goal persists, completed card and summary show progress, finish creates a snapshot',async t=>{
  const p=await openApp(t);
  await p.setViewportSize({width:375,height:812});
  await p.click('[data-a=startTpl][data-id=t_b_ul]');
  const card='.card[data-ei="0"] ';
  await p.click(card+'[data-a=exMenu]');
  await p.click('[data-v=goal]');
  await p.fill('.dlg input','1x10');
  await p.click('[data-v=input]');
  await p.reload();
  assert.match(await p.innerText(card+'.feedback'),/1×10/);
  await p.evaluate(()=>{
    const e=S.active.exercises[0];
    e.sets=[{n:1,w:20,r:10,done:false}];
    S.active.exercises=[e];
    S.workouts=[{id:'past',start:Date.now()-86400000,end:Date.now()-86000000,exercises:[{exId:e.exId,sets:[{n:1,w:20,r:8,done:true}]}]}];
    render();
  });
  await p.click(card+'[data-a=done]');
  for (const sel of ['.done-card','.sheet']) {
    if(sel==='.sheet') await p.evaluate(()=>A.finish(null,null,true));
    assert.match(await p.innerText(sel),/比上次 \+2次/);
    assert.match(await p.innerText(sel),/可考虑加重/);
  }
  assert.deepEqual(await p.evaluate(async()=>{const [r]=await snapshotStore('list');return [r.reason,r.data.workouts.length,r.data.active]}),['finish',2,null]);
});
test('keep newest five, restore after reload, and undo restore without changing export reminder',async t=>{
  const p=await openApp(t);
  await p.evaluate(async()=>{
    for(let i=0;i<6;i++){S.settings.rest=60+i; await takeSnapshot('manual')}
    S.settings.rest=90;save();
  });
  await p.reload();
  await p.click('[data-tab=settings]');
  await p.click('[data-a=snapshots]');
  await p.waitForSelector('[data-restore]');
  assert.equal(await p.locator('[data-restore]').count(),5);
  await p.click('[data-restore="4"]');
  await p.click('[data-v=ok]');
  await p.waitForSelector('.ov',{state:'detached'});
  assert.deepEqual(await p.evaluate(async()=>[S.settings.rest,S.settings.lastBackup,(await snapshotStore('list'))[0].data.settings.rest]),[61,null,90]);
  await p.click('[data-a=snapshots]');
  await p.click('[data-restore="0"]');
  await p.click('[data-v=ok]');
  await p.waitForSelector('.ov',{state:'detached'});
  assert.equal(await p.evaluate(()=>S.settings.rest),90);
});
test('failed snapshot lets user cancel before import, retaining current data',async t=>{
  const p=await openApp(t);
  await p.evaluate(()=>{
    snapshotStore=async()=>{throw new Error('quota')};
    const data=defState();data.settings.rest=77;
    window.importResult=importText(JSON.stringify({app:'gymlog',data}));
  });
  await p.click('[data-v=ok]');
  await p.waitForSelector('.dlg:has-text("未能创建快照")');
  await p.click('[data-v=no]');
  assert.equal(await p.evaluate(()=>window.importResult),false);
  assert.equal(await p.evaluate(()=>S.settings.rest),90);
});
test('delete workout creates a recoverable snapshot and erase removes all copies',async t=>{
  const p=await openApp(t);
  await p.evaluate(()=>{
    S.workouts=[{id:'past',start:Date.now()-86400000,end:Date.now()-86000000,exercises:[{exId:'b16',sets:[{n:1,w:20,r:8,done:true}]}]}];
    save();
  });
  await p.click('[data-tab=history]');
  await p.click('[data-a=hOpen]');
  await p.click('[data-x=del]');
  await p.click('[data-v=ok]');
  await p.waitForSelector('.ov',{state:'detached'});
  assert.equal(await p.evaluate(()=>S.workouts.length),0);
  await p.click('[data-tab=settings]');
  await p.click('[data-a=snapshots]');
  await p.click('[data-restore="0"]');
  await p.click('[data-v=ok]');
  await p.waitForSelector('.ov',{state:'detached'});
  assert.equal(await p.evaluate(()=>S.workouts[0].id),'past');
  await p.click('[data-a=wipe]');
  await p.click('[data-v=ok]');
  await p.click('[data-v=ok]');
  await p.waitForFunction(()=>S.workouts.length===0);
  assert.equal(await p.evaluate(async()=>(await snapshotStore('list')).length),0);
});

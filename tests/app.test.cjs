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

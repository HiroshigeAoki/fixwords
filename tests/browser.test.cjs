const { test, before, after, describe } = require('node:test');
const assert = require('node:assert/strict');
const { setup, start, edit, problems } = require('./helper.cjs');
describe("browser behaviour", () => {
let env;
before(async () => {
  try { env = await setup(); } catch (err) { console.error(err.message); throw err; }
});
after(async () => { if (env) await env.close(); });
async function open(name = 'en', options = {}, init) {
  const context = await env.browser.newContext(options);
  if (init) await context.addInitScript(init);
  const page = await context.newPage();
  page.errors = problems(page);
  await page.goto(env.base + '/' + name + '.html');
  return page;
}
async function done(page) { assert.deepEqual(page.errors, []); await page.context().close(); }
test('script at the top of body waits for the whole page and a later meta tag', async () => {
  const p = await open();
  await p.route('**/top.html', route => route.fulfill({contentType:'text/html; charset=utf-8', body:
    '<html lang="en"><head></head><body><script src="/fixwords.js"></script>' +
    '<meta name="fixwords" content=\'{"lang":"ja"}\'><h1>Title</h1><p id="late">Late wording</p></body></html>'}));
  await p.goto(env.base + '/top.html');
  assert.equal(await p.locator('#fixwords-title').textContent(), '✎ 文言を直す');
  await p.locator('#fixwords-bar button').first().click();
  assert.equal(await p.locator('#late').getAttribute('contenteditable'), 'plaintext-only');
  await done(p);
});
test('self enabling, head/body placement, duplicate load and metadata defaults', async () => {
  for (const name of ['en','head']) {
    const p = await open(name);
    assert.equal(await p.locator('#fixwords-title').textContent(), '✎ Fix wording');
    await p.addScriptTag({ url: '/fixwords.js' });
    assert.equal(await p.locator('#fixwords-bar').count(), 1);
    await done(p);
  }
  for (const content of ['', 'on', '{broken']) {
    const p = await open();
    await p.route('**/defaults.html', route => route.fulfill({contentType:'text/html; charset=utf-8', body:
      '<html lang="en"><head><meta name="fixwords" content="' + content +
      '"></head><body><p>Sample wording</p><script src="/fixwords.js"></script></body></html>'}));
    await p.goto(env.base + '/defaults.html');
    assert.equal(await p.locator('#fixwords-title').textContent(), '✎ Fix wording');
    await done(p);
  }
});
test('hide tucks the bar into the pen button while editing stays on, and the pen brings it back', async () => {
  for (const lang of ['en','ja']) {
    const p = await open(lang);
    const hide = p.locator('#fixwords-hide');
    assert.equal(await hide.isVisible(), false);
    await start(p);
    assert.equal(await hide.textContent(), lang === 'en' ? 'Hide' : '隠す');
    await edit(p);
    await hide.click();
    assert.equal(await p.locator('#fixwords-bar').isVisible(), false);
    assert.equal(await p.locator('#fixwords-handle').isVisible(), true);
    assert.equal(await p.locator('#fixwords-badge').textContent(), '1');
    assert.equal(await p.evaluate(() => document.activeElement.id), 'fixwords-handle');
    // Still editing: the text stays editable and new edits count on the badge.
    assert.equal(await p.locator('#dup2').getAttribute('contenteditable'), 'plaintext-only');
    await edit(p, '#dup1', 'Fresh rolls');
    assert.equal(await p.locator('#fixwords-badge').textContent(), '2');
    // Hiding is not closing: nothing is stored as closed, and a reload shows the bar again.
    assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('fixwords:' + location.pathname)).closed), false);
    await p.locator('#fixwords-handle').click();
    assert.equal(await p.locator('#fixwords-bar').isVisible(), true);
    assert.equal(await p.locator('#fixwords-handle').isVisible(), false);
    assert.equal(await p.evaluate(() => document.activeElement.id), 'fixwords-hide');
    assert.match(await p.locator('#fixwords-status').textContent(), /2/);
    assert.equal(await p.locator('#dup2').getAttribute('contenteditable'), 'plaintext-only');
    // The cross keeps its meaning: it closes the bar and ends editing.
    await p.locator('#fixwords-close').click();
    assert.equal(await p.locator('#dup2').getAttribute('contenteditable'), null);
    await p.locator('#fixwords-handle').click();
    assert.equal(await p.locator('#fixwords-bar').isVisible(), true);
    assert.equal(await p.locator('#dup2').getAttribute('contenteditable'), null);
    await done(p);
  }
});
test('hide on a phone keeps the room under the text, so the page does not jump', async () => {
  const p = await open('en', { viewport: { width: 390, height: 500 } });
  await p.evaluate(() => { for (let i = 0; i < 30; i++) { const q = document.createElement('p'); q.textContent = 'Filler ' + i; document.body.appendChild(q); } });
  await start(p);
  await edit(p);
  await p.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
  const y = await p.evaluate(() => window.scrollY);
  await p.locator('#fixwords-hide').click();
  assert.equal(await p.evaluate(() => window.scrollY), y);
  await done(p);
  // Hiding on a wide window and then turning it into a phone still leaves room.
  const q = await open('en', { viewport: { width: 700, height: 390 } });
  await start(q);
  await edit(q);
  await q.locator('#fixwords-hide').click();
  await q.setViewportSize({ width: 390, height: 500 });
  await q.waitForFunction(() => document.getElementById('fixwords-spacer'));
  assert.ok(await q.evaluate(() => document.getElementById('fixwords-spacer').offsetHeight) > 100);
  await done(q);
});
test('text beside a link is editable on its own and the link stays a link', async () => {
  const p = await open('en', {permissions:['clipboard-read','clipboard-write']});
  await p.route('**/mixed.html', route => route.fulfill({contentType:'text/html; charset=utf-8', body:
    '<html lang="en"><head><title>Mixed</title></head><body><ul><li id="mixed">Use the same form (<a id="ref" href="#form">FORM-1</a>) as before.</li></ul>' +
    '<p id="strong">Keep <strong>this</strong> line</p><p id="alone">) as before.</p><label id="lab">Name <input></label>' +
    '<script src="/fixwords.js"></script></body></html>'}));
  await p.goto(env.base + '/mixed.html');
  // An edit saved before parts existed still finds its element: parts are counted apart.
  await p.evaluate(() => localStorage.setItem('fixwords:/mixed.html', JSON.stringify({ v: 1, closed: false,
    edits: [{ o: ') as before.', i: 1, n: 1, t: ') as ever.' }] })));
  await p.reload();
  assert.equal(await p.locator('#alone').textContent(), ') as ever.');
  assert.equal(await p.locator('#mixed').textContent(), 'Use the same form (FORM-1) as before.');
  assert.equal(await p.locator('#lab fixwords-text').count(), 0);
  await start(p);
  const runs = p.locator('#mixed [data-fixwords-editable]');
  assert.deepEqual(await runs.allTextContents(), ['Use the same form (', 'FORM-1', ') as before.']);
  assert.equal(await p.locator('#strong [data-fixwords-editable]').count(), 3);
  await edit(p, '#mixed > fixwords-text >> nth=0', 'Use the 2020 form (');
  await edit(p, '#mixed > fixwords-text >> nth=1', ').');
  assert.equal(await p.locator('#mixed').textContent(), 'Use the 2020 form (FORM-1).');
  assert.equal(await p.locator('#ref').getAttribute('href'), '#form');
  await p.locator('#fixwords-send').click();
  const report = await p.evaluate(() => navigator.clipboard.readText());
  assert.match(report, /Use the same form \(/); assert.match(report, /Use the 2020 form \(/);
  const stored = await p.evaluate(() => JSON.parse(localStorage.getItem('fixwords:/mixed.html')).edits);
  assert.deepEqual(stored.filter(e => e.w).map(e => e.t), ['Use the 2020 form (', ').']);
  await p.reload();
  assert.equal(await p.locator('#mixed').textContent(), 'Use the 2020 form (FORM-1).');
  assert.equal(await p.locator('#alone').textContent(), ') as ever.');
  await done(p);
});
test('a button or link label being edited takes spaces and runs none of the page\'s click handlers', async () => {
  const p = await open('en');
  await p.route('**/labels.html', route => route.fulfill({contentType:'text/html; charset=utf-8', body:
    '<html lang="en"><head><title>Labels</title></head><body><p>Intro text.</p>' +
    '<button id="btn" type="button">Copy it</button> <a id="lnk" href="#gone">Read more</a>' +
    '<a href="#chart"><svg viewBox="0 0 200 40" width="200"><text id="svgl" x="5" y="25">Chart</text></svg></a>' +
    '<script>window.pressed = 0; document.getElementById("btn").addEventListener("click", () => window.pressed++);' +
    'document.getElementById("lnk").addEventListener("click", () => window.pressed++);</script>' +
    '<script src="/fixwords.js"></script></body></html>'}));
  await p.goto(env.base + '/labels.html');
  await p.locator('#btn').click();
  assert.equal(await p.evaluate(() => window.pressed), 1);
  await start(p);
  assert.equal(await p.locator('#btn').getAttribute('contenteditable'), 'plaintext-only');
  await p.locator('#btn').click();
  await p.keyboard.press('End');
  await p.keyboard.type(' now');
  assert.equal(await p.locator('#btn').textContent(), 'Copy it now');
  await p.locator('#lnk').click();
  await p.keyboard.press('End');
  await p.keyboard.type(' here');
  assert.equal(await p.locator('#lnk').textContent(), 'Read more here');
  assert.equal(await p.evaluate(() => window.pressed), 1);
  // Clicking a label that kept focus brings back a toolbar that scrolling dismissed.
  for (const id of ['#btn', '#lnk']) {
    await p.locator(id).click();
    await p.locator('#fixwords-tools').waitFor({state:'visible'});
    await p.evaluate(() => document.body.dispatchEvent(new Event('scroll')));
    await p.locator('#fixwords-tools').waitFor({state:'hidden'});
    assert.equal(await p.evaluate(sel => document.activeElement === document.querySelector(sel), id), true);
    await p.locator(id).click();
    await p.locator('#fixwords-tools').waitFor({state:'visible', timeout:3000});
  }
  assert.equal(await p.evaluate(() => window.pressed), 1);
  // An SVG label inside a link still opens its own input; only the link stays put.
  await p.locator('#svgl').click();
  await p.locator('#fixwords-svg-input').fill('Graph');
  await p.keyboard.press('Enter');
  assert.equal(await p.locator('#svgl').textContent(), 'Graph');
  assert.equal(new URL(p.url()).hash, '');
  await p.getByRole('button', { name: 'Finish editing', exact: true }).click();
  await p.locator('#btn').click();
  assert.equal(await p.evaluate(() => window.pressed), 2);
  await done(p);
});
test('language selection: page, configuration and navigator', async () => {
  for (const [html, configured, locale, expected] of [
    ['ja', null, 'en-US', '文言を直す'], ['en',null,'ja-JP','Fix wording'],
    ['en','ja','en-US','文言を直す'], ['ja','en','ja-JP','Fix wording'],
    ['',null,'ja-JP','文言を直す'], ['',null,'en-GB','Fix wording'],
    ['fr','invalid','ja-JP','Fix wording']
  ]) {
    const p = await open('en', {locale});
    await p.route('**/language.html', route => route.fulfill({contentType:'text/html; charset=utf-8', body:
      '<html lang="' + html + '"><head><meta name="fixwords" content=\'' + JSON.stringify({lang:configured}) +
      '\'></head><body><p>Sample wording</p><script src="/fixwords.js"></script></body></html>'}));
    await p.goto(env.base + '/language.html');
    assert.ok((await p.locator('#fixwords-title').textContent()).includes(expected));
    await done(p);
  }
});
test('editing, both reports, persistence, folding, reset and exclusions', async () => {
  for (const lang of ['en','ja']) {
    const p = await open(lang, {permissions:['clipboard-read','clipboard-write']});
    await start(p);
    assert.equal(await p.locator('#protected').getAttribute('contenteditable'), null);
    await edit(p);
    await p.locator('#label').click();
    await p.locator('#fixwords-svg-input').fill('Wrapped');
    await p.keyboard.press('Enter');
    assert.match(await p.locator('#fixwords-status').textContent(), /2/);
    await p.locator('#fixwords-send').click();
    const report = await p.evaluate(() => navigator.clipboard.readText());
    assert.equal(report, lang === 'en'
      ? 'Bread basket — Wording changes\n\n1. Before (occurrence 2 of 2; under “Our menu”): Baked daily\n   After: Fresh bread\n\n2. (figure) Before: Packing\n   After: Wrapped'
      : 'パンのかご 文言の直し\n\n1. 元（2か所目／全2か所・見出し「今日のメニュー」の下）：毎朝焼きます\n   新：Fresh bread\n\n2. （図）元：袋詰め\n   新：Wrapped');
    assert.equal(await p.locator('#fixwords-status').textContent(), lang === 'en' ? 'Changes: 2 · Copied' : '2 か所 ・ 送る文章はコピー済みです');
    assert.equal(await p.locator('#fixwords-send').textContent(), lang === 'en' ? 'Send your changes (2)' : '直した内容を送る（2 か所）');
    const stored = await p.evaluate(() => JSON.parse(localStorage.getItem('fixwords:' + location.pathname)));
    assert.equal(stored.v, 1); assert.equal(stored.closed, false); assert.equal(typeof stored.sent, 'string');
    assert.deepEqual(stored.edits.map(e => [e.i, e.n, !!e.s, e.t]), [[2, 2, false, 'Fresh bread'], [1, 1, true, 'Wrapped']]);
    await p.reload();
    assert.equal(await p.locator('#dup2').textContent(), 'Fresh bread');
    assert.equal(await p.locator('#label').textContent(), 'Wrapped');
    await p.locator('#fixwords-bar button[aria-label]').click();
    assert.equal(await p.locator('#fixwords-bar').isVisible(), false);
    assert.equal(await p.locator('#fixwords-handle').isVisible(), true);
    await p.reload();
    assert.equal(await p.locator('#fixwords-bar').isVisible(), false);
    assert.equal(await p.locator('#fixwords-handle').isVisible(), true);
    assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('fixwords:' + location.pathname)).closed), true);
    await p.locator('#fixwords-handle').click();
    assert.equal(await p.locator('#fixwords-bar').isVisible(), true);
    // The reset button opens the list; declining the confirm dialog of "Undo all" leaves the edits alone.
    await p.getByRole('button', {name: lang === 'en' ? 'Reset changes' : '元に戻す', exact:true}).click();
    p.once('dialog', async d => { await d.dismiss(); });
    await p.getByRole('button', {name: lang === 'en' ? 'Undo all' : 'すべて元に戻す', exact:true}).click();
    assert.equal(await p.locator('#dup2').textContent(), 'Fresh bread');
    p.once('dialog', async d => { assert.equal(d.type(), 'confirm'); assert.equal(d.message(), lang === 'en' ? 'Reset all your wording changes?' : '直した文言をすべて元に戻します。よろしいですか？'); await d.accept(); });
    await p.getByRole('button', {name: lang === 'en' ? 'Undo all' : 'すべて元に戻す', exact:true}).click();
    assert.equal(await p.locator('#dup2').textContent(), lang === 'en' ? 'Baked daily' : '毎朝焼きます');
    assert.equal(await p.locator('#label').textContent(), lang === 'en' ? 'Packing' : '袋詰め');
    await done(p);
  }
});
test('settings, manual fallback and unavailable APIs', async () => {
  const p = await open();
  await p.route('**/settings.html', async route => {
    const fs = require('node:fs');
    await route.fulfill({contentType:'text/html; charset=utf-8', body:fs.readFileSync('tests/fixtures/en.html','utf8').replace('</head>',
      '<meta name="fixwords" content=\'{"title":"Bread notes","send_to":"Send to the bakery","skip":".skip"}\'></head>')});
  });
  await p.addInitScript(() => {
    Object.defineProperty(navigator,'clipboard',{get(){ throw new Error('Unavailable'); }});
    Object.defineProperty(navigator,'share',{value:undefined});
    document.execCommand = () => false;
    Object.defineProperty(window,'localStorage',{get(){ throw new Error('Unavailable'); }});
  });
  await p.goto(env.base + '/settings.html');
  await start(p);
  assert.equal(await p.locator('.skip').getAttribute('contenteditable'), null);
  assert.match(await p.locator('#fixwords-guide').textContent(), /Send to the bakery/);
  await edit(p);
  await p.locator('#fixwords-send').click();
  assert.equal(await p.locator('#fixwords-panel textarea').inputValue().then(s => s.startsWith('Bread notes')), true);
  assert.match(await p.locator('#fixwords-note').textContent(), /Select/);
  await done(p);
});
test('phone share, cancellation, no overflow, SVG keyboard and composition', async () => {
  for (const cancel of [false,true]) {
    const p = await open('en', {hasTouch:true,isMobile:true,viewport:{width:390,height:844}}, cancel ? () => {
      navigator.share = () => Promise.reject(new DOMException('Cancelled','AbortError'));
    } : () => { navigator.share = data => { window.shared = data; return Promise.resolve(); }; });
    await start(p);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= 390), true);
    await p.locator('#label').click();
    const input = p.locator('#fixwords-svg-input');
    await input.fill('New label');
    await input.dispatchEvent('keydown',{key:'Enter',isComposing:true});
    assert.equal(await input.count(), 1);
    await p.keyboard.press('Escape');
    assert.equal(await p.locator('#label').textContent(), 'Packing');
    await p.locator('#label').click(); await input.fill(''); await p.keyboard.press('Enter');
    assert.equal(await p.locator('#label').textContent(), 'Packing');
    await p.locator('#span2').click(); await input.fill('Packed'); await p.keyboard.press('Enter');
    assert.equal(await p.locator('#span1').textContent(), 'Ready');
    await p.locator('#fixwords-send').click();
    if (cancel) assert.match(await p.locator('#fixwords-note').textContent(), /cancelled/);
    else assert.match(await p.evaluate(() => window.shared.text), /\(figure\).*occurrence 2 of 2/);
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= 390), true);
    await done(p);
  }
});

test('inline script waits for the body and preserves line breaks', async () => {
  const p = await open();
  const script = require('node:fs').readFileSync('fixwords.js', 'utf8');
  await p.route('**/inline.html', route => route.fulfill({contentType:'text/html; charset=utf-8', body:
    '<html lang="en"><head><script>' + script + '</script></head><body><p id="words">First<br>Second</p></body></html>'}));
  await p.goto(env.base + '/inline.html');
  await start(p);
  assert.equal(await p.locator('#words').getAttribute('contenteditable'), 'plaintext-only');
  // A real Enter key in a plaintext-only element inserts a newline; it must become a <br>.
  await p.locator('#words').focus();
  await p.evaluate(() => { const n = document.getElementById('words'), r = document.createRange(), s = getSelection();
    r.selectNodeContents(n); r.collapse(false); s.removeAllRanges(); s.addRange(r); });
  await p.keyboard.press('Enter'); await p.keyboard.type('Third');
  await p.locator('#words').blur();
  assert.equal(await p.locator('#words br').count(), 2);
  assert.equal(await p.locator('#words').evaluate(n => n.innerHTML), 'First<br>Second<br>Third');
  await p.locator('#fixwords-send').click({ trial: true });
  assert.match(await p.locator('#fixwords-status').textContent(), /^Changes: 1 /);
  await done(p);
});
test('async clipboard refusal falls through legacy copy to a manual sheet', async () => {
  const p = await open('en', {}, () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => Promise.reject(new Error('Refused')) } });
    document.execCommand = () => false;
  });
  await start(p); await edit(p);
  await p.locator('#fixwords-send').click();
  assert.equal(await p.locator('#fixwords-note').getAttribute('data-mode'), 'manual');
  assert.match(await p.locator('#fixwords-panel textarea').inputValue(), /After: Fresh bread/);
  await done(p);
});
test('SVG retains author attributes, edge spaces and excludes hidden definitions', async () => {
  const p = await open();
  await p.evaluate(() => {
    document.querySelector('#label').setAttribute('tabindex','-1');
    document.querySelector('#label').setAttribute('role','link');
  });
  // Reload with attributes in the source so initialization can capture them.
  const source = require('node:fs').readFileSync('tests/fixtures/en.html', 'utf8')
    .replace('id="label"', 'id="label" tabindex="-1" role="link"').replace('>Packing<', '> Packing <');
  await p.route('**/attributes.html', route => route.fulfill({contentType:'text/html; charset=utf-8',body:source}));
  await p.goto(env.base + '/attributes.html');
  await start(p);
  assert.equal(await p.locator('svg title').getAttribute('data-fixwords-editable'), null);
  assert.equal(await p.locator('svg defs text').getAttribute('data-fixwords-editable'), null);
  await p.locator('#label').focus(); await p.keyboard.press('Space');
  await p.locator('#fixwords-svg-input').fill('Packed');
  await p.keyboard.press('Enter');
  assert.equal(await p.locator('#label').textContent(), ' Packed ');
  await p.getByRole('button',{name:'Finish editing',exact:true}).click();
  assert.equal(await p.locator('#label').getAttribute('role'), 'link');
  assert.equal(await p.locator('#label').getAttribute('tabindex'), '-1');
  assert.equal(await p.locator('svg rect.fixwords-box.changed').count(), 1);
  await done(p);
});

test('SVG: blur commits, keyCode 229 does not, separate counters, box styling and print', async () => {
  const p = await open();
  const source = require('node:fs').readFileSync('tests/fixtures/en.html', 'utf8')
    .replace('<p id="lines">', '<p id="ready">Ready</p><p id="lines">');
  await p.route('**/counters.html', route => route.fulfill({contentType:'text/html; charset=utf-8', body:source}));
  await p.goto(env.base + '/counters.html');
  await start(p);
  // One dashed box per label (2 labels + 2 tspans), inserted before its text element.
  assert.equal(await p.locator('svg rect.fixwords-box').count(), 3);
  assert.equal(await p.locator('#label').evaluate(n => n.previousElementSibling.classList.contains('fixwords-box')), true);
  assert.equal(await p.locator('svg rect.fixwords-box').first().evaluate(n => getComputedStyle(n).vectorEffect), 'non-scaling-stroke');
  await p.emulateMedia({ media: 'print' });
  assert.equal(await p.locator('svg rect.fixwords-box').first().evaluate(n => getComputedStyle(n).display), 'none');
  await p.emulateMedia({ media: 'screen' });
  await p.locator('#span1').click();
  const input = p.locator('#fixwords-svg-input');
  await input.fill('Done');
  await input.dispatchEvent('keydown', { key: 'Enter', keyCode: 229 });
  assert.equal(await input.count(), 1);
  // Blur commits.
  await p.locator('#fixwords-hide').focus();
  assert.equal(await input.count(), 0);
  assert.equal(await p.locator('#span1').textContent(), 'Done');
  // HTML and SVG duplicates are counted separately: html "Ready" is 1 of 1 (no note) while the two svg ones are 1 of 2.
  await edit(p, '#ready', 'Ok');
  await p.locator('#fixwords-send').click();
  await p.locator('#fixwords-panel').waitFor();
  const report = await p.locator('#fixwords-panel textarea').inputValue();
  assert.equal(report.match(/occurrence/g).length, 1);
  assert.match(report, /\(figure\) Before \(occurrence 1 of 2; under “Our menu”\): Ready\n   After: Done/);
  assert.match(report, /1\. Before: Ready\n   After: Ok/);
  assert.equal(await p.locator('svg rect.fixwords-box.changed').count(), 1);
  await done(p);
});
test('SVG labels with a zero box or a CSS transform get no dashed box', async () => {
  const p = await open();
  const source = require('node:fs').readFileSync('tests/fixtures/en.html', 'utf8')
    .replace('<text id="label"', '<text id="moved" style="transform:translate(5px,5px)" x="10" y="90">Moved</text><text id="gone" display="none" x="10" y="100">Gone</text><text id="label"');
  await p.route('**/boxes.html', route => route.fulfill({contentType:'text/html; charset=utf-8', body:source}));
  await p.goto(env.base + '/boxes.html');
  await start(p);
  assert.equal(await p.locator('#moved').evaluate(n => n.previousElementSibling && n.previousElementSibling.classList.contains('fixwords-box')), false);
  assert.equal(await p.locator('#gone').evaluate(n => n.previousElementSibling && n.previousElementSibling.classList.contains('fixwords-box')), false);
  assert.equal(await p.locator('#label').evaluate(n => n.previousElementSibling.classList.contains('fixwords-box')), true);
  await done(p);
});
test('Escape closes the sheet, Space opens a focused label, saved SVG edit uses the s flag', async () => {
  const p = await open('en', { permissions: ['clipboard-read', 'clipboard-write'] });
  await start(p);
  await p.locator('#label').focus(); await p.keyboard.press('Space');
  await p.locator('#fixwords-svg-input').fill(' Wrapped up ');
  await p.keyboard.press('Enter');
  assert.equal(await p.locator('#label').textContent(), 'Wrapped up');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'label');
  await p.locator('#fixwords-send').click();
  await p.locator('#fixwords-panel').waitFor();
  assert.equal(await p.locator('#fixwords-panel').isVisible(), true);
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('#fixwords-panel').isVisible(), false);
  assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('fixwords:' + location.pathname)).edits[0].s), 1);
  await done(p);
});

function seedNotes(saved) {
  return "if (!localStorage.getItem('fixwords:' + location.pathname)) localStorage.setItem('fixwords:' + location.pathname, " + JSON.stringify(JSON.stringify(saved)) + ");";
}
async function sendReport(p) {
  await p.locator('#fixwords-send').click();
  await p.locator('#fixwords-panel').waitFor();
  return p.locator('#fixwords-panel textarea').inputValue();
}
test('comments: saved notes load, appear after the edits in both languages, and round-trip', async () => {
  for (const lang of ['en', 'ja']) {
    const en = lang === 'en';
    const saved = { v: 1, closed: false,
      edits: [{ o: en ? 'Baked daily' : '毎朝焼きます', i: 1, n: 2, t: 'Fresh bread' }],
      notes: [
        { o: en ? 'Baked daily' : '毎朝焼きます', i: 2, n: 2, c: en ? 'Same on holidays?\nAnd Sundays?' : '祝日も同じですか？\n日曜も？' },
        { o: en ? 'Packing' : '袋詰め', i: 1, n: 1, s: 1, c: en ? 'Why bags?' : '袋なのはなぜ？' },
        { o: 'Gone', i: 1, n: 1, c: 'Dropped' },
        { c: en ? 'Shorter overall' : '全体に短く' }] };
    const p = await open(lang, { permissions: ['clipboard-read', 'clipboard-write'] }, seedNotes(saved));
    assert.equal(await p.locator('#dup2').getAttribute('data-fixwords-noted'), '');
    assert.equal(await p.locator('#dup1').getAttribute('data-fixwords-noted'), null);
    assert.equal(await p.locator('#label').getAttribute('data-fixwords-noted'), '');
    assert.equal(await p.locator('#fixwords-bar').getAttribute('data-idle'), null);
    assert.equal(await p.locator('#fixwords-status').textContent(), en ? 'Changes: 1, comments: 3 · Not sent yet' : '直し 1 か所・コメント 3 件 ・ まだ送っていません');
    const report = await sendReport(p);
    assert.equal(report, en
      ? 'Bread basket — Wording changes\n\n1. Before (occurrence 1 of 2; under “Our menu”): Baked daily\n   After: Fresh bread\n\n2. Comment on: Baked daily (occurrence 2 of 2; under “Our menu”)\n   Note: Same on holidays?⏎And Sundays?\n\n3. (figure) Comment on: Packing (under “Our menu”)\n   Note: Why bags?\n\n4. Comment (whole page)\n   Note: Shorter overall\n\nNote: ⏎ marks a line break.'
      : 'パンのかご 文言の直し\n\n1. 元（1か所目／全2か所・見出し「今日のメニュー」の下）：毎朝焼きます\n   新：Fresh bread\n\n2. コメント（対象：毎朝焼きます）（2か所目／全2か所・見出し「今日のメニュー」の下）\n   内容：祝日も同じですか？⏎日曜も？\n\n3. （図）コメント（対象：袋詰め）（見出し「今日のメニュー」の下）\n   内容：袋なのはなぜ？\n\n4. コメント（ページ全体）\n   内容：全体に短く\n\n※ ⏎ は改行です。');
    assert.equal(await p.locator('#fixwords-status').textContent(), en ? 'Changes: 1, comments: 3 · Copied' : '直し 1 か所・コメント 3 件 ・ 送る文章はコピー済みです');
    assert.equal(await p.locator('#fixwords-send').textContent(), en ? 'Send your changes (1 + 3 comments)' : '直した内容を送る（直し 1 か所・コメント 3 件）');
    await p.reload();
    const stored = await p.evaluate(() => JSON.parse(localStorage.getItem('fixwords:' + location.pathname)));
    assert.equal(stored.v, 1);
    assert.equal(stored.notes.length, 3);
    assert.deepEqual(stored.notes.map(x => [x.o === undefined, x.i, x.n, !!x.s]), [[false, 2, 2, false], [false, 1, 1, true], [true, undefined, undefined, false]]);
    assert.equal(stored.notes[2].c, en ? 'Shorter overall' : '全体に短く');
    await done(p);
  }
});
test('comments: only-notes report, genre line, and unchanged output without notes or genre', async () => {
  const p = await open('en', { permissions: ['clipboard-read', 'clipboard-write'] }, seedNotes({ v: 1, closed: false, edits: [], notes: [{ c: 'Just a thought' }] }));
  await p.route('**/genre.html', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body:
    require('node:fs').readFileSync('tests/fixtures/en.html', 'utf8').replace('</head>', '<meta name="fixwords" content=\'{"genre":"  Product page "}\'></head>') }));
  await p.goto(env.base + '/genre.html');
  const report = await sendReport(p);
  assert.equal(report, 'Bread basket — Wording changes\nType: Product page\n\n1. Comment (whole page)\n   Note: Just a thought');
  await done(p);
  const q = await open('ja', {}, seedNotes({ v: 1, closed: false, edits: [], notes: [{ c: 'x' }] }));
  await q.route('**/genre.html', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body:
    require('node:fs').readFileSync('tests/fixtures/ja.html', 'utf8').replace('</head>', '<meta name="fixwords" content=\'{"genre":"説明資料"}\'></head>') }));
  await q.goto(env.base + '/genre.html');
  assert.match(await sendReport(q), /^パンのかご 文言の直し\n種類：説明資料\n\n1\. コメント（ページ全体）\n   内容：x$/);
  await done(q);
  const r = await open('en', {}, seedNotes({ v: 1, closed: false, edits: [{ o: 'Packing', i: 1, n: 1, s: 1, t: 'Wrapped' }] }));
  assert.equal(await sendReport(r), 'Bread basket — Wording changes\n\n1. (figure) Before: Packing\n   After: Wrapped');
  await done(r);
});

async function openComment(p, selector) {
  await p.locator(selector).click();
  await p.locator('#fixwords-tools button').first().click();
}
async function note(p, selector, value, key = 'Control+Enter') {
  await openComment(p, selector);
  await p.locator('#fixwords-note-input').fill(value);
  if (key) await p.keyboard.press(key);
}
for (const touch of [false, true]) for (const lang of ['en', 'ja']) {
  test('comment close: save, keyboard/touch access, reopen and reload (' + lang + ', touch=' + touch + ')', async () => {
    const p = await open(lang, { viewport: touch ? { width: 390, height: 844 } : { width: 1280, height: 800 }, hasTouch: touch, isMobile: touch });
    await start(p);
    await openComment(p, '#dup1');
    const input = p.locator('#fixwords-note-input'), close = p.locator('#fixwords-note-close');
    assert.equal(await p.locator('#fixwords-bar').isVisible(), false);
    assert.equal(await p.locator('#fixwords-handle').isVisible(), false);
    assert.equal(await p.locator('#fixwords-tools').isVisible(), false);
    assert.equal(await close.textContent(), lang === 'ja' ? 'コメントなしで閉じる' : 'Close without a comment');
    await input.fill('Keep this comment');
    assert.equal(await close.textContent(), lang === 'ja' ? 'コメントを残して閉じる' : 'Save comment and close');
    if (touch) await close.tap();
    else {
      await p.keyboard.press('Tab');
      assert.equal(await close.evaluate(n => n === document.activeElement), true);
      assert.equal(await input.inputValue(), 'Keep this comment');
      assert.equal(await p.locator('#fixwords-bar').isVisible(), false);
      await p.keyboard.press('Shift+Tab');
      assert.equal(await input.evaluate(n => n === document.activeElement), true);
      await input.dispatchEvent('keydown', { key: 'Enter', ctrlKey: true, keyCode: 229 });
      assert.equal(await input.count(), 1);
      await p.keyboard.press('Tab');
      await p.keyboard.press('Enter');
    }
    assert.equal(await input.count(), 0);
    assert.equal(await p.locator('#fixwords-bar').isVisible(), true);
    assert.equal(await p.locator('#fixwords-tools').isVisible(), false);
    assert.equal(await p.locator('#dup1').getAttribute('contenteditable'), 'plaintext-only');
    assert.equal((await stored(p)).closed, false);
    // Clicking text that already has restored focus must deliberately reopen the tools.
    if (touch) await p.locator('#dup1').tap(); else await p.locator('#dup1').click();
    assert.equal(await p.locator('#fixwords-tools').isVisible(), true);
    await p.locator('#fixwords-tools button').first().click();
    assert.equal(await input.inputValue(), 'Keep this comment');
    await input.fill('Cancel this draft');
    if (!touch) await p.keyboard.press('Tab');
    await p.keyboard.press('Escape');
    assert.equal(await p.locator('#fixwords-tools').isVisible(), false);
    await p.reload();
    await pins(p).first().click(); // Saved notes also open outside editing.
    assert.equal(await input.inputValue(), 'Keep this comment');
    assert.equal(await p.locator('#fixwords-bar').isVisible(), false);
    await input.fill('Updated outside editing'); await close.click();
    assert.equal(await p.evaluate(() => document.activeElement.className), 'fixwords-note-pin');
    await pins(p).first().click(); await input.fill('  ');
    assert.equal(await close.textContent(), lang === 'ja' ? '元のコメントを残して閉じる' : 'Keep original comment and close');
    const remove = p.getByRole('button', { name: lang === 'ja' ? 'コメントを削除' : 'Delete comment', exact: true });
    if (touch) await remove.tap();
    else {
      await p.keyboard.press('Tab');
      assert.equal(await close.evaluate(n => n === document.activeElement), true);
      await p.keyboard.press('Tab');
      assert.equal(await remove.evaluate(n => n === document.activeElement), true);
      await p.keyboard.press('Enter');
    }
    assert.equal(await pins(p).count(), 0);
    assert.equal(await p.evaluate(() => document.activeElement.id), 'fixwords-title');
    await p.reload();
    assert.equal(await pins(p).count(), 0);
    await done(p);
  });
}
for (const touch of [false, true]) for (const lang of ['en', 'ja']) {
  test('comment preservation: empty saved drafts survive close, blur, shortcut and reload (' + lang + ', touch=' + touch + ')', async () => {
    const p = await open(lang, { viewport: { width: 390, height: 844 }, hasTouch: touch, isMobile: touch });
    await start(p);
    await note(p, '#dup1', 'Original saved comment');
    const input = p.locator('#fixwords-note-input');
    for (const exit of ['close', 'blur', 'Control+Enter']) for (const draft of ['', ' \n\t ']) {
      await pins(p).first().click();
      await input.fill(draft);
      if (exit === 'close') {
        if (touch) await p.locator('#fixwords-note-close').tap();
        else { await p.keyboard.press('Tab'); await p.keyboard.press('Enter'); }
      } else if (exit === 'blur') await input.blur();
      else await p.keyboard.press(exit);
      await input.waitFor({ state: 'detached' });
      assert.deepEqual(((await stored(p)).notes || []).map(n => n.c), ['Original saved comment'], exit + ' preserves the original');
      assert.equal(await pins(p).count(), 1);
      await p.reload();
      await pins(p).first().click();
      assert.equal(await input.inputValue(), 'Original saved comment', exit + ' survives reload');
      await p.keyboard.press('Escape');
    }
    await done(p);
  });
}
test('comment deletion: page and SVG notes use a separate action and fit a reduced viewport', async () => {
  const p = await open('ja', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await start(p);
  for (const target of ['page', '#label']) {
    const reopen = async () => {
      if (target === 'page') await p.locator('#fixwords-pagenote').tap();
      else await openComment(p, target);
    };
    await reopen();
    assert.equal(await p.locator('#fixwords-note-delete').count(), 0, 'new notes have no delete action');
    await p.locator('#fixwords-note-input').fill('Saved ' + target);
    await p.keyboard.press('Control+Enter');
    await reopen();
    const input = p.locator('#fixwords-note-input');
    await input.fill('  ');
    await p.keyboard.press('Control+Enter');
    await p.reload();
    await start(p);
    await reopen();
    assert.equal(await input.inputValue(), 'Saved ' + target);
    // The saved editor has an extra button; measure every control above the software keyboard.
    await p.evaluate(() => {
      Object.defineProperty(visualViewport, 'height', { configurable: true, value: 280 });
      Object.defineProperty(visualViewport, 'offsetTop', { configurable: true, value: 80 });
      visualViewport.dispatchEvent(new Event('resize'));
    });
    for (const id of ['#fixwords-note-editor', '#fixwords-note-input', '#fixwords-note-close', '#fixwords-note-delete']) {
      const b = await p.locator(id).boundingBox();
      assert.ok(b.x >= 0 && b.x + b.width <= 390 && b.y >= 80 && b.y + b.height <= 361, id + ' fits');
    }
    await p.getByRole('button', { name: 'コメントを削除', exact: true }).tap();
    assert.equal(await input.count(), 0);
    assert.equal((await stored(p)).notes, undefined);
    assert.equal(await pins(p).count(), 0);
    assert.equal(await p.evaluate(() => document.activeElement.id), target === 'page' ? 'fixwords-pagenote' : 'label');
    await p.evaluate(() => { delete visualViewport.height; delete visualViewport.offsetTop; visualViewport.dispatchEvent(new Event('resize')); });
    await p.reload();
    assert.equal((await stored(p)).notes, undefined);
    await start(p);
  }
  await done(p);
});
test('comment controls: keyboard actions remain reachable in a short visual viewport', async () => {
  const p = await open('ja', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await start(p);
  await note(p, '#dup1', 'Keep or delete explicitly');
  await openComment(p, '#dup1');
  await p.evaluate(() => {
    Object.defineProperty(visualViewport, 'height', { configurable: true, value: 120 });
    Object.defineProperty(visualViewport, 'offsetTop', { configurable: true, value: 80 });
    visualViewport.dispatchEvent(new Event('resize'));
  });
  const editor = p.locator('#fixwords-note-editor');
  const box = await editor.boundingBox();
  assert.ok(box.y >= 80 && box.y + box.height <= 200, 'editor fits the visible viewport');
  assert.equal(await editor.evaluate(n => getComputedStyle(n).overflowY), 'auto');
  for (const id of ['#fixwords-note-close', '#fixwords-note-delete']) {
    await p.keyboard.press('Tab');
    const action = p.locator(id);
    assert.equal(await action.evaluate(n => n === document.activeElement), true);
    const b = await action.boundingBox();
    assert.ok(b.y >= box.y && b.y + b.height <= box.y + box.height + 1, id + ' scrolls into reach');
    assert.equal(await p.locator('#fixwords-bar').isVisible(), false);
  }
  await p.keyboard.press('Enter');
  assert.equal(await editor.count(), 0);
  assert.equal((await stored(p)).notes, undefined);
  await done(p);
});
test('comment close: a pending copy result never exposes its send sheet during a comment', async () => {
  const p = await open('en', {}, () => {
    Object.defineProperty(navigator, 'clipboard', { value: { writeText: () => new Promise(resolve => { window.finishCopy = resolve; }) } });
  });
  await start(p); await edit(p);
  await p.locator('#fixwords-send').click();
  await openComment(p, '#dup1');
  await p.evaluate(() => window.finishCopy());
  assert.equal(await p.locator('#fixwords-note-input').isVisible(), true);
  assert.equal(await p.locator('#fixwords-bar').isVisible(), false);
  assert.equal(await p.locator('#fixwords-panel').isVisible(), false);
  await p.locator('#fixwords-note-input').fill('After copy');
  await p.locator('#fixwords-note-close').click();
  assert.equal(await p.locator('#fixwords-bar').isVisible(), true);
  await done(p);
});
test('comment close: tucked bar stays tucked on save/cancel and the global cross still closes Fixwords', async () => {
  const p = await open('en', { viewport: { width: 390, height: 844 }, hasTouch: true });
  await start(p); await p.locator('#fixwords-hide').tap();
  for (const key of ['Escape', 'Control+Enter', 'button']) {
    await openComment(p, '#dup1');
    await p.locator('#fixwords-note-input').fill('Tucked comment');
    if (key === 'button') await p.locator('#fixwords-note-close').tap(); else await p.keyboard.press(key);
    assert.equal(await p.locator('#fixwords-bar').isVisible(), false);
    assert.equal(await p.locator('#fixwords-handle').isVisible(), true);
    assert.equal((await stored(p)).closed, false);
  }
  await p.locator('#fixwords-handle').tap();
  assert.equal(await p.locator('#fixwords-bar').isVisible(), true);
  await p.locator('#fixwords-close').tap();
  assert.equal((await stored(p)).closed, true);
  assert.equal(await p.locator('#dup1').getAttribute('contenteditable'), null);
  await p.reload();
  assert.equal(await p.locator('#fixwords-bar').isVisible(), false);
  await p.locator('#fixwords-handle').tap();
  await pins(p).first().tap();
  assert.equal(await p.locator('#fixwords-note-input').inputValue(), 'Tucked comment');
  await p.locator('#fixwords-note-close').tap();
  await done(p);
});
test('comment close: page and SVG editors fit phone and reduced visual viewport, without the send bar', async () => {
  const p = await open('ja', { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await start(p);
  const fits = async () => {
    assert.equal(await p.locator('#fixwords-bar').isVisible(), false);
    const v = await p.evaluate(() => ({ top: visualViewport.offsetTop, left: visualViewport.offsetLeft, width: visualViewport.width, height: visualViewport.height }));
    for (const id of ['#fixwords-note-input', '#fixwords-note-close']) {
      const b = await p.locator(id).boundingBox();
      assert.ok(b.x >= v.left && b.x + b.width <= v.left + v.width + 1, id + ' horizontal bounds');
      assert.ok(b.y >= v.top && b.y + b.height <= v.top + v.height + 1, id + ' vertical bounds');
    }
    assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= 390), true);
  };
  for (const target of ['page', '#label']) {
    if (target === 'page') await p.locator('#fixwords-pagenote').tap();
    else { await p.locator(target).tap(); await p.locator('#fixwords-tools button').first().tap(); }
    await p.locator('#fixwords-note-input').fill('Keep ' + target);
    await fits();
    // Simulate the platform's visual viewport shrinking/panning for a software keyboard.
    await p.evaluate(() => {
      Object.defineProperty(visualViewport, 'height', { configurable: true, value: 280 });
      Object.defineProperty(visualViewport, 'offsetTop', { configurable: true, value: 80 });
      visualViewport.dispatchEvent(new Event('resize'));
      visualViewport.dispatchEvent(new Event('scroll'));
    });
    await fits();
    await p.locator('#fixwords-note-close').tap();
    assert.equal(await p.locator('#fixwords-tools').isVisible(), false);
    await p.evaluate(() => { delete visualViewport.height; delete visualViewport.offsetTop; visualViewport.dispatchEvent(new Event('resize')); });
  }
  await p.reload();
  assert.equal((await stored(p)).notes.find(n => !n.o).c, 'Keep page');
  await p.locator('#fixwords-pagenote').tap();
  assert.equal(await p.locator('#fixwords-note-input').inputValue(), 'Keep page');
  await p.locator('#fixwords-note-close').tap();
  await pins(p).first().tap();
  assert.equal(await p.locator('#fixwords-note-input').inputValue(), 'Keep #label');
  await p.keyboard.press('Escape');
  await done(p);
});
test('comment close: verdict reasons preserve prior open/closed state and verdict on save/cancel', async () => {
  for (const closed of [false, true]) {
    const p = await openMarks({ lang: 'ja', marks: ['OK', '?'] }, { viewport: { width: 390, height: 844 }, hasTouch: true });
    if (closed) await p.locator('#fixwords-close').tap();
    await verdicts(p, 'm1').nth(1).tap();
    assert.equal(await p.locator('#fixwords-bar').isVisible(), false);
    await p.locator('#fixwords-note-input').fill('Reason');
    await p.locator('#fixwords-note-close').tap();
    assert.equal(await verdicts(p, 'm1').nth(1).evaluate(n => n === document.activeElement), true);
    assert.equal((await stored(p)).closed, closed);
    assert.equal(await p.locator('#fixwords-bar').isVisible(), !closed);
    await verdicts(p, 'm2').nth(1).tap();
    await p.keyboard.press('Escape');
    assert.equal(await checked(p, 'm2'), 'false,true');
    assert.equal(await p.locator('#fixwords-bar').isVisible(), !closed);
    await p.reload();
    assert.equal((await stored(p)).notes[0].c, 'Reason');
    await done(p);
  }
});
for (const touch of [false, true]) {
  test('toolbar dismissal: actions, static outside pointer, scroll away, deliberate reopen (touch=' + touch + ')', async () => {
    const p = await open('en', { viewport: { width: 390, height: 844 }, hasTouch: touch });
    await start(p);
    await p.evaluate(() => {
      const el = document.createElement('div'); el.id = 'static-outside'; el.textContent = 'Static content';
      el.addEventListener('pointerdown', e => e.preventDefault()); // Outside pointer can leave focus on the text.
      el.style.cssText = 'position:fixed;left:10px;top:8px'; document.body.append(el);
      document.body.style.minHeight = '2500px';
    });
    const activate = async selector => touch ? p.locator(selector).tap() : p.locator(selector).click();
    const tools = p.locator('#fixwords-tools');
    await activate('#dup1');
    await activate('#fixwords-tools button:first-child');
    assert.equal(await tools.isVisible(), false);
    await p.keyboard.press('Escape');
    assert.equal(await tools.isVisible(), false);
    await activate('#dup1');
    assert.equal(await tools.isVisible(), true);
    await activate('#static-outside');
    assert.equal(await tools.isVisible(), false);
    assert.equal(await p.evaluate(() => document.activeElement.id), 'dup1');
    await activate('#dup1');
    await p.evaluate(() => window.scrollTo(0, 1200));
    await p.waitForFunction(() => document.querySelector('#fixwords-tools').hidden);
    await p.locator('#dup1').scrollIntoViewIfNeeded();
    assert.equal(await tools.isVisible(), false);
    await activate('#dup1');
    await activate('#fixwords-delete');
    assert.equal(await tools.isVisible(), false);
    assert.equal(await p.locator('#dup1').getAttribute('data-fixwords-deleted'), '');
    await done(p);
  });
}
for (const selector of ['#clipped-text', '#clipped-svg']) {
  test('toolbar dismissal: nested overflow scroll clips an in-viewport anchor (' + selector + ')', async () => {
    const p = await open('en', { viewport: { width: 390, height: 844 } });
    await p.route('**/nested-scroll.html', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body:
      '<!doctype html><html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0">' +
      '<div id="scroller" style="margin:200px 16px 0;height:180px;overflow:auto;border:1px solid">' +
      '<div style="height:800px;padding:40px 12px;box-sizing:border-box"><p id="clipped-text" style="margin:0;height:30px">Nested text</p>' +
      '<svg width="280" height="60"><text id="clipped-svg" x="0" y="25">Nested SVG</text></svg></div></div>' +
      '<script src="/fixwords.js"></script></body></html>' }));
    await p.goto(env.base + '/nested-scroll.html');
    await start(p);
    const tools = p.locator('#fixwords-tools');
    await p.locator(selector).click();
    assert.equal(await tools.isVisible(), true);
    // A real element scroll event, not a dispatched event: the anchor stays in the window but is clipped by its ancestor.
    await p.locator('#scroller').evaluate(n => { n.scrollTop = 160; });
    await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const anchor = await p.locator(selector).boundingBox(), scroller = await p.locator('#scroller').boundingBox();
    assert.ok(anchor.y > 0 && anchor.y + anchor.height < scroller.y, 'clipped anchor remains inside viewport');
    assert.equal(await tools.isVisible(), false, 'ancestor scrolling dismisses the toolbar');
    await p.locator('#scroller').evaluate(n => { n.scrollTop = 0; });
    // Wait for the scroll event before deliberately reopening tools.
    await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await tools.isVisible(), false);
    if (selector === '#clipped-svg') {
      // Focus leaves the old SVG input, then keyboard activation opens its editor and tools again.
      await p.locator(selector).focus();
      await p.keyboard.press('Enter');
    } else await p.locator(selector).click();
    assert.equal(await tools.isVisible(), true);
    await p.locator('#fixwords-tools button').first().click();
    const input = p.locator('#fixwords-note-input');
    await input.fill(Array(40).fill('Long comment line').join('\n'));
    await input.evaluate(n => { n.scrollTop = 0; });
    await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.ok(await input.evaluate(n => { n.scrollTop = n.scrollHeight; return n.scrollTop; }) > 0, 'textarea really scrolls');
    await p.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    assert.equal(await input.isVisible(), true, 'textarea scrolling keeps the editor open');
    await p.keyboard.press('Control+Enter');
    assert.equal((await stored(p)).notes[0].c.split('\n').length, 40);
    await done(p);
  });
}
test('comments: toolbar, open/save/cancel/delete/blur and Enter behaviour on HTML text', async () => {
  const p = await open('en');
  await start(p);
  assert.equal(await p.locator('#dup1').getAttribute('contenteditable'), 'plaintext-only');
  assert.equal(await p.locator('#fixwords-pagenote').isVisible(), true);
  await openComment(p, '#dup1');
  const input = p.locator('#fixwords-note-input');
  assert.equal(await input.getAttribute('aria-label'), 'Write a comment');
  assert.equal(await input.inputValue(), '');
  await input.fill('Same on holidays?');
  await p.keyboard.press('Control+Enter');
  assert.equal(await input.count(), 0);
  assert.equal(await p.locator('#dup1').getAttribute('data-fixwords-noted'), '');
  assert.equal(await p.locator('#fixwords-status').textContent(), 'Changes: 0, comments: 1 · Not sent yet');
  assert.equal(await p.locator('#fixwords-send').getAttribute('aria-disabled'), 'false');
  // Prefilled; Escape cancels.
  await openComment(p, '#dup1');
  assert.equal(await input.inputValue(), 'Same on holidays?');
  await input.fill('Changed my mind'); await p.keyboard.press('Escape');
  assert.equal(await input.count(), 0);
  await openComment(p, '#dup1');
  assert.equal(await input.inputValue(), 'Same on holidays?');
  // Plain Enter is a newline; composition Ctrl+Enter does not save.
  await p.keyboard.press('Control+End'); await p.keyboard.press('Enter'); await p.keyboard.type('And Sundays?');
  assert.equal(await input.count(), 1);
  await input.dispatchEvent('keydown', { key: 'Enter', ctrlKey: true, isComposing: true });
  assert.equal(await input.count(), 1);
  await p.keyboard.press('Meta+Enter');
  assert.equal(await input.count(), 0);
  assert.equal((await p.evaluate(() => JSON.parse(localStorage.getItem('fixwords:' + location.pathname)))).notes[0].c, 'Same on holidays?\nAnd Sundays?');
  // Blur saves; deletion is a separate explicit action.
  await openComment(p, '#dup2'); await input.fill('  second  ');
  await input.blur();
  await input.waitFor({ state: 'detached' });
  assert.equal(await input.count(), 0);
  assert.equal(await p.locator('#dup2').getAttribute('data-fixwords-noted'), '');
  await openComment(p, '#dup1');
  await p.getByRole('button', { name: 'Delete comment', exact: true }).click();
  assert.equal(await p.locator('#dup1').getAttribute('data-fixwords-noted'), null);
  assert.equal(await p.locator('#fixwords-status').textContent(), 'Changes: 0, comments: 1 · Not sent yet');
  // Back to edit mode restores contenteditable; the marker stays after editing ends.
  assert.equal(await p.locator('#dup1').getAttribute('contenteditable'), 'plaintext-only');
  assert.equal(await p.locator('#dup2').getAttribute('data-fixwords-noted'), '');
  await p.getByRole('button', { name: 'Finish editing', exact: true }).click();
  assert.equal(await p.locator('#dup2').getAttribute('data-fixwords-noted'), '');
  assert.equal(await p.locator('#dup2').evaluate(n => getComputedStyle(n).textDecorationStyle), 'dotted');
  await done(p);
});
test('comments: SVG labels, page note, report, reset and counts in Japanese', async () => {
  const p = await open('ja', { permissions: ['clipboard-read', 'clipboard-write'] });
  await start(p);
  assert.equal(await p.locator('#fixwords-pagenote').textContent(), 'ページ全体へのコメント');
  await openComment(p, '#label');
  assert.equal(await p.locator('#fixwords-svg-input').count(), 0);
  await p.locator('#fixwords-note-input').fill('袋なのはなぜ？'); await p.keyboard.press('Control+Enter');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'label');
  await openComment(p, '#span2');
  await p.locator('#fixwords-note-input').fill('二つ目'); await p.keyboard.press('Control+Enter');
  assert.equal(await p.locator('svg rect.fixwords-box.noted').count(), 2);
  await p.locator('#fixwords-pagenote').click();
  assert.equal(await p.locator('#fixwords-note-input').inputValue(), '');
  await p.locator('#fixwords-note-input').fill('全体に短く'); await p.keyboard.press('Control+Enter');
  assert.equal(await p.locator('#fixwords-status').textContent(), '直し 0 か所・コメント 3 件 ・ まだ送っていません');
  await p.getByRole('button', { name: '直すのを終える', exact: true }).click();
  assert.equal(await p.locator('svg rect.fixwords-box.noted').count(), 2);
  assert.equal(await p.locator('#fixwords-bar').getAttribute('data-idle'), null);
  assert.equal(await sendReport(p), 'パンのかご 文言の直し\n\n1. （図）コメント（対象：袋詰め）（見出し「今日のメニュー」の下）\n   内容：袋なのはなぜ？\n\n2. （図）コメント（対象：できあがり）（2か所目／全2か所・見出し「今日のメニュー」の下）\n   内容：二つ目\n\n3. コメント（ページ全体）\n   内容：全体に短く');
  assert.equal(await p.locator('#fixwords-status').textContent(), '直し 0 か所・コメント 3 件 ・ 送る文章はコピー済みです');
  await p.keyboard.press('Escape');
  await p.getByRole('button', { name: '元に戻す', exact: true }).click();
  p.once('dialog', async d => { await d.accept(); });
  await p.getByRole('button', { name: 'すべて元に戻す', exact: true }).click();
  assert.equal(await p.locator('#label').getAttribute('data-fixwords-noted'), null);
  assert.equal(await p.locator('svg rect.fixwords-box.noted').count(), 0);
  assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem('fixwords:' + location.pathname)).notes), undefined);
  await done(p);
});
test('comments: the field stays in the phone viewport with the bar hidden, and keyboard users can comment on text', async () => {
  const p = await open('en', { viewport: { width: 390, height: 640 }, hasTouch: true });
  await p.route('**/tall.html', route => route.fulfill({contentType:'text/html; charset=utf-8', body:
    '<html lang="en"><head><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0">' +
    '<p id="own" tabindex="-1" role="note">Own stop</p>' +
    '<p id="near" style="margin:500px 16px 0">Near the bottom</p><p style="height:400px">Filler</p>' +
    '<script src="/fixwords.js"></script></body></html>'}));
  await p.goto(env.base + '/tall.html');
  await start(p);
  const clear = async () => {
    const box = await p.locator('#fixwords-note-editor').boundingBox();
    assert.equal(await p.locator('#fixwords-bar').isVisible(), false);
    assert.ok(box.y + box.height <= 640);
    assert.ok(box.y >= 0);
  };
  await p.locator('#fixwords-pagenote').click();
  await clear();
  await p.keyboard.press('Escape');
  await openComment(p, '#near');
  await clear();
  await p.keyboard.press('Escape');
  await p.locator('#near').click(); await p.keyboard.press('Tab');
  assert.equal(await p.evaluate(() => document.activeElement.parentNode.id), 'fixwords-tools');
  await p.keyboard.press('Shift+Tab');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'near');
  await p.keyboard.press('Tab'); await p.keyboard.press('Escape');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'near');
  await p.keyboard.press('Tab'); await p.keyboard.press('Enter');
  assert.equal(await p.locator('#fixwords-note-input').count(), 1);
  await p.keyboard.press('Escape');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'near');
  assert.equal(await p.locator('#own').getAttribute('tabindex'), '-1');
  assert.equal(await p.locator('#own').getAttribute('role'), 'note');
  await done(p);
});
test('comments: phone width, textarea stays in view, noted text survives an edit of the same element', async () => {
  const p = await open('en', { hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  await start(p);
  await openComment(p, '#dup1');
  const box = await p.locator('#fixwords-note-input').boundingBox();
  assert.ok(box.x >= 0 && box.x + box.width <= 390);
  assert.ok(box.height >= 44);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= 390), true);
  await p.keyboard.type('Hi'); await p.keyboard.press('Control+Enter');
  await edit(p, '#dup1', 'Fresh bread');
  const stored = await p.evaluate(() => JSON.parse(localStorage.getItem('fixwords:' + location.pathname)));
  assert.deepEqual([stored.edits.length, stored.notes[0].o, stored.notes[0].c], [1, 'Baked daily', 'Hi']);
  await p.reload();
  assert.equal(await p.locator('#dup1').textContent(), 'Fresh bread');
  assert.equal(await p.locator('#dup1').getAttribute('data-fixwords-noted'), '');
  await done(p);
});
const pins = p => p.locator('.fixwords-note-pin');
for (const lang of ['en', 'ja']) {
  test('comments: a 💬 pin after the commented text opens its note outside comment mode (' + lang + ')', async () => {
    const p = await open(lang);
    await start(p);
    assert.equal(await pins(p).count(), 0);
    await note(p, '#dup1', 'Same on holidays?');
    await note(p, '#label', 'Why a bag?');
    assert.equal(await pins(p).count(), 2);
    // Just after the last character of the text, on the same line.
    const pin = pins(p).first();
    const range = await p.locator('#dup1').evaluate(n => { const r = document.createRange(); r.selectNodeContents(n); const b = r.getBoundingClientRect(); return { right: b.right, top: b.top, bottom: b.bottom }; });
    const box = await pin.boundingBox();
    assert.ok(box.x >= range.right && box.x <= range.right + 12, 'pin x ' + box.x + ' vs text end ' + range.right);
    assert.ok(box.y < range.bottom && box.y + box.height > range.top);
    assert.equal(await pin.textContent(), '💬');
    assert.equal(await pin.getAttribute('aria-label'), lang === 'en' ? 'Open comment: Baked daily' : 'コメントを開く：毎朝焼きます');
    // SVG label: right of its box.
    const label = await p.locator('#label').boundingBox();
    const svgPin = await pins(p).nth(1).boundingBox();
    assert.ok(svgPin.x >= label.x + label.width);
    // Out of comment mode and out of editing, the pin still opens the note.
    await p.getByRole('button', { name: lang === 'en' ? 'Finish editing' : '直すのを終える', exact: true }).click();
    assert.equal(await p.locator('#dup1').getAttribute('contenteditable'), null);
    await pin.click();
    const input = p.locator('#fixwords-note-input');
    assert.equal(await input.inputValue(), 'Same on holidays?');
    await input.fill('Also on Sundays?'); await p.keyboard.press('Control+Enter');
    assert.equal(await p.evaluate(() => document.activeElement.className), 'fixwords-note-pin');
    assert.equal((await stored(p)).notes.find(n => n.c.startsWith('Also')).c, 'Also on Sundays?');
    // Explicit deletion removes its pin.
    await pin.click(); await p.getByRole('button', { name: lang === 'en' ? 'Delete comment' : 'コメントを削除', exact: true }).click();
    assert.equal(await pins(p).count(), 1);
    // Tucked: still shown. Closed and print: gone.
    await p.locator('#fixwords-hide').click();
    assert.equal(await pins(p).first().isVisible(), true);
    await p.emulateMedia({ media: 'print' });
    assert.equal(await pins(p).first().isVisible(), false);
    await p.emulateMedia({ media: 'screen' });
    // A reload brings saved notes back with their pin.
    await p.reload();
    assert.equal(await pins(p).count(), 1);
    await p.locator('#fixwords-close').click();
    assert.equal(await pins(p).count(), 0);
    await done(p);
  });
}
test('comments: the pin follows an edit and a resize, and stays inside a phone viewport', async () => {
  const p = await open('en', { hasTouch: true, isMobile: true, viewport: { width: 390, height: 844 } });
  await start(p);
  await note(p, '#dup1', 'Hi');
  const before = await pins(p).boundingBox();
  await edit(p, '#dup1', 'Baked daily in the oven by the window next to the door of the shop');
  const after = await pins(p).boundingBox();
  assert.ok(after.y > before.y, 'pin moved to the last line');
  assert.ok(after.x + after.width <= 390);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= 390), true);
  await p.setViewportSize({ width: 800, height: 844 });
  // The resize event arrives after setViewportSize returns.
  await p.waitForFunction(() => {
    const r = document.createRange(); r.selectNodeContents(document.getElementById('dup1'));
    const rs = r.getClientRects(), pin = document.querySelector('.fixwords-note-pin').getBoundingClientRect();
    return Math.abs(pin.left - rs[rs.length - 1].right) < 12;
  }, null, { timeout: 2000 });
  await done(p);
});
for (const lang of ['en', 'ja']) {
  test('toolbar: focus, layout, header and keyboard (' + lang + ')', async () => {
    for (const width of [390, 1280]) for (const colorScheme of ['light', 'dark']) {
      const p = await open(lang, { viewport: { width, height: 844 }, colorScheme });
      const tools = p.locator('#fixwords-tools');
      assert.equal(await tools.isVisible(), false);
      assert.equal(await p.locator('#fixwords-title').textContent(), lang === 'en' ? '✎ Fix wording' : '✎ 文言を直す');
      await start(p);
      assert.equal(await p.locator('#fixwords-title').isVisible(), false);
      assert.equal(await p.locator('#fixwords-header #fixwords-status').textContent(), lang === 'en' ? 'No changes yet' : 'まだ直した箇所はありません');
      assert.equal(await p.locator('#fixwords-mode, #fixwords-comment').count(), 0);
      await p.locator('#dup1').focus();
      assert.equal(await tools.isVisible(), true);
      assert.equal(await tools.getAttribute('role'), 'toolbar');
      assert.ok(await tools.getAttribute('aria-label'));
      const box = await tools.boundingBox(), item = await p.locator('#dup1').boundingBox(), bar = await p.locator('#fixwords-bar').boundingBox();
      assert.ok(box.x >= 8 && box.x + box.width <= width - 8);
      assert.ok(box.y >= 8 && box.y + box.height <= item.y);
      assert.ok(box.y + box.height <= bar.y);
      await p.keyboard.press('Tab');
      assert.equal(await p.evaluate(() => document.activeElement.parentNode.id), 'fixwords-tools');
      await p.keyboard.press('Tab');
      assert.equal(await p.evaluate(() => document.activeElement.id), 'fixwords-delete');
      await p.keyboard.press('Tab');
      assert.equal(await p.evaluate(() => document.activeElement.id), 'dup2');
      await p.keyboard.press('Tab'); await p.keyboard.press('Enter');
      await p.locator('#fixwords-note-input').dispatchEvent('keydown', {key:'Escape', isComposing:true, bubbles:true});
      assert.equal(await p.locator('#fixwords-note-input').count(), 1);
      await p.keyboard.press('Escape');
      assert.equal(await p.evaluate(() => document.activeElement.id), 'dup2');
      await p.locator('#fixwords-hide').focus();
      assert.equal(await tools.isVisible(), false);
      await done(p);
    }
  });
}

test('toolbar: label follows the note, SVG label shows it beside the input, ends with editing and with the sheet', async () => {
  const p = await open('en');
  const tools = p.locator('#fixwords-tools');
  await p.locator('#dup1').focus();
  assert.equal(await tools.isVisible(), false);
  await start(p);
  await p.locator('#dup1').focus();
  assert.equal(await tools.locator('button').first().textContent(), '💬 Comment');
  await p.keyboard.press('Tab'); await p.keyboard.press('Enter');
  await p.locator('#fixwords-note-input').fill('Why?'); await p.keyboard.press('Control+Enter');
  assert.equal(await p.evaluate(() => document.activeElement.id), 'dup1');
  assert.equal(await tools.isVisible(), false);
  await p.locator('#dup1').click();
  assert.equal(await tools.locator('button').first().textContent(), '💬 Edit comment');
  // The label field gets the toolbar with the comment button only, above the input.
  await p.locator('#label').click();
  const input = await p.locator('#fixwords-svg-input').boundingBox(), box = await tools.boundingBox();
  assert.equal(await tools.locator('button:visible').count(), 1);
  assert.ok(box.y + box.height <= input.y + 1);
  await p.keyboard.press('Escape');
  assert.equal(await tools.isVisible(), false);
  // Editing ends: the toolbar goes.
  await p.locator('#dup2').focus();
  assert.equal(await tools.isVisible(), true);
  await p.getByRole('button', { name: 'Finish editing', exact: true }).click();
  assert.equal(await tools.isVisible(), false);
  await done(p);
});

// Revert one edit from a list.
const resetBtn = p => p.locator('#fixwords-reset');
const rowsOf = p => p.locator('#fixwords-panel .fixwords-row');
const activeId = p => p.evaluate(() => document.activeElement.id);
async function openList(p) { await resetBtn(p).click(); await p.locator('#fixwords-list-title').waitFor(); }
async function stored(p) { return p.evaluate(() => JSON.parse(localStorage.getItem('fixwords:' + location.pathname))); }
const L = {
  en: { title: 'Which change do you want to undo?', close: 'Close', none: 'No changes yet', all: 'Undo all', restore: 'Restore', row: 'Undo',
    unsent: 'Changes: 2 · Not sent yet', orig: 'Baked daily', first: 'First line\nSecond line' },
  ja: { title: 'どれを元に戻しますか', close: '閉じる', none: '直した箇所はありません', all: 'すべて元に戻す', restore: '取り消す', row: '元に戻す',
    unsent: '2 か所を直しました ・ まだ送っていません', orig: '毎朝焼きます', first: '一行目\n二行目' }
};
for (const [name, viewport, extra] of [['desktop', { width: 1280, height: 800 }, {}], ['phone', { width: 390, height: 844 }, { hasTouch: true, isMobile: true }]]) {
  test('revert one: list opens without changes, rows, revert second of three, undo, close (' + name + ')', async () => {
    for (const lang of ['en', 'ja']) {
      const l = L[lang];
      const p = await open(lang, { viewport, ...extra, permissions: ['clipboard-read', 'clipboard-write'] });
      await start(p);
      await edit(p, '#dup1', 'One'); await edit(p, '#dup2', 'Two'); await edit(p, '#lines', 'Three');
      const before = await stored(p);
      await openList(p);
      assert.deepEqual(await stored(p), before);
      assert.equal(await p.locator('#dup2').textContent(), 'Two');
      assert.equal(await p.locator('#fixwords-list-title').textContent(), l.title);
      assert.equal(await activeId(p), 'fixwords-list-title');
      assert.equal(await p.locator('#fixwords-panel').getAttribute('aria-label'), lang === 'en' ? 'Choose a change to undo' : '元に戻す箇所を選ぶ');
      assert.equal(await rowsOf(p).count(), 3);
      const row = rowsOf(p).nth(1);
      assert.equal(await row.locator('del').textContent(), l.orig);
      assert.equal(await row.locator('.fixwords-location').textContent(), lang === 'en' ? 'Under “Our menu”; occurrence 2 of 2' : '見出し「今日のメニュー」の下・2か所目／全2か所');
      const rb = await row.locator('button').boundingBox();
      assert.ok(rb.width >= 44 && rb.height >= 44);
      assert.equal(await row.locator('button').textContent(), l.row);
      assert.equal(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), true);
      await row.locator('button').click();
      assert.equal(await p.locator('#dup2').textContent(), l.orig);
      assert.equal(await p.locator('#dup1').textContent(), 'One');
      assert.equal(await p.locator('#lines').textContent(), 'Three');
      assert.equal(await p.locator('#dup1').getAttribute('data-fixwords-changed'), '');
      assert.equal(await p.locator('#dup2').getAttribute('data-fixwords-changed'), null);
      assert.deepEqual((await stored(p)).edits.map(e => e.t), ['One', 'Three']);
      assert.equal(await rowsOf(p).count(), 2);
      assert.equal(await p.locator('#fixwords-notice').isVisible(), true);
      assert.match(await p.locator('#fixwords-notice').textContent(), lang === 'en' ? /Under “Our menu”; occurrence 2 of 2 was undone/ : /見出し「今日のメニュー」の下・2か所目／全2か所を元に戻しました/);
      assert.equal(await activeId(p), '');
      assert.equal(await p.evaluate(() => document.activeElement.closest('.fixwords-row') !== null), true);
      // Restore brings it back.
      await p.getByRole('button', { name: l.restore, exact: true }).click();
      assert.equal(await p.locator('#dup2').textContent(), 'Two');
      assert.equal(await p.locator('#fixwords-notice').isVisible(), false);
      assert.deepEqual((await stored(p)).edits.map(e => e.t), ['One', 'Two', 'Three']);
      // Revert again, report and status after closing.
      await rowsOf(p).nth(1).locator('button').click();
      assert.equal(await p.locator('#fixwords-notice').isVisible(), true);
      await p.locator('#fixwords-panel button[aria-label]').first().click();
      assert.equal(await p.locator('#fixwords-panel').isVisible(), false);
      assert.equal(await activeId(p), 'fixwords-reset');
      assert.equal(await p.locator('#fixwords-status').textContent(), l.unsent);
      assert.equal(await sendReport(p), lang === 'en'
        ? 'Bread basket — Wording changes\n\n1. Before (occurrence 1 of 2; under “Our menu”): Baked daily\n   After: One\n\n2. Before: First line⏎Second line\n   After: Three\n\nNote: ⏎ marks a line break.'
        : 'パンのかご 文言の直し\n\n1. 元（1か所目／全2か所・見出し「今日のメニュー」の下）：毎朝焼きます\n   新：One\n\n2. 元：一行目⏎二行目\n   新：Three\n\n※ ⏎ は改行です。');
      await p.keyboard.press('Escape');
      // Reopening shows no notice.
      await openList(p);
      assert.equal(await p.locator('#fixwords-notice').isVisible(), false);
      await done(p);
    }
  });
}
test('revert one: the 取り消す notice goes away on close and the list closes with Escape and the cross', async () => {
  const p = await open('ja');
  await start(p);
  await edit(p, '#dup1', 'One'); await edit(p, '#dup2', 'Two');
  await openList(p);
  await rowsOf(p).nth(0).locator('button').click();
  assert.equal(await p.locator('#fixwords-notice').isVisible(), true);
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('#fixwords-panel').isVisible(), false);
  assert.equal(await activeId(p), 'fixwords-reset');
  await openList(p);
  assert.equal(await p.locator('#fixwords-notice').isVisible(), false);
  await p.locator('#fixwords-panel button[aria-label="閉じる"]').first().click();
  assert.equal(await activeId(p), 'fixwords-reset');
  await done(p);
});
test('revert one: reverting the last text hides the title, shows Close instead of an empty line, and Restore brings the title back', async () => {
  for (const lang of ['en', 'ja']) {
    const l = L[lang];
    const p = await open(lang);
    await start(p);
    await edit(p, '#dup1', 'One');
    await openList(p);
    await rowsOf(p).nth(0).locator('button').click();
    const panel = await p.locator('#fixwords-panel').innerText();
    assert.equal(await p.locator('#fixwords-list-title').isVisible(), false);
    assert.equal(panel.includes(l.title), false);
    assert.equal(panel.includes(l.none), false);
    assert.equal(await p.locator('#fixwords-notice').isVisible(), true);
    assert.equal(await p.locator('#fixwords-reset-all').isVisible(), false);
    const done_ = p.locator('#fixwords-list-done');
    assert.equal(await done_.isVisible(), true);
    assert.equal(await done_.textContent(), l.close);
    const db = await done_.boundingBox(), pb = await p.locator('#fixwords-panel').boundingBox();
    assert.ok(db.height >= 44 && db.width > pb.width * 0.8);
    assert.equal(await activeId(p), 'fixwords-undo');
    // The cross stays at the right edge of the header without the title beside it.
    const xb = await p.locator('#fixwords-panel button[aria-label]').filter({ visible: true }).first().boundingBox();
    assert.ok(xb.x + xb.width > pb.x + pb.width - 40);
    // The notice reads as a status line, not as another boxed row.
    assert.equal(await p.locator('#fixwords-notice').evaluate(n => getComputedStyle(n).backgroundColor), 'rgba(0, 0, 0, 0)');
    await p.getByRole('button', { name: l.restore, exact: true }).click();
    assert.equal(await p.locator('#fixwords-list-title').isVisible(), true);
    assert.equal(await p.locator('#fixwords-list-title').textContent(), l.title);
    assert.equal(await done_.isVisible(), false);
    assert.equal(await rowsOf(p).count(), 1);
    await rowsOf(p).nth(0).locator('button').click();
    await done_.click();
    assert.equal(await p.locator('#fixwords-panel').isVisible(), false);
    // The title is hidden while the bar is open, so focus lands on the visible button that ends editing.
    assert.equal(await p.evaluate(() => document.activeElement.textContent), lang === 'en' ? 'Finish editing' : '直すのを終える');
    await done(p);
  }
});
test('revert one: handed-off status returns after Restore; a row revert makes it unsent', async () => {
  const p = await open('en', { permissions: ['clipboard-read', 'clipboard-write'] });
  await start(p);
  await edit(p, '#dup1', 'One'); await edit(p, '#dup2', 'Two');
  await sendReport(p);
  assert.equal(await p.locator('#fixwords-status').textContent(), 'Changes: 2 · Copied');
  await p.keyboard.press('Escape');
  await openList(p);
  await rowsOf(p).nth(1).locator('button').click();
  assert.equal((await stored(p)).sent.length > 0, true);
  await p.getByRole('button', { name: 'Restore', exact: true }).click();
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('#fixwords-status').textContent(), 'Changes: 2 · Copied');
  await openList(p);
  await rowsOf(p).nth(1).locator('button').click();
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('#fixwords-status').textContent(), 'Changes: 1 · Not sent yet');
  await done(p);
});
test('revert one: double click reverts only one row, Undo all confirm accept and cancel, sent cleared', async () => {
  const p = await open('en', { permissions: ['clipboard-read', 'clipboard-write'] });
  await start(p);
  await edit(p, '#dup1', 'One'); await edit(p, '#dup2', 'Two');
  await sendReport(p); await p.keyboard.press('Escape');
  await openList(p);
  await p.evaluate(() => { const b = document.querySelector('.fixwords-row button'); b.click(); document.querySelector('.fixwords-row button').click(); });
  assert.equal(await rowsOf(p).count(), 1);
  assert.equal(await p.locator('#dup2').textContent(), 'Two');
  p.once('dialog', async d => { assert.equal(d.message(), 'Reset all your wording changes?'); await d.dismiss(); });
  await p.locator('#fixwords-reset-all').click();
  assert.equal(await p.locator('#dup2').textContent(), 'Two');
  assert.equal(await p.locator('#fixwords-panel').isVisible(), true);
  p.once('dialog', async d => { await d.accept(); });
  await p.locator('#fixwords-reset-all').click();
  assert.equal(await p.locator('#dup2').textContent(), 'Baked daily');
  assert.equal(await p.locator('#fixwords-panel').isVisible(), false);
  assert.equal((await stored(p)).sent, undefined);
  await done(p);
});
test('revert one: SVG label rows (also with the label input open), tspan neighbours and HTML edge spaces are kept', async () => {
  const p = await open('en');
  await p.route('**/edge.html', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body:
    '<html lang="en"><head><title>T</title></head><body><h1>T</h1><p>a<span id="s"> Hello </span>b</p>' +
    '<svg viewBox="0 0 200 60" width="200"><text x="5" y="20"><tspan id="t1"> Left </tspan><tspan id="t2">Right</tspan></text></svg>' +
    '<script src="/fixwords.js"></script></body></html>' }));
  await p.goto(env.base + '/edge.html');
  await p.evaluate(() => localStorage.setItem('fixwords:/edge.html', JSON.stringify({ v: 1, closed: false, edits: [{ o: 'Hello', i: 1, n: 1, t: 'Hi' }] })));
  await p.reload();
  assert.equal(await p.locator('#s').evaluate(n => n.textContent), ' Hi ');
  await start(p);
  await p.locator('#t1').click();
  await p.locator('#fixwords-svg-input').fill('Changed'); await p.keyboard.press('Enter');
  assert.equal(await p.locator('#t1').evaluate(n => n.textContent), ' Changed ');
  await p.locator('#t1').click();
  await p.locator('#fixwords-svg-input').fill('Typing');
  await resetBtn(p).click();
  await p.locator('#fixwords-list-title').waitFor();
  assert.equal(await p.locator('#fixwords-svg-input').count(), 0);
  assert.equal(await rowsOf(p).count(), 2);
  assert.equal(await rowsOf(p).nth(1).locator('.fixwords-location').textContent(), 'Figure text; Under “T”');
  await rowsOf(p).nth(1).locator('button').click();
  assert.equal(await p.locator('#t1').evaluate(n => n.textContent), ' Left ');
  assert.equal(await p.locator('#t2').textContent(), 'Right');
  await p.waitForTimeout(550);
  await rowsOf(p).nth(0).locator('button').click();
  assert.equal(await p.locator('#s').evaluate(n => n.textContent), ' Hello ');
  await p.getByRole('button', { name: 'Restore', exact: true }).click();
  assert.equal(await p.locator('#s').evaluate(n => n.textContent), ' Hi ');
  p.once('dialog', async d => { await d.accept(); });
  await p.locator('#fixwords-reset-all').click();
  assert.equal(await p.locator('#s').evaluate(n => n.textContent), ' Hello ');
  await p.reload();
  assert.equal(await p.locator('#s').evaluate(n => n.textContent), ' Hello ');
  await done(p);
});
test('revert one with comments: rows list edits only, notes stay on row revert, Undo all deletes notes, notes-only list', async () => {
  const p = await open('en');
  await start(p);
  await edit(p, '#dup1', 'One');
  await openComment(p, '#dup2');
  await p.locator('#fixwords-note-input').fill('Why?'); await p.keyboard.press('Control+Enter');
  await openList(p);
  assert.equal(await rowsOf(p).count(), 1);
  await rowsOf(p).nth(0).locator('button').click();
  assert.equal(await p.locator('#dup1').textContent(), 'Baked daily');
  assert.equal((await stored(p)).notes.length, 1);
  assert.equal(await p.locator('#fixwords-reset-all').isVisible(), true);
  // Comments remain, so Undo all stays beside Close; the question title is gone with the rows.
  assert.equal(await p.locator('#fixwords-list-title').isVisible(), false);
  assert.equal(await p.locator('#fixwords-list-done').isVisible(), true);
  p.once('dialog', async d => { await d.accept(); });
  await p.locator('#fixwords-reset-all').click();
  assert.equal((await stored(p)).notes, undefined);
  assert.equal(await p.locator('#dup2').getAttribute('data-fixwords-noted'), null);
  assert.equal(await p.locator('#fixwords-panel').isVisible(), false);
  await done(p);
});
test('revert one: a list opened with comments only has no title and focuses Close', async () => {
  const p = await open('en');
  await start(p);
  await openComment(p, '#dup2');
  await p.locator('#fixwords-note-input').fill('Why?'); await p.keyboard.press('Control+Enter');
  await resetBtn(p).click(); await p.locator('#fixwords-list-done').waitFor();
  assert.equal(await rowsOf(p).count(), 0);
  assert.equal(await p.locator('#fixwords-list-title').isVisible(), false);
  assert.equal(await p.locator('#fixwords-reset-all').isVisible(), true);
  assert.equal(await activeId(p), 'fixwords-list-done');
  await done(p);
});
test('revert one: opening a comment or label closes the list, bar button hidden when nothing to undo', async () => {
  const p = await open('en');
  await start(p);
  assert.equal(await resetBtn(p).isVisible(), false);
  await edit(p, '#dup1', 'One');
  await openList(p);
  await p.locator('#label').click();
  assert.equal(await p.locator('#fixwords-panel').isVisible(), false);
  assert.equal(await p.locator('#fixwords-svg-input').count(), 1);
  await p.keyboard.press('Escape');
  await done(p);
});

// Verdict marks: a page opts in with {"marks":[...]} and data-fixwords-mark items.
async function openMarks(config, options = {}) {
  const context = await env.browser.newContext(options);
  const page = await context.newPage();
  page.errors = problems(page);
  page.markConfig = config;
  await page.route('**/marks-page.html', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body:
    require('node:fs').readFileSync('tests/fixtures/marks.html', 'utf8').replace(/<meta name="fixwords"[^>]*>/,
      page.markConfig === null ? '' : '<meta name="fixwords" content=\'' + JSON.stringify(page.markConfig) + '\'>') }));
  await page.goto(env.base + '/marks-page.html');
  return page;
}
const verdicts = (p, id) => p.locator('#' + id + ' .fixwords-marks button');
const checked = async (p, id) => (await verdicts(p, id).evaluateAll(b => b.map(x => x.getAttribute('aria-checked')))).join(',');
const storedMarks = p => p.evaluate(() => (JSON.parse(localStorage.getItem('fixwords:' + location.pathname)) || {}).marks);
test('marks: unsure choices open optional reasons in ja and en, save on the first text and report normally', async () => {
  for (const lang of ['ja', 'en']) {
    const p = await openMarks({ lang, marks: ['OK', '?', '保留？'] }, { permissions: ['clipboard-read', 'clipboard-write'] });
    const button = verdicts(p, 'm2').nth(1);
    await button.click();
    // Judging stays judging: the reason field opens without switching the page into editing.
    const notEditing = async () => {
      assert.equal(await p.locator('body').evaluate(n => n.classList.contains('fixwords-editing')), false);
      assert.equal(await p.locator('#m2a').getAttribute('contenteditable'), null);
      assert.equal(await p.getByRole('button', { name: lang === 'en' ? 'Finish editing' : '直すのを終える', exact: true }).count(), 0);
    };
    await notEditing();
    const input = p.locator('#fixwords-note-input');
    assert.equal(await input.getAttribute('placeholder'), lang === 'ja' ? '「?」の理由（任意）' : 'Why "?"? (optional)');
    assert.equal(await input.evaluate(n => n === document.activeElement), true);
    await input.fill('Need more detail');
    await p.keyboard.press('Control+Enter');
    assert.equal(await button.evaluate(n => n === document.activeElement), true);
    await notEditing();
    // The saved reason shows as a pin that reopens it, still outside editing.
    await p.locator('.fixwords-note-pin').click();
    assert.equal(await input.inputValue(), 'Need more detail');
    await p.keyboard.press('Escape');
    await notEditing();
    await p.locator('#fixwords-send').click();
    const report = await p.evaluate(() => navigator.clipboard.readText());
    assert.ok(report.includes('?: 2') || report.includes('?：2'));
    assert.ok(report.includes('Need more detail'));
    const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('fixwords:' + location.pathname)));
    assert.equal(saved.notes.find(n => n.c === 'Need more detail').o, '支払い');
    await button.click(); // Un-pick.
    assert.equal(await input.count(), 0);
    await verdicts(p, 'm2').nth(2).click(); // Existing comment is not reopened.
    assert.equal(await input.count(), 0);
    await done(p);
  }
});
test('marks: cancel or save empty keeps the verdict, returns focus, and un-pick does not open', async () => {
  const p = await openMarks({ marks: ['OK', '保留？'] });
  const button = verdicts(p, 'm1').nth(1);
  for (const key of ['Escape', 'Control+Enter']) {
    await button.click();
    const input = p.locator('#fixwords-note-input');
    assert.equal(await input.getAttribute('placeholder'), '「保留？」の理由（任意）');
    if (key === 'Escape') await input.fill('Discard this');
    await p.keyboard.press(key);
    assert.equal(await button.getAttribute('aria-checked'), 'true');
    assert.equal(await button.evaluate(n => n === document.activeElement), true);
    await button.click();
    assert.equal(await input.count(), 0);
    assert.equal(await button.getAttribute('aria-checked'), 'false');
  }
  const saved = await p.evaluate(() => JSON.parse(localStorage.getItem('fixwords:' + location.pathname)));
  assert.equal((saved.notes || []).length, 0);
  await done(p);
});
test('marks: reasons also open during editing, while elements without editable text only receive a verdict', async () => {
  const p = await openMarks({ marks: ['OK', '?'] });
  await start(p);
  await verdicts(p, 'm1').nth(1).click();
  assert.equal(await p.locator('#fixwords-note-input').isVisible(), true);
  await p.keyboard.press('Escape');
  // A deleted item takes a verdict but no reason: its text is out of the report.
  await verdicts(p, 'm1').nth(0).click();
  await deleteBlock(p, '#m1 > span:not(.fixwords-marks)');
  await verdicts(p, 'm1').nth(1).dispatchEvent('click');
  assert.equal(await verdicts(p, 'm1').nth(1).getAttribute('aria-checked'), 'true');
  assert.equal(await p.locator('#fixwords-note-input').count(), 0);
  await done(p);
  const q = await openMarks({ marks: ['?'] });
  await q.route('**/empty-mark.html', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body:
    '<html lang="en"><head><meta name="fixwords" content=\'{"marks":["?"]}\'></head><body>' +
    '<div id="empty" data-fixwords-mark="1"><img alt="Diagram"></div><script src="/fixwords.js"></script></body></html>' }));
  await q.goto(env.base + '/empty-mark.html');
  await verdicts(q, 'empty').first().click();
  assert.equal(await verdicts(q, 'empty').first().getAttribute('aria-checked'), 'true');
  assert.equal(await q.locator('#fixwords-note-input').count(), 0);
  assert.equal(await q.locator('body').evaluate(n => n.classList.contains('fixwords-editing')), false);
  await done(q);
});
test('marks: markNote overrides question defaults, ignores invalid entries, and an empty array disables reasons', async () => {
  for (const markNote of [['Hold', 'Missing', 3], []]) {
    const p = await openMarks({ lang: 'en', marks: ['OK', '?', 'Hold'], markNote });
    await verdicts(p, 'm1').nth(1).click();
    assert.equal(await p.locator('#fixwords-note-input').count(), 0);
    await verdicts(p, 'm1').nth(2).click();
    assert.equal(await p.locator('#fixwords-note-input').count(), markNote.length ? 1 : 0);
    if (markNote.length) {
      assert.equal(await p.locator('#fixwords-note-input').getAttribute('placeholder'), 'Why "Hold"? (optional)');
      await p.keyboard.press('Escape');
    }
    await done(p);
  }
});
test('marks: one radio group per item with the configured labels; invalid config adds none', async () => {
  const p = await openMarks({ marks: ['OK', 'NG', '例外'] });
  assert.equal(await p.locator('.fixwords-marks').count(), 4);
  assert.deepEqual(await verdicts(p, 'm1').allTextContents(), ['OK', 'NG', '例外']);
  assert.equal(await p.locator('#m1 .fixwords-marks').getAttribute('role'), 'radiogroup');
  assert.equal(await p.locator('#m1 .fixwords-marks').getAttribute('aria-label'), '1');
  assert.equal(await p.locator('#m3 .fixwords-marks').getAttribute('aria-label'), '3');
  assert.deepEqual(await verdicts(p, 'm1').evaluateAll(b => b.map(x => [x.type, x.getAttribute('role'), x.getAttribute('aria-checked')])),
    [['button', 'radio', 'false'], ['button', 'radio', 'false'], ['button', 'radio', 'false']]);
  assert.equal(await p.locator('#fixwords-bar').getAttribute('data-idle'), '');
  await done(p);
  const clean = await openMarks({ marks: [' OK ', 'OK', 'NG', 'この選択肢は十二文字を超えています', 7, '  '] });
  assert.deepEqual(await verdicts(clean, 'm1').allTextContents(), ['OK', 'NG']);
  await done(clean);
  for (const marks of [['a', 'b', 'c', 'd', 'e', 'f', 'g'], 'OK', [], ['', '  ', 3], { OK: 1 }, null]) {
    const q = await openMarks({ marks });
    assert.equal(await q.locator('.fixwords-marks').count(), 0);
    assert.equal(await q.locator('#m1 > span:first-child').count(), 0);
    await done(q);
  }
  const six = await openMarks({ marks: ['a', 'b', 'c', 'd', 'e', 'f'] });
  assert.equal(await verdicts(six, 'm1').count(), 6);
  await done(six);
  const none = await openMarks(null);
  assert.equal(await none.locator('.fixwords-marks').count(), 0);
  await done(none);
});
test('marks: click selects, a second click clears, duplicate ids stay in sync', async () => {
  const p = await openMarks({ marks: ['OK', 'NG', '例外'] });
  await verdicts(p, 'm1').nth(0).click();
  assert.equal(await checked(p, 'm1'), 'true,false,false');
  assert.equal(await checked(p, 'm4'), 'true,false,false');
  await verdicts(p, 'm4').nth(1).click();
  assert.equal(await checked(p, 'm1'), 'false,true,false');
  assert.equal(await checked(p, 'm4'), 'false,true,false');
  assert.equal(await checked(p, 'm2'), 'false,false,false');
  assert.deepEqual(await storedMarks(p), { 1: 'NG' });
  await verdicts(p, 'm1').nth(1).click();
  assert.equal(await checked(p, 'm4'), 'false,false,false');
  assert.equal(await storedMarks(p), undefined);
  await verdicts(p, 'm3').nth(2).click();
  assert.deepEqual(await storedMarks(p), { 3: '例外' });
  assert.equal((await p.evaluate(() => JSON.parse(localStorage.getItem('fixwords:' + location.pathname)).v)), 1);
  await done(p);
});
test('marks: verdicts survive a reload; a verdict whose choice left the meta is dropped', async () => {
  const p = await openMarks({ marks: ['OK', 'NG', '例外'] });
  await verdicts(p, 'm1').nth(0).click();
  await verdicts(p, 'm2').nth(2).click();
  await p.reload();
  assert.equal(await checked(p, 'm1'), 'true,false,false');
  assert.equal(await checked(p, 'm2'), 'false,false,true');
  assert.equal(await p.locator('#fixwords-bar').getAttribute('data-idle'), null);
  p.markConfig = { marks: ['OK', 'NG'] };
  await p.reload();
  assert.equal(await checked(p, 'm1'), 'true,false');
  assert.equal(await verdicts(p, 'm2').count(), 2);
  assert.equal(await checked(p, 'm2'), 'false,false');
  await verdicts(p, 'm3').nth(0).click();
  assert.deepEqual(await storedMarks(p), { 1: 'OK', 3: 'OK' });
  assert.equal(new URL(p.url()).search + new URL(p.url()).hash, '');
  await done(p);
});
test('marks: report lists verdicts grouped in config order before edits, in ja and en', async () => {
  for (const lang of ['ja', 'en']) {
    const p = await openMarks(lang === 'ja' ? { marks: ['OK', 'NG', '例外'] } : { lang: 'en', title: 'Acceptance', marks: ['OK', 'NG', 'Hold'] },
      { permissions: ['clipboard-read', 'clipboard-write'] });
    await verdicts(p, 'm2').nth(1).click();
    await verdicts(p, 'm1').nth(0).click();
    await start(p);
    await edit(p, '#m3 > span:first-child', lang === 'ja' ? 'メールが即時に届く' : 'Mail arrives');
    await p.locator('#fixwords-send').click();
    const report = await p.evaluate(() => navigator.clipboard.readText());
    assert.equal(report, lang === 'ja'
      ? '受け入れ確認 文言の直し\n\n判定（3件中 2件）\nOK：1\nNG：2\n未判定：3\n\n1. 元：メールが届く\n   新：メールが即時に届く'
      : 'Acceptance — Wording changes\n\nVerdicts (2 of 3)\nOK: 1\nNG: 2\nUnmarked: 3\n\n1. Before: メールが届く\n   After: Mail arrives');
    await done(p);
  }
  const q = await openMarks({ marks: ['OK', 'NG', '例外'] }, { permissions: ['clipboard-read', 'clipboard-write'] });
  for (const [id, i] of [['m1', 0], ['m2', 0], ['m3', 2]]) await verdicts(q, id).nth(i).click();
  await q.locator('#fixwords-send').click();
  assert.equal(await q.evaluate(() => navigator.clipboard.readText()), '受け入れ確認 文言の直し\n\n判定（3件中 3件）\nOK：1, 2\n例外：3');
  await done(q);
});
test('marks: bar status and send button count verdicts, edits and comments', async () => {
  for (const lang of ['ja', 'en']) {
    const p = await openMarks({ lang, marks: ['OK', 'NG'] }, { permissions: ['clipboard-read', 'clipboard-write'] });
    const ja = lang === 'ja';
    assert.equal(await p.locator('#fixwords-send').getAttribute('aria-disabled'), 'true');
    await verdicts(p, 'm1').nth(0).click();
    assert.equal(await p.locator('#fixwords-send').getAttribute('aria-disabled'), 'false');
    assert.equal(await p.locator('#fixwords-status').textContent(), ja ? '判定 1/3 ・ まだ送っていません' : 'Verdicts 1/3 · Not sent yet');
    assert.equal(await p.locator('#fixwords-send').textContent(), ja ? '結果を送る（判定 1/3）' : 'Send results (Verdicts 1/3)');
    await start(p);
    await edit(p, '#m3 > span:first-child', 'Mail');
    assert.equal(await p.locator('#fixwords-status').textContent(), ja ? '判定 1/3・直し 1 か所 ・ まだ送っていません' : 'Verdicts 1/3, changes: 1 · Not sent yet');
    assert.equal(await p.locator('#fixwords-send').textContent(), ja ? '結果を送る（判定 1/3・直し 1 か所）' : 'Send results (Verdicts 1/3, changes: 1)');
    await openComment(p, '#m1 > span:first-child');
    await p.locator('#fixwords-note-input').fill('Why?'); await p.keyboard.press('Control+Enter');
    assert.equal(await p.locator('#fixwords-send').textContent(), ja ? '結果を送る（判定 1/3・直し 1 か所・コメント 1 件）' : 'Send results (Verdicts 1/3, changes: 1, comments: 1)');
    await p.locator('#fixwords-send').click();
    await p.locator('#fixwords-panel').waitFor();
    assert.equal(await p.locator('#fixwords-status').textContent(), ja ? '判定 1/3・直し 1 か所・コメント 1 件 ・ 送る文章はコピー済みです' : 'Verdicts 1/3, changes: 1, comments: 1 · Copied');
    await done(p);
  }
});
test('marks: an item with its own text stays editable and keeps its buttons after the edit', async () => {
  const p = await openMarks({ marks: ['OK', 'NG'] }, { permissions: ['clipboard-read', 'clipboard-write'] });
  assert.equal(await p.locator('#m1 > span:first-child').first().textContent(), 'ログインできる');
  assert.equal(await p.locator('#m1').evaluate(n => n.firstElementChild.nextElementSibling.className), 'fixwords-marks');
  await start(p);
  assert.equal(await p.locator('#m1 > span:first-child').first().getAttribute('contenteditable'), 'plaintext-only');
  assert.equal(await p.locator('#m2a').getAttribute('contenteditable'), 'plaintext-only');
  assert.equal(await p.locator('#m2 > span').count(), 1);
  await edit(p, '#m1 > span:first-child', 'ログインに成功する');
  assert.equal(await verdicts(p, 'm1').count(), 2);
  await verdicts(p, 'm1').nth(1).click();
  await edit(p, '#m2a', '決済');
  assert.equal(await verdicts(p, 'm2').count(), 2);
  await p.locator('#fixwords-send').click();
  assert.equal(await p.evaluate(() => navigator.clipboard.readText()),
    '受け入れ確認 文言の直し\n\n判定（3件中 1件）\nNG：1\n未判定：2, 3\n\n1. 元：ログインできる\n   新：ログインに成功する\n\n2. 元：支払い\n   新：決済');
  await p.reload();
  assert.equal(await p.locator('#m1 > span:first-child').first().textContent(), 'ログインに成功する');
  assert.equal(await checked(p, 'm1'), 'false,true');
  await done(p);
});
test('marks: buttons are never editable and never open a comment field', async () => {
  const p = await openMarks({ marks: ['OK', 'NG'] });
  await start(p);
  assert.equal(await p.locator('.fixwords-marks [contenteditable], .fixwords-marks[contenteditable], [data-fixwords-editable] .fixwords-marks').count(), 0);
  await verdicts(p, 'm1').nth(0).click();
  assert.equal(await p.locator('#fixwords-note-input').count(), 0);
  assert.equal(await checked(p, 'm1'), 'true,false');
  assert.equal(await p.locator('.fixwords-marks [tabindex="0"][role="button"], .fixwords-marks[role="button"]').count(), 0);
  await verdicts(p, 'm1').nth(1).click();
  assert.equal(await p.locator('#fixwords-note-input').count(), 0);
  assert.equal(await checked(p, 'm1'), 'false,true');
  await verdicts(p, 'm3').nth(0).focus();
  await p.keyboard.press('Enter');
  assert.equal(await p.locator('#fixwords-note-input').count(), 0);
  assert.equal(await checked(p, 'm3'), 'true,false');
  await openComment(p, '#m1 > span:first-child');
  assert.equal(await p.locator('#fixwords-note-input').count(), 1);
  await p.keyboard.press('Escape');
  assert.equal(await p.locator('[data-fixwords-noted]').count(), 0);
  await done(p);
});
test('marks: undo all clears verdicts too', async () => {
  const p = await openMarks({ marks: ['OK', 'NG'] });
  await verdicts(p, 'm1').nth(0).click();
  await verdicts(p, 'm3').nth(1).click();
  await p.locator('#fixwords-reset').click();
  let message = '';
  p.once('dialog', async d => { message = d.message(); await d.accept(); });
  await p.locator('#fixwords-reset-all').click();
  assert.equal(message, '直した文言とコメント、判定をすべて元に戻します。よろしいですか？');
  assert.equal(await checked(p, 'm1'), 'false,false');
  assert.equal(await checked(p, 'm4'), 'false,false');
  assert.equal(await checked(p, 'm3'), 'false,false');
  assert.equal(await storedMarks(p), undefined);
  assert.equal(await p.locator('#fixwords-send').getAttribute('aria-disabled'), 'true');
  await done(p);
  const en = await openMarks({ marks: ['OK', 'NG'], lang: 'en' });
  await verdicts(en, 'm1').nth(0).click();
  await en.locator('#fixwords-reset').click();
  en.once('dialog', async d => { message = d.message(); await d.dismiss(); });
  await en.locator('#fixwords-reset-all').click();
  assert.equal(message, 'Reset all your wording changes, comments and verdicts?');
  await done(en);
});
test('marks: dark colour scheme reaches the verdict buttons', async () => {
  const colours = async scheme => {
    const p = await openMarks({ marks: ['OK', 'NG'] }, { colorScheme: scheme });
    await verdicts(p, 'm1').nth(0).click();
    const c = await verdicts(p, 'm1').evaluateAll(b => b.map(x => getComputedStyle(x).backgroundColor));
    await done(p);
    return c;
  };
  assert.deepEqual(await colours('light'), ['rgb(11, 110, 102)', 'rgb(255, 255, 255)']);
  assert.deepEqual(await colours('dark'), ['rgb(53, 179, 167)', 'rgb(31, 35, 41)']);
});
test('marks: an id that is an Object.prototype name survives a reload', async () => {
  const p = await openMarks({ marks: ['OK', 'NG'] });
  await p.route('**/proto-page.html', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body:
    require('node:fs').readFileSync('tests/fixtures/marks.html', 'utf8').replace('data-fixwords-mark="2"', 'data-fixwords-mark="__proto__"') }));
  await p.goto(env.base + '/proto-page.html');
  await verdicts(p, 'm2').nth(1).click();
  await p.reload();
  // The fixture's own meta offers OK, NG and 例外.
  assert.equal(await checked(p, 'm2'), 'false,true,false');
  await done(p);
});

async function deleteBlock(p, selector) {
  await p.locator(selector).focus();
  await p.locator('#fixwords-delete').click();
}
async function blockReport(p) {
  await p.locator('#fixwords-send').click();
  await p.locator('#fixwords-panel').waitFor();
  const value = await p.locator('#fixwords-panel textarea').inputValue();
  await p.locator('#fixwords-panel').getByRole('button', { name: /^(Close|閉じる)$/ }).click();
  return value;
}
test('deletions: row from cell, original text, focus, suppressed edits and notes survive reload and undo', async () => {
  const p = await open('blocks'); await start(p);
  await edit(p, '#cell1', 'Edited');
  await openComment(p, '#cell2');
  await p.locator('#fixwords-note-input').fill('Question?'); await p.keyboard.press('Control+Enter');
  await deleteBlock(p, '#cell1');
  assert.equal(await p.locator('#row').getAttribute('data-fixwords-deleted'), '');
  assert.equal(await p.locator('#row [contenteditable], #row [tabindex]').count(), 0);
  assert.equal(await p.locator('.fixwords-deleted-tag').evaluate(n => n === document.activeElement), true);
  assert.equal(await p.locator('.fixwords-note-pin').count(), 0);
  let value = await blockReport(p);
  assert.match(value, /1\. 削除：One ｜ Two/); assert.doesNotMatch(value, /新：|Question/);
  await p.reload(); await start(p);
  await p.locator('.fixwords-deleted-tag').click();
  assert.equal(await p.locator('#cell1').textContent(), 'Edited');
  value = await blockReport(p); assert.match(value, /新：Edited/); assert.match(value, /Question/);
  await done(p);
});
test('deletions: paragraph occurrence, heading, list item, fallback block, document order and undo list', async () => {
  const p = await open('blocks'); await start(p);
  await deleteBlock(p, '#para2'); await deleteBlock(p, '#item > span:first-child');
  await p.locator('#item .fixwords-marks button').first().click();
  assert.equal(await p.locator('#item .fixwords-marks button').first().getAttribute('aria-checked'), 'true');
  await deleteBlock(p, '#heading'); await deleteBlock(p, '#plain');
  const value = await blockReport(p);
  assert.match(value, /1\. 削除：Section/);
  assert.match(value, /2\. 削除（2か所目／全2か所・見出し「Section」の下）：Repeated/);
  assert.match(value, /3\. 削除：List text/); assert.match(value, /4\. 削除：Plain block/);
  await p.locator('#fixwords-reset').click();
  assert.equal(await p.locator('.fixwords-row').count(), 4);
  await p.locator('.fixwords-row button').first().click();
  assert.equal(await p.locator('#heading').getAttribute('data-fixwords-deleted'), null);
  await p.locator('#fixwords-undo').click();
  assert.equal(await p.locator('#heading').getAttribute('data-fixwords-deleted'), '');
  p.once('dialog', d => d.accept()); await p.locator('#fixwords-reset-all').click();
  assert.equal(await p.locator('[data-fixwords-deleted], .fixwords-deleted-tag').count(), 0);
  await done(p);
});
test('deletions: localized counts, toolbar geometry and SVG exclusion', async () => {
  for (const lang of ['ja', 'en']) for (const width of [390, 1280]) for (const colorScheme of ['light', 'dark']) {
    const p = await open('blocks', { viewport: { width, height: 900 }, colorScheme });
    await p.route('**/localized.html', r => r.fulfill({ contentType: 'text/html', body:
      require('node:fs').readFileSync('tests/fixtures/blocks.html', 'utf8').replace('lang="ja"', 'lang="' + lang + '"').replace('{"marks":["OK","NG"]}', '{}') }));
    await p.goto(env.base + '/localized.html'); await start(p);
    await edit(p, '#para1', 'Changed'); await deleteBlock(p, '#cell1');
    assert.equal(await p.locator('#fixwords-send').textContent(), lang === 'ja' ? '直した内容を送る（直し 1 か所・削除 1 か所）' : 'Send your changes (changes: 1, deletions: 1)');
    assert.match(await p.locator('#fixwords-status').textContent(), lang === 'ja' ? /直し 1 か所・削除 1 か所/ : /changes: 1, deletions: 1/);
    await p.locator('#para2').focus();
    const box = await p.locator('#fixwords-tools').boundingBox(), bar = await p.locator('#fixwords-bar').boundingBox();
    assert.ok(box.x >= 7 && box.x + box.width <= width - 7 && box.y >= 7 && box.y + box.height < bar.y);
    await p.locator('#svg').click(); assert.equal(await p.locator('#fixwords-delete').isVisible(), false);
    await done(p);
  }
});
test('deletions: old saved edits without deletes still load', async () => {
  const p = await open('en', {}, () => localStorage.setItem('fixwords:/en.html', JSON.stringify({ v: 1, edits: [{ o: 'Baked daily', i: 2, n: 2, t: 'Old edit' }] })));
  assert.equal(await p.locator('#dup2').textContent(), 'Old edit');
  assert.equal(await p.locator('[data-fixwords-deleted]').count(), 0); await done(p);
});

async function openNested(p, body) {
  await p.route('**/nested.html', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body:
    '<html lang="en"><title>Nested</title><body>' + body + '<script src="/fixwords.js"></script></body></html>' }));
  await p.goto(env.base + '/nested.html');
}
for (const kind of ['list', 'table']) {
  test('deletions: nested ' + kind + ' originals, counts and child state survive outer undo and reload', async () => {
    const p = await open();
    await openNested(p, kind === 'list'
      ? '<ul><li><span id="parent">Parent</span><ul><li id="child">Child</li></ul><span>Tail</span></li></ul>'
      : '<table><tr><td id="parent">Parent</td><td><table><tr><td id="child">Child</td></tr></table></td><td>Tail</td></tr></table>');
    await start(p);
    await edit(p, '#child', 'Changed child');
    await note(p, '#child', 'Child question');
    // An outer deletion alone suppresses the child's edit and note, using source originals.
    await deleteBlock(p, '#parent');
    let report = await blockReport(p);
    assert.match(report, kind === 'list' ? /1\. Delete: Parent⏎Child⏎Tail/ : /1\. Delete: Parent \| Child \| Tail/);
    assert.doesNotMatch(report, /After:|Child question/);
    await p.locator('.fixwords-deleted-tag').click();
    report = await blockReport(p);
    assert.match(report, /After: Changed child/);
    assert.match(report, /Child question/);
    await deleteBlock(p, '#child');
    await deleteBlock(p, '#parent');
    assert.equal(await p.locator('#fixwords-send').textContent(), 'Send your changes (deletions: 1)');
    assert.equal(await p.locator('.fixwords-deleted-tag').count(), 1);
    report = await blockReport(p);
    assert.match(report, kind === 'list' ? /1\. Delete: Parent⏎Child⏎Tail/ : /1\. Delete: Parent \| Child \| Tail/);
    assert.doesNotMatch(report, /2\.|Changed child|Child question/);
    await p.reload(); await start(p);
    await p.locator('.fixwords-deleted-tag').click();
    assert.equal(await p.locator('#child').getAttribute('contenteditable'), null);
    assert.match(await blockReport(p), /1\. Delete: Child/);
    await p.locator('.fixwords-deleted-tag').click();
    report = await blockReport(p);
    assert.match(report, /After: Changed child/);
    assert.match(report, /Child question/);
    await done(p);
  });
}
test('toolbar: click and tap on non-focusable text hide it; toolbar and note retain focus access', async () => {
  for (const touch of [false, true]) {
    const p = await open('en', { hasTouch: touch });
    await start(p);
    await p.locator('#dup1').focus();
    await p.keyboard.press('Tab');
    assert.equal(await p.locator('#fixwords-tools').isVisible(), true);
    await p.keyboard.press('Escape');
    await p.locator('#fixwords-tools button').first().click();
    assert.equal(await p.locator('#fixwords-note-input').isVisible(), true);
    await p.keyboard.press('Escape');
    // A newly inserted static node is deliberately outside the boot-time editable items.
    await p.evaluate(() => {
      const text = document.createElement('div'); text.id = 'static-text'; text.textContent = 'Static text';
      text.style.cssText = 'position:fixed;top:250px;left:10px'; document.body.append(text);
    });
    await p.locator('#dup1').click();
    if (touch) await p.locator('#static-text').tap(); else await p.locator('#static-text').click();
    assert.equal(await p.evaluate(() => document.activeElement === document.body), true);
    await p.waitForFunction(() => document.querySelector('#fixwords-tools').hidden);
    await done(p);
  }
});
test('deletions: suppressed SVG boxes disappear and own tabindex survives saved deletion and restore', async () => {
  const p = await open();
  await openNested(p, '<ul><li><span id="parent">Parent</span><svg width="100" height="40"><text id="label" tabindex="-1" role="note" x="0" y="20">Label</text></svg></li></ul>');
  await start(p);
  assert.equal(await p.locator('.fixwords-box').count(), 1);
  await deleteBlock(p, '#parent');
  assert.equal(await p.locator('.fixwords-box').count(), 0);
  assert.equal(await p.locator('#label').getAttribute('tabindex'), null);
  await p.reload(); await start(p);
  assert.equal(await p.locator('.fixwords-box').count(), 0);
  // The deleted tag sits over the block's corner, so dispatch the click on the label itself.
  await p.locator('#label').dispatchEvent('click');
  await p.locator('#label').dispatchEvent('keydown', { key: 'Enter', bubbles: true });
  assert.equal(await p.locator('#fixwords-svg-input').count(), 0);
  await p.locator('.fixwords-deleted-tag').click();
  assert.equal(await p.locator('.fixwords-box').count(), 1);
  await p.getByRole('button', { name: 'Finish editing', exact: true }).click();
  assert.equal(await p.locator('#label').getAttribute('tabindex'), '-1');
  assert.equal(await p.locator('#label').getAttribute('role'), 'note');
  await done(p);
});

test('markTap requires true and valid marks', async () => {
  for (const markTap of [undefined, false, 'true', true]) {
    const p = await openMarks({ markTap, marks: markTap === true ? [] : ['Keep'] });
    assert.equal(await p.locator('.fixwords-stamp,#fixwords-dock').count(), 0);
    assert.equal(await p.locator('.fixwords-marks').count() > 0, markTap !== true);
    await done(p);
  }
});
test('markTap selects separately, shares verdicts and restores stamps', async () => {
  const p = await open('marks-tap');
  const stamps = p.locator('.fixwords-stamp'), radios = p.getByRole('radio');
  assert.equal(await stamps.count(), 5);
  assert.equal(await p.locator('article [role=radio]').count(), 0);
  await p.locator('article a').click();
  assert.equal(await radios.count(), 0);
  await p.locator('article').first().click();
  assert.equal(await p.locator('#fixwords-status').innerText(), 'Verdicts 0/4');
  await radios.first().click();
  assert.equal(await stamps.nth(2).innerText(), 'Keep');
  await radios.nth(1).click();
  assert.equal(await stamps.first().innerText(), 'Remove');
  await radios.nth(1).click();
  assert.equal(await storedMarks(p), undefined);
  await radios.first().click();
  await p.locator('article').first().click();
  assert.equal(await radios.count(), 0);
  await p.reload();
  assert.equal(await stamps.nth(2).innerText(), 'Keep');
  await p.click('#fixwords-reset');
  p.once('dialog', dialog => dialog.accept());
  await p.click('#fixwords-reset-all');
  assert.equal(await stamps.first().innerText(), '');
  await done(p);
});
test('markTap edits one card and reports wording, reason and verdict', async () => {
  for (const ja of [false, true]) {
    const p = await open('marks-tap', {}, ja ? () => {
      document.addEventListener('DOMContentLoaded', () => { document.documentElement.lang = 'ja'; });
    } : undefined);
    await p.locator('article').first().click();
    const dock = p.locator('#fixwords-dock');
    assert.ok(await dock.isVisible());
    assert.ok(await dock.getByText(ja ? '💬 コメント' : '💬 Comment').isVisible());
    await p.getByRole('radio').nth(2).click();
    assert.equal(await p.locator('#fixwords-note-input,[contenteditable]').count(), 0);
    await dock.getByText(ja ? '💬 理由を書く' : '💬 Add a reason').click();
    await p.fill('#fixwords-note-input', 'Check price');
    await p.click('#fixwords-note-close');
    assert.equal(await dock.locator(':focus').innerText(), ja ? '💬 コメントを直す' : '💬 Edit comment');
    await dock.getByText(ja ? '✎ 文言を直す' : '✎ Fix wording').click();
    assert.equal(await p.locator('[data-fixwords-editable]').count(), 1);
    assert.ok(await p.locator('article span:focus').isVisible());
    await p.keyboard.press('Escape');
    await edit(p, 'article:first-of-type span', 'Roll $4');
    await dock.getByText(ja ? '次へ' : 'Next').click();
    assert.equal(await p.locator('[contenteditable]').count(), 0);
    await p.locator('article').nth(1).click();
    await p.click('#fixwords-send');
    await p.waitForSelector('#fixwords-panel textarea');
    const report = await p.inputValue('#fixwords-panel textarea');
    for (const s of ['Check?', 'Roll $4', 'Check price']) assert.ok(report.includes(s));
    await done(p);
  }
});
test('markTap keyboard, whole-page editing and folded bar', async () => {
  const p = await open('marks-tap');
  await start(p);
  await p.locator('article span').first().click();
  assert.ok(await p.locator('article span:focus').isVisible());
  const stamp = p.locator('.fixwords-stamp').first();
  assert.ok(await stamp.isVisible());
  await stamp.press('Enter');
  assert.equal(await p.locator('[contenteditable]').count(), 0);
  assert.equal(await p.locator(':focus').innerText(), 'Keep');
  await p.keyboard.press('2');
  await p.keyboard.press('Escape');
  assert.ok(await p.locator('.fixwords-stamp:focus').isVisible());
  await p.keyboard.press('Space');
  assert.equal(await p.locator(':focus').innerText(), 'Remove');
  await p.click('#fixwords-hide');
  await stamp.click();
  assert.ok(await p.locator('#fixwords-dock').isVisible());
  await p.click('#fixwords-close');
  assert.equal(await stamp.getAttribute('aria-pressed'), 'false');
  await stamp.click();
  assert.ok(await p.locator('#fixwords-dock').isVisible());
  await done(p);
});
test('markTap phone navigation keeps cards above the bar through Done', async () => {
  const p = await open('marks-tap', { viewport: {width:390,height:844}, hasTouch:true });
  await p.locator('article').first().tap();
  assert.equal(await p.getByRole('radio').count(), 4);
  await p.getByRole('radio').first().tap();
  for (let i = 1; i < 5; i++) {
    await p.getByText('Next', {exact:true}).tap();
    const card = await p.locator('article').nth(i).boundingBox();
    assert.ok(card.y >= 0 && card.y + card.height <= (await p.locator('#fixwords-bar').boundingBox()).y);
    assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= 390));
    if (i === 3) assert.equal(await p.locator('#fixwords-dock button:visible').count(), 5);
  }
  await p.getByText('Done', {exact:true}).tap();
  assert.ok(await p.locator('#fixwords-send').isVisible());
  await done(p);
});
// Rewrites the bakery page before fixwords starts.
async function openCards(body, opts = {}) {
  return open('marks-tap', opts, new Function(`document.addEventListener('DOMContentLoaded', () => {
    document.querySelectorAll('article').forEach(a => a.remove());
    document.body.insertAdjacentHTML('afterbegin', ${JSON.stringify(body)});
  })`));
}
const tag = (id, style = '', inner = `<p>${id} $2</p>`) => `<article data-fixwords-mark="${id}" style="${style}">${inner}</article>`;
test('markTap: a tap never scrolls a card whose lower edge is already clear of the bar', async () => {
  const p = await openCards('<div style="height:900px"></div>' + tag('Tall', 'height:1800px') + tag('Low') + '<div style="height:900px"></div>', { viewport: { width: 390, height: 844 } });
  await p.evaluate(() => scrollTo(0, 1500));
  await p.mouse.click(100, 300);
  assert.ok(await p.locator('#fixwords-dock').isVisible());
  assert.equal(await p.evaluate(() => scrollY), 1500);
  await p.mouse.click(100, 300);
  await p.evaluate(() => { const r = document.querySelectorAll('article')[1].getBoundingClientRect(); scrollBy({ top: r.top + 40, behavior: 'instant' }); });
  const y = await p.evaluate(() => scrollY);
  await p.mouse.click(100, 40);
  assert.ok(await p.locator('#fixwords-dock').isVisible());
  assert.equal(await p.evaluate(() => scrollY), y);
  await done(p);
});
test('markTap: Next keeps the last card clear of the bar above phone width', async () => {
  const p = await openCards(['A', 'B', 'C', 'D', 'E', 'F'].map(id => tag(id)).join(''), { viewport: { width: 844, height: 390 } });
  await p.locator('article').first().click();
  for (let i = 0; i < 5; i++) await p.getByText('Next', { exact: true }).click();
  const [stamp, bar] = [await p.locator('.fixwords-stamp').last().boundingBox(), await p.locator('#fixwords-bar').boundingBox()];
  assert.ok(stamp.y >= 0 && stamp.y + stamp.height <= bar.y, JSON.stringify([stamp, bar]));
  await done(p);
});
test('markTap: Next skips cards that are not shown and ends on the last shown one', async () => {
  const p = await openCards(tag('A') + tag('B', 'display:none') + `<details><summary>More</summary>${tag('C')}</details>` + tag('D') + tag('E', 'display:none'));
  await p.locator('article').first().click();
  await p.getByText('Next', { exact: true }).click();
  assert.equal(await p.locator('#fixwords-dock-label').innerText(), 'Verdict for D');
  await p.getByRole('radio').first().click();
  await p.getByText('Done', { exact: true }).press('Enter');
  assert.equal(await p.locator('#fixwords-dock').isVisible(), false);
  assert.equal(await p.locator(':focus').getAttribute('id'), 'fixwords-send');
  await done(p);
});
test('markTap: Next reveals a card inside a scrolling container', async () => {
  const p = await openCards(`<div style="height:400px;overflow:auto">${['A', 'B', 'C', 'D', 'E'].map(id => tag(id)).join('')}</div>`, { viewport: { width: 390, height: 844 } });
  await p.locator('article').first().click();
  for (let i = 1; i < 5; i++) {
    await p.getByText('Next', { exact: true }).click();
    const [box, c] = [await p.locator('.fixwords-stamp').nth(i).boundingBox(), await p.locator('div').first().boundingBox()];
    assert.ok(box.y >= c.y && box.y + box.height <= c.y + c.height + 1, JSON.stringify([i, box, c]));
  }
  await done(p);
});
test('markTap: page button and spacing rules do not reshape the stamp, and a clipping card keeps it whole', async () => {
  const p = await openCards('<style>#x article button{display:block;width:100%;height:80px;margin:12px 0;float:left}#x article>*+*{margin-top:40px}</style><div id="x">' + tag('A') + tag('B', 'overflow:hidden') + '</div>');
  const [stamp, card] = [await p.locator('.fixwords-stamp').first().boundingBox(), await p.locator('article').first().boundingBox()];
  assert.ok(stamp.width < 60 && stamp.height < 60, JSON.stringify(stamp));
  assert.ok(Math.abs(stamp.y + stamp.height / 2 - card.y) < 3, JSON.stringify([stamp, card]));
  const [inside, clip] = [await p.locator('.fixwords-stamp').last().boundingBox(), await p.locator('article').last().boundingBox()];
  assert.ok(inside.y >= clip.y, JSON.stringify([inside, clip]));
  await done(p);
});
test('markTap: keys on a nested card leave the outer verdict alone; Escape while typing keeps the edit going', async () => {
  const p = await openCards(tag('Outer', '', '<p>Tray</p>' + tag('Inner')));
  await p.locator('article p').first().click();
  assert.equal(await p.locator('#fixwords-dock-label').innerText(), 'Verdict for Outer');
  await p.locator('[data-fixwords-mark=Inner] > .fixwords-stamp').focus();
  await p.keyboard.press('1');
  assert.equal(await storedMarks(p), undefined);
  await p.locator('#fixwords-dock').getByText('✎ Fix wording').click();
  assert.equal(await p.locator('[contenteditable]').count(), 1);
  await p.keyboard.press('1'); await p.keyboard.press('Escape');
  assert.equal(await storedMarks(p), undefined);
  assert.equal(await p.locator('[contenteditable]').count(), 1);
  assert.ok(await p.locator('#fixwords-dock').isVisible());
  await done(p);
});
test('markTap: the edit can still be finished after the card is marked for deletion', async () => {
  const p = await openCards(`<ul><li data-fixwords-mark="A">Rye $3</li><li data-fixwords-mark="B">Oat $4</li></ul>`);
  await p.locator('li').first().click();
  await p.locator('#fixwords-dock').getByText('✎ Fix wording').click();
  await p.click('#fixwords-delete');
  await p.locator('#fixwords-dock').getByText('Finish editing').click();
  assert.equal(await p.locator('body.fixwords-editing').count(), 0);
  assert.equal(await p.locator(':focus').innerText(), 'Next');
  await done(p);
});
test('markTap: page hover and press effects do not move the stamp away from the pointer', async () => {
  const p = await openCards('<style>#x button:hover{transform:translateY(-2px)}#x button:active{transform:scale(.97)}</style><div id="x">' + tag('A') + '</div>');
  const box = await p.locator('.fixwords-stamp').boundingBox();
  await p.mouse.click(box.x + box.width / 2, box.y + 5);
  assert.ok(await p.locator('#fixwords-dock').isVisible());
  await done(p);
});
test('markTap: a wide page without margins still lifts the last card clear of the bar', async () => {
  const p = await openCards('<style>body{margin:0}article:last-of-type{margin-bottom:0!important}</style>' + ['A', 'B', 'C', 'D', 'E', 'F'].map(id => tag(id)).join(''), { viewport: { width: 1000, height: 700 } });
  await p.locator('article').first().click();
  for (let i = 0; i < 5; i++) await p.getByText('Next', { exact: true }).click();
  const [card, bar] = [await p.locator('article').last().boundingBox(), await p.locator('#fixwords-bar').boundingBox()];
  assert.ok(card.y + card.height <= bar.y, JSON.stringify([card, bar]));
  await done(p);
});
// Replaces the settings and adds page CSS before fixwords starts.
async function openStyled(config, css, opts = {}) {
  return open('marks-tap', opts, new Function(`document.addEventListener('DOMContentLoaded', () => {
    document.querySelector('meta[name=fixwords]').content = ${JSON.stringify(JSON.stringify({ marks: ['Keep', 'Remove', 'Check?'], markTap: true, ...config }))};
    document.head.insertAdjacentHTML('beforeend', ${JSON.stringify('<style>' + css + '</style>')});
  })`));
}
const phone = { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true };
const oneByOne = p => p.getByText('Answer one by one', { exact: true });
const cardNow = p => p.locator('article:visible').evaluateAll(all => all.map(a => a.getAttribute('data-fixwords-mark')).join());
const nextCard = (p, id) => p.waitForFunction(id => {
  const seen = [...document.querySelectorAll('article')].filter(a => a.getClientRects().length);
  return seen.length === 1 && seen[0].getAttribute('data-fixwords-mark') === id && !document.querySelector('#fixwords-toward:not([hidden])');
}, id, { timeout: 8000 });
const inList = p => p.waitForFunction(() => [...document.querySelectorAll('article')].every(a => a.getClientRects().length), null, { timeout: 8000 });
// Real touches: the browser decides between scrolling and handing the gesture to the page.
async function swipe(p, from, to, { steps = 8, wait = 16, end = true } = {}) {
  const cdp = await p.context().newCDPSession(p);
  const at = i => [{ x: from[0] + (to[0] - from[0]) * i / steps, y: from[1] + (to[1] - from[1]) * i / steps }];
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: at(0) });
  for (let i = 1; i <= steps; i++) {
    await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: at(i) });
    await p.waitForTimeout(wait);
  }
  if (!end) return cdp;
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  // Chromium sends no click for a tap this soon after a swipe.
  await p.waitForTimeout(500);
}
test('markSwipe: right, left and up answer one card at a time, and the list is the one markTap makes', async () => {
  const p = await open('marks-swipe', phone);
  // The first visit shows the page and its explanation.
  assert.ok(await p.locator('#intro').isVisible());
  assert.equal(await p.locator('#fixwords-status').innerText(), 'Verdicts 0/4');
  await oneByOne(p).tap();
  await nextCard(p, 'Cake 1');
  assert.equal(await p.locator('#intro').isVisible(), false);
  assert.deepEqual(await p.getByRole('radio').allInnerTexts(), ['Different', 'Unsure', 'Same']);
  const cdp = await swipe(p, [100, 100], [300, 110], { end: false });
  // The card leaving the screen must not widen the page, or the bar would no longer fit.
  assert.deepEqual(await p.evaluate(() => [innerWidth, document.querySelector('#fixwords-bar').getBoundingClientRect().width]), [390, 390]);
  assert.equal(await p.locator('#fixwords-toward').innerText(), 'Same →');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await nextCard(p, 'Cake 2');
  await swipe(p, [300, 200], [100, 190]);
  await nextCard(p, 'Cake 3');
  await swipe(p, [200, 400], [205, 200]);
  await nextCard(p, 'Cake 4');
  assert.deepEqual(await storedMarks(p), { 'Cake 1': 'Same', 'Cake 2': 'Different', 'Cake 3': 'Unsure' });
  assert.equal(await p.evaluate(() => scrollX + document.documentElement.scrollWidth - innerWidth), 0);
  await p.getByRole('radio', { name: 'Same' }).tap();
  await inList(p);
  assert.ok(await p.locator('#intro').isVisible());
  assert.equal(await oneByOne(p).isVisible(), false);
  const list = async page => {
    await page.locator('#fixwords-send').click();
    await page.waitForSelector('#fixwords-panel textarea');
    return page.inputValue('#fixwords-panel textarea');
  };
  const swiped = await list(p), saved = await p.evaluate(() => localStorage.getItem('fixwords:' + location.pathname));
  await done(p);
  const q = await open('marks-tap');
  await q.route('**/marks-swipe.html', async route => route.fulfill({ contentType: 'text/html; charset=utf-8',
    body: require('node:fs').readFileSync('tests/fixtures/marks-swipe.html', 'utf8').replace(',"markSwipe":true', '') }));
  await q.goto(env.base + '/marks-swipe.html');
  await q.evaluate(value => localStorage.setItem('fixwords:' + location.pathname, value), saved);
  await q.reload();
  assert.equal(await q.locator('#fixwords-swipe,#fixwords-toward,[data-fixwords-away]').count(), 0);
  assert.equal(await list(q), swiped);
  await done(q);
});
test('markSwipe: scrolling, short, slanted, edge and two-finger moves are not answers', async () => {
  const p = await open('marks-swipe', phone);
  await oneByOne(p).tap();
  await swipe(p, [100, 200], [160, 200], { wait: 60 });
  await swipe(p, [100, 200], [250, 340]);
  await swipe(p, [5, 200], [300, 200]);
  await swipe(p, [385, 200], [100, 200]);
  await swipe(p, [200, 200], [200, 500]);
  // Out and back again.
  const cdp = await p.context().newCDPSession(p);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 100, y: 200 }] });
  for (const x of [200, 300, 200, 105]) await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x, y: 200 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await p.waitForTimeout(250);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 100, y: 200, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: 260, y: 200, id: 1 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: 260, y: 200, id: 1 }, { x: 200, y: 300, id: 2 }] });
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await p.waitForTimeout(250);
  assert.equal(await storedMarks(p), undefined);
  assert.equal(await cardNow(p), 'Cake 1');
  assert.equal(await p.locator('article').first().evaluate(a => a.style.translate + a.style.rotate + a.style.transition), '');
  await p.getByRole('radio', { name: 'Same' }).tap();
  await nextCard(p, 'Cake 2');
  // On a card longer than the screen, up and down only scroll.
  assert.equal(await p.getByRole('radio', { name: 'Unsure' }).getAttribute('data-arrow'), null);
  await swipe(p, [200, 600], [200, 150]);
  await p.waitForFunction(() => scrollY > 200);
  for (let i = 0; i < 5; i++) await swipe(p, [200, 600], [205, 100], { steps: 4 });
  await p.waitForTimeout(300);
  assert.equal(await cardNow(p), 'Cake 2');
  await swipe(p, [100, 300], [300, 300]);
  await nextCard(p, 'Cake 3');
  assert.ok((await p.locator('article:visible').boundingBox()).y >= 0);
  await done(p);
});
test('markSwipe: skip, go back, comment, stop and resume, and a partial list', async () => {
  const p = await open('marks-swipe', phone);
  await oneByOne(p).tap();
  const dock = p.locator('#fixwords-dock');
  assert.ok(await dock.getByText('Go back').isDisabled());
  await dock.getByText('💬 Comment').tap();
  await p.fill('#fixwords-note-input', 'Looks older');
  await p.locator('#fixwords-note-close').tap();
  await swipe(p, [100, 200], [300, 200]);
  await nextCard(p, 'Cake 2');
  await dock.getByText('Go back').tap();
  await nextCard(p, 'Cake 1');
  assert.equal(await storedMarks(p), undefined);
  assert.ok(await dock.getByText('💬 Edit comment').isVisible());
  await dock.getByText('Skip').tap();
  await nextCard(p, 'Cake 2');
  await swipe(p, [300, 200], [100, 200]);
  await nextCard(p, 'Cake 3');
  await p.reload();
  // The skipped card comes first again.
  await nextCard(p, 'Cake 1');
  await dock.getByText('Skip').tap();
  await nextCard(p, 'Cake 3');
  await p.locator('#fixwords-hide').tap();
  await swipe(p, [100, 200], [300, 200]);
  await nextCard(p, 'Cake 4');
  assert.equal(await p.locator('#fixwords-bar').isVisible(), false);
  await p.locator('#fixwords-handle').tap();
  await dock.getByText('List & send').tap();
  await inList(p);
  assert.ok(await oneByOne(p).isVisible());
  await p.locator('#fixwords-send').tap();
  await p.waitForSelector('#fixwords-panel textarea');
  const list = await p.inputValue('#fixwords-panel textarea');
  for (const s of ['Verdicts (2 of 4)', 'Looks older', 'Unmarked: Cake 1, Cake 4']) assert.ok(list.includes(s), list);
  await p.locator('#fixwords-panel').getByRole('button', { name: 'Close' }).tap();
  await oneByOne(p).tap();
  await nextCard(p, 'Cake 1');
  await p.locator('#fixwords-close').tap();
  await inList(p);
  await p.reload();
  await inList(p);
  await done(p);
});
test('markSwipe: keys answer on a computer, once per press, and a mouse drag does not', async () => {
  const p = await open('marks-swipe');
  await oneByOne(p).click();
  await p.mouse.move(400, 60); await p.mouse.down(); await p.mouse.move(700, 60, { steps: 5 }); await p.mouse.up();
  await p.keyboard.press('Control+ArrowRight');
  assert.equal(await storedMarks(p), undefined);
  await p.mouse.click(600, 60);
  await p.keyboard.down('ArrowRight');
  for (let i = 0; i < 20; i++) { await p.keyboard.down('ArrowRight'); await p.waitForTimeout(30); }
  await p.keyboard.up('ArrowRight');
  await nextCard(p, 'Cake 2');
  // This card scrolls, so the up arrow does too; the number still answers.
  await p.keyboard.press('ArrowUp');
  await p.keyboard.press('3');
  await nextCard(p, 'Cake 3');
  await p.keyboard.press('ArrowUp');
  await nextCard(p, 'Cake 4');
  await p.keyboard.press('Backspace');
  await nextCard(p, 'Cake 3');
  await p.keyboard.press('ArrowLeft');
  await nextCard(p, 'Cake 4');
  assert.deepEqual(await storedMarks(p), { 'Cake 1': 'Same', 'Cake 2': 'Unsure', 'Cake 3': 'Different' });
  await p.keyboard.press('Escape');
  await inList(p);
  assert.equal(await p.locator(':focus').innerText(), 'Answer one by one');
  // In the list a card is judged as with markTap.
  await p.locator('article').first().click();
  assert.deepEqual(await p.getByRole('radio').allInnerTexts(), ['Same', 'Different', 'Unsure']);
  await p.getByRole('radio', { name: 'Different' }).click();
  await p.getByRole('radio', { name: 'Different' }).click();
  assert.deepEqual(await storedMarks(p), { 'Cake 2': 'Unsure', 'Cake 3': 'Different' });
  await done(p);
});
test('markSwipe: with reduced motion the card stays still, and a double tap answers one card', async () => {
  const p = await open('marks-swipe', { ...phone, reducedMotion: 'reduce' });
  await oneByOne(p).tap();
  const cdp = await swipe(p, [100, 200], [300, 200], { end: false });
  assert.equal(await p.locator('article').first().evaluate(a => a.style.translate + a.style.rotate), '');
  assert.equal(await p.locator('#fixwords-toward').innerText(), 'Same →');
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await nextCard(p, 'Cake 2');
  await p.getByRole('radio', { name: 'Same' }).evaluate(b => { b.click(); b.click(); });
  await nextCard(p, 'Cake 3');
  assert.deepEqual(await storedMarks(p), { 'Cake 1': 'Same', 'Cake 2': 'Same' });
  await done(p);
});
async function openSwipe(body, style = '') {
  const p = await open('marks-swipe', phone);
  await p.route('**/cards.html', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body:
    '<!doctype html><html lang="en"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="fixwords" content=\'{"marks":["Same","Different","Unsure"],"markSwipe":true}\'>' +
    '<style>' + style + '</style><body>' + body + '<script src="/fixwords.js"></script></body></html>' }));
  await p.goto(env.base + '/cards.html');
  // On a page wider than the phone, Playwright cannot tap the bar.
  await oneByOne(p).evaluate(b => b.click());
  return p;
}
test('markSwipe: a card that scrolls inside the body or is wider than the screen is read on, not answered', async () => {
  const two = text => '<article data-fixwords-mark="1">' + text + '</article><article data-fixwords-mark="2"><p>Bun</p></article>';
  let p = await openSwipe(two('<p>Loaf</p>'.repeat(60)), 'html{height:100%;overflow:hidden}body{height:100%;margin:0;overflow:auto}');
  await swipe(p, [200, 500], [200, 150]);
  assert.ok(await p.evaluate(() => document.body.scrollTop) > 100);
  assert.equal(await storedMarks(p), undefined);
  await swipe(p, [100, 300], [300, 300]);
  await nextCard(p, '2');
  await done(p);
  p = await openSwipe(two('<pre>' + 'loaf '.repeat(30) + '</pre>'));
  await swipe(p, [300, 100], [100, 100]);
  assert.ok(await p.locator('article').first().evaluate(a => a.scrollLeft) > 50);
  // The buttons stay on the screen.
  assert.equal(await p.evaluate(() => innerWidth), 390);
  assert.equal(await storedMarks(p), undefined);
  assert.equal(await p.locator('[data-arrow]').count(), 0);
  await p.getByRole('radio', { name: 'Same' }).tap();
  await nextCard(p, '2');
  assert.equal(await p.locator('[data-arrow]').count(), 3);
  await done(p);
});
test('markSwipe: windows that a card opens stay usable', async () => {
  const p = await openSwipe('<article data-fixwords-mark="1"><p>Bun</p><button onclick="document.querySelector(\'dialog\').showModal()">Enlarge</button>' +
    '<button onclick="document.querySelector(\'#box\').style.display=\'block\'">Box</button></article><p id="other">Other</p>' +
    '<div><p id="beside">Beside</p><dialog><form method="dialog"><button>Shut</button></form></dialog></div><div id="box" style="display:none">Big bun</div>');
  assert.equal(await p.locator('#other').isVisible(), false);
  assert.equal(await p.locator('#beside').isVisible(), false);
  await p.getByText('Enlarge').tap();
  await p.getByText('Shut').tap();
  await p.getByText('Box').tap();
  assert.ok(await p.locator('#box').isVisible());
  await done(p);
});
test('markSwipe: the last answer can be taken back, a hidden card offers no start, and comment buttons keep their keys', async () => {
  const p = await openSwipe('<article data-fixwords-mark="1"><p>Bun</p></article><details><summary>More</summary><article data-fixwords-mark="2"><p>Loaf</p></article></details>');
  await p.locator('#fixwords-dock').getByText('💬 Comment').tap();
  await p.fill('#fixwords-note-input', 'Old');
  await p.locator('#fixwords-note-close').focus();
  await p.keyboard.press('ArrowRight');
  assert.equal(await storedMarks(p), undefined);
  await p.locator('#fixwords-note-close').tap();
  await swipe(p, [100, 100], [300, 100]);
  assert.equal(await oneByOne(p).isVisible(), false);
  await p.locator('#fixwords-content').getByText('Go back').tap();
  await nextCard(p, '1');
  assert.equal(await storedMarks(p), undefined);
  await swipe(p, [300, 100], [100, 100]);
  assert.deepEqual(await storedMarks(p), { 1: 'Different' });
  await p.locator('summary').tap();
  await oneByOne(p).tap();
  await nextCard(p, '2');
  await p.locator('#fixwords-dock').getByText('List & send').tap();
  assert.equal(await p.evaluate(() => document.querySelectorAll('[data-fixwords-away]').length + document.documentElement.getAttributeNames().join()), '0lang');
  await done(p);
});
test('markSwipe: sending is offered in the list, never next to the card being answered', async () => {
  const p = await openSwipe('<article data-fixwords-mark="1"><p>Bun</p></article><article data-fixwords-mark="2"><p>Loaf</p></article>');
  await p.evaluate(() => {
    const send = document.getElementById('fixwords-send'); window.early = 0;
    const look = () => { if (document.querySelector('.fixwords-selected') && send.getClientRects().length) window.early++; };
    new MutationObserver(look).observe(document.getElementById('fixwords-bar'), { subtree: true, attributes: true, childList: true, characterData: true });
  });
  await swipe(p, [100, 100], [300, 100]);
  await nextCard(p, '2');
  await swipe(p, [100, 100], [300, 100]);
  await p.locator('#fixwords-send').waitFor();
  assert.equal(await p.evaluate(() => window.early), 0);
  // In the list a tapped card gets its choices and the way to send, without the way back into the cards.
  // A click: Chromium drops a tap that comes too soon after a swipe.
  await p.locator('article').first().locator('.fixwords-stamp').click();
  await p.locator('.fixwords-selected').waitFor();
  assert.equal(await p.locator('#fixwords-send').isVisible(), true);
  assert.equal(await p.locator('#fixwords-content').getByText('Go back').isVisible(), false);
  await done(p);
});
test('markSwipe: what appears, grows or opens after a card is shown is not answered by reading it', async () => {
  const grow = p => p.locator('article').first().evaluate(a => { a.insertAdjacentHTML('beforeend', '<div style="height:1600px">Late</div>'); });
  const two = '<article data-fixwords-mark="1"><p>Loaf</p></article><article data-fixwords-mark="2"><p>Bun</p></article>';
  const inner = 'html{height:100%;overflow:hidden}body{height:100%;margin:0;overflow:auto}';
  let p = await openSwipe(two, inner);
  await grow(p);
  for (let i = 0; i < 2; i++) await swipe(p, [200, 400], [200, 150]);
  assert.ok(await p.evaluate(() => document.body.scrollTop) > 50);
  assert.equal(await storedMarks(p), undefined);
  await done(p);
  p = await openSwipe(two);
  const cdp = await swipe(p, [100, 100], [160, 100], { end: false, wait: 60 });
  await grow(p);
  await cdp.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await p.waitForTimeout(350);
  await swipe(p, [200, 400], [200, 150]);
  assert.ok(await p.evaluate(() => scrollY) > 50);
  assert.equal(await storedMarks(p), undefined);
  await done(p);
  p = await openSwipe('<article data-fixwords-mark="1"><pre>' + 'loaf '.repeat(30) + '</pre></article>', inner);
  await swipe(p, [300, 100], [100, 100]);
  assert.ok(await p.locator('article').evaluate(a => a.scrollLeft) > 50);
  assert.equal(await storedMarks(p), undefined);
  await done(p);
});
test('markSwipe: input in a window that a card opened does not answer, and other cards take theirs along', async () => {
  const card = i => '<article data-fixwords-mark="' + i + '"><p>Bun ' + i + '</p><button onclick="this.nextSibling.showModal()">Zoom</button><dialog>Big bun <button>Fine</button></dialog>' +
    '<button onclick="document.querySelector(\'#over\').style.display=\'block\'">Cover</button></article>';
  const p = await openSwipe([1, 2, 3].map(card).join('') + '<div id="over" style="display:none;position:fixed;inset:0 0 300px;background:white">Cover text</div>');
  assert.equal(await cardNow(p), '1');
  await p.getByText('Zoom').first().tap();
  await p.keyboard.press('ArrowRight');
  await p.locator('dialog[open]').getByText('Big bun').tap();
  await p.keyboard.press('1');
  await swipe(p, [100, 400], [300, 400]);
  await p.keyboard.press('Escape');
  await p.waitForFunction(() => !document.querySelector('dialog[open]'));
  assert.equal(await cardNow(p), '1');
  await p.getByText('Cover', { exact: true }).first().tap();
  await swipe(p, [100, 300], [300, 300]);
  assert.equal(await storedMarks(p), undefined);
  await done(p);
});
test('markSwipe: going back never takes the answer of a card out of sight, and turning the phone keeps one card', async () => {
  const p = await openSwipe('<nav>Menu</nav><details open><summary>More</summary><article data-fixwords-mark="1"><p>Bun</p></article></details>', '@media (max-width:600px){nav{display:none}}');
  await p.setViewportSize({ width: 844, height: 390 });
  await p.waitForFunction(() => innerWidth === 844 && !document.querySelector('nav').getClientRects().length, null, { timeout: 8000 });
  await p.keyboard.press('ArrowRight');
  await p.locator('summary').click();
  await p.locator('#fixwords-content').getByText('Go back').click();
  assert.deepEqual(await storedMarks(p), { 1: 'Same' });
  assert.equal(await p.locator('#fixwords-dock').isVisible(), false);
  await done(p);
});
test('markSwipe: on a phone a short card fills the space above the bar and leaves no trace', async () => {
  const box = (p, sel) => p.locator(sel).evaluate(e => { const r = e.getBoundingClientRect(); return [r.left, r.top, innerWidth - r.right, r.bottom].map(Math.round); });
  for (const [width, height] of [[390, 844], [390, 664], [320, 568]]) {
    const p = await openSwipe('<main><section><article data-fixwords-mark="1" style="min-height:20px"><p>Bun</p></article><article data-fixwords-mark="2"><p>Loaf</p></article></section></main>',
      'body{margin:0 auto;padding:20px 16px}main{max-width:300px;padding:10px}section{display:grid;grid-template-columns:1fr 1fr;gap:20px}article{padding:16px;border:1px solid}');
    await p.setViewportSize({ width, height });
    const bar = p.locator('#fixwords-bar');
    await p.waitForFunction(() => Math.abs(document.querySelector('article').getBoundingClientRect().bottom + 8 - document.querySelector('#fixwords-bar').getBoundingClientRect().top) < 2, null, { timeout: 8000 });
    assert.deepEqual((await box(p, 'article >> nth=0')).slice(0, 3), [8, 8, 8]);
    assert.equal(await p.locator('html').getAttribute('data-fixwords-swipe'), 'up');
    // Low in the card, far below its text.
    const low = (await bar.boundingBox()).y - 40;
    await swipe(p, [60, low], [280, low]);
    await nextCard(p, '2');
    await swipe(p, [160, low], [160, low - 200]);
    await inList(p);
    assert.deepEqual(await storedMarks(p), { 1: 'Same', 2: 'Unsure' });
    assert.equal(await p.locator('[data-fixwords-frame]').count(), 0);
    assert.deepEqual(await p.locator('article').evaluateAll(all => all.map(a => a.style.minHeight)), ['20px', '']);
    await done(p);
  }
});
test('markSwipe: a page as high as the screen and a long address keep every swipe', async () => {
  for (const style of ['body{margin:0;min-height:100vh}', 'html{height:100%}body{margin:0;min-height:100%}', 'body{margin:8px;min-height:100dvh}main{min-height:100px;margin:20px}']) {
    const p = await openSwipe('<main><article data-fixwords-mark="1"><p>https://example.com/' + 'bun'.repeat(40) + '</p></article><article data-fixwords-mark="2"><p>Loaf</p></article></main>', style);
    await p.evaluate(() => { window.failed = []; addEventListener('error', e => failed.push(e.message)); });
    const size = await p.evaluate(() => [innerWidth, document.querySelector('html').getAttribute('data-fixwords-swipe')].join());
    if (/margin:0;min/.test(style)) {
      assert.equal(size, '390,up');
      await swipe(p, [200, 400], [200, 200]);
    } else await swipe(p, [100, 400], [300, 400]);
    await nextCard(p, '2');
    assert.deepEqual(await p.evaluate(() => failed), []);
    await done(p);
  }
});
test('markSwipe: two tabs of one page keep each other\'s answers', async () => {
  const p = await openSwipe([1, 2, 3, 4, 5].map(i => '<article data-fixwords-mark="' + i + '"><p>Bun ' + i + '</p></article>').join(''));
  await swipe(p, [100, 200], [300, 200]);
  await nextCard(p, '2');
  // What another tab leaves in the storage. The tab that writes gets no event, like one the phone has put to sleep.
  await p.evaluate(() => { const map = JSON.parse(localStorage.getItem('fixwords:' + location.pathname)); map.marks = { 1: 'Same', 3: 'Unsure', 4: 'Different' }; localStorage.setItem('fixwords:' + location.pathname, JSON.stringify(map)); });
  await swipe(p, [300, 200], [100, 200]);
  await nextCard(p, '5');
  assert.deepEqual(await storedMarks(p), { 1: 'Same', 2: 'Different', 3: 'Unsure', 4: 'Different' });
  await done(p);
});
test('markSwipe: a swipe that starts on a link does not follow it, and a tap does', async () => {
  const p = await open('marks-swipe', phone);
  await oneByOne(p).tap();
  const link = await p.locator('article a').boundingBox();
  await swipe(p, [link.x + 10, link.y + 8], [link.x + 200, link.y + 8]);
  await nextCard(p, 'Cake 2');
  assert.equal(new URL(p.url()).hash, '');
  await p.locator('#fixwords-dock').getByText('Go back').tap();
  await nextCard(p, 'Cake 1');
  await p.locator('article a').tap();
  assert.equal(new URL(p.url()).hash, '#prices');
  await done(p);
});
test('markTap: the page words the bar and the report keeps its own words', async () => {
  const labels = { card: 'Tag “{id}”', edit: 'Fix the tag', editDone: 'Tag is right now', comment: 'Tell us', commentEdit: 'Change what you told us',
    reason: 'Tell us why', next: 'Next tag', done: 'That was all', status: '{k} of {all} tags', send: 'Hand it to the baker', continue: 'Fix more',
    pageComment: 'About the whole shelf', undo: 'Take back', hide: 'Fold' };
  const p = await openStyled({ labels }, '');
  const dock = p.locator('#fixwords-dock'), shown = name => p.locator('#fixwords-bar').getByText(name, { exact: true }).locator('visible=true').isVisible();
  await start(p);
  assert.ok((await p.locator('#fixwords-guide').innerText()).includes('“Hand it to the baker”'));
  await p.locator('.fixwords-stamp').first().click();
  for (const name of ['Tag “Roll”', 'Fix the tag', 'Tell us', 'Next tag', '0 of 4 tags', 'Fold']) assert.ok(await shown(name), name);
  assert.equal(await p.getByRole('radiogroup', { name: 'Tag “Roll”' }).count(), 1);
  await p.getByRole('radio').nth(2).click();
  await dock.getByText('Tell us why').click();
  await p.fill('#fixwords-note-input', 'Check price');
  await p.click('#fixwords-note-close');
  assert.ok(await shown('Change what you told us'));
  await dock.getByText('Fix the tag').click();
  await edit(p, 'article:first-of-type span', 'Roll $4');
  await dock.getByText('Tag is right now').click();
  await p.locator('article').last().click();
  await dock.getByText('That was all').click();
  for (const name of ['Hand it to the baker', 'Fix more', 'About the whole shelf', 'Take back']) assert.ok(await shown(name), name);
  await p.click('#fixwords-send');
  await p.waitForSelector('#fixwords-panel textarea');
  assert.equal(await p.locator('#fixwords-panel').getAttribute('aria-label'), 'Hand it to the baker');
  assert.equal(await p.inputValue('#fixwords-panel textarea'), ['Bakery price tags — Wording changes', '', 'Verdicts (1 of 4)', 'Check?: Roll',
    'Unmarked: Loaf, Bun, Pie', '', '1. Before: Roll $2', '   After: Roll $4', '', '2. Comment on: Roll $2 (item “Roll”)', '   Note: Check price'].join('\n'));
  await done(p);
});
test('markTap: once every item is judged the bar offers sending, until the list is sent', async () => {
  const p = await open('marks-tap', { viewport: { width: 390, height: 844 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const send = p.locator('#fixwords-send'), cards = p.locator('article');
  // Judged out of order, so the last verdict is not on the last card. The two Roll cards share one.
  for (const i of [0, 1, 3]) {
    await cards.nth(i).locator('.fixwords-stamp').click();
    await p.getByRole('radio').first().click();
    assert.equal(await send.isVisible(), false);
  }
  await cards.last().locator('.fixwords-stamp').click();
  await p.getByRole('radio').first().click();
  assert.equal(await send.isVisible(), true);
  assert.equal(await p.locator('#fixwords-reset').isVisible(), false);
  const box = async l => l.evaluate(n => { const r = n.getBoundingClientRect(); return { top: r.top, bottom: r.bottom }; });
  assert.ok((await box(send)).top >= (await box(p.locator('#fixwords-dock'))).bottom, 'send comes after the choices');
  assert.ok((await box(cards.last())).bottom <= (await box(p.locator('#fixwords-bar'))).top, 'the card stays clear of the taller bar');
  // Taking a verdict back takes the button away again.
  await p.getByRole('radio').first().click();
  assert.equal(await send.isVisible(), false);
  await p.getByRole('radio').first().click();
  // Sending from an open edit ends the edit and opens the usual panel.
  await p.locator('#fixwords-dock').getByText('Fix wording').click();
  await send.click();
  await p.locator('#fixwords-panel').waitFor();
  assert.match(await p.evaluate(() => navigator.clipboard.readText()), /Verdicts \(4 of 4\)/);
  assert.equal(await p.locator('.fixwords-selected').count(), 0);
  assert.equal(await p.locator('body.fixwords-editing').count(), 0);
  // Already sent: looking at a card does not ask for it again; a new verdict does.
  await cards.nth(1).locator('.fixwords-stamp').click();
  assert.equal(await send.isVisible(), false);
  await p.getByRole('radio').nth(1).click();
  assert.equal(await send.isVisible(), true);
  await done(p);
});
test('markTap: the send button keeps the page and the keyboard in place when it appears', async () => {
  const p = await openStyled({}, 'article{min-height:400px!important}', { viewport: { width: 390, height: 844 } });
  const cards = p.locator('article'), radio = p.getByRole('radio').first(), send = p.locator('#fixwords-send');
  const top = () => p.evaluate(() => scrollY), clear = () => p.evaluate(() => document.querySelector('.fixwords-selected').getBoundingClientRect().bottom <= document.getElementById('fixwords-bar').getBoundingClientRect().top);
  for (const i of [0, 1, 3]) { await cards.nth(i).locator('.fixwords-stamp').click(); await radio.click(); }
  await cards.last().locator('.fixwords-stamp').click();
  // Folded bar: the last verdict by key does not scroll.
  await p.locator('#fixwords-hide').click();
  await cards.last().locator('.fixwords-stamp').focus();
  let before = await top();
  await p.keyboard.press('1');
  assert.equal(await top(), before);
  // Unfolded, the bar is taller than when it was folded: the card is brought clear of it.
  await p.locator('#fixwords-handle').click();
  assert.equal(await clear(), true);
  await radio.click();
  // Scrolled away from the item: the last verdict leaves the page where it is.
  await p.evaluate(() => scrollTo(0, 0));
  await radio.click();
  assert.equal(await top(), 0);
  // A key that takes the button away hands its focus to the choice.
  await send.focus();
  await p.keyboard.press('1');
  assert.equal(await send.isVisible(), false);
  await p.waitForTimeout(400); // The browser takes the focus off a hidden button a moment later.
  assert.equal(await radio.evaluate(n => n === document.activeElement), true);
  await p.keyboard.press('1');
  assert.equal(await send.isVisible(), true);
  // The button can also come back through a comment written after sending.
  await send.click();
  await p.locator('#fixwords-panel').waitFor();
  await cards.nth(1).locator('.fixwords-stamp').click();
  assert.equal(await send.isVisible(), false);
  await p.locator('#fixwords-dock').getByText('Comment').click();
  await p.keyboard.type('Too dear'); await p.keyboard.press('Control+Enter');
  assert.equal(await send.isVisible(), true);
  assert.equal(await clear(), true);
  await done(p);
});
test('markTap: the line being typed on a tall card is not covered when the send button appears', async () => {
  const p = await openStyled({}, 'article p{padding-top:1200px}', { viewport: { width: 390, height: 844 }, permissions: ['clipboard-read', 'clipboard-write'] });
  const cards = p.locator('article'), send = p.locator('#fixwords-send');
  for (const i of [0, 1, 3, 4]) { await cards.nth(i).locator('.fixwords-stamp').click(); await p.getByRole('radio').first().click(); }
  await send.click();
  await p.locator('#fixwords-panel').waitFor();
  await cards.nth(1).locator('.fixwords-stamp').click();
  await p.locator('#fixwords-dock').getByText('Fix wording').click();
  const gap = () => p.evaluate(() => document.getElementById('fixwords-bar').getBoundingClientRect().top - document.querySelector('article p').getBoundingClientRect().bottom);
  await p.locator('article p').evaluate(n => n.focus({ preventScroll: true }));
  await p.keyboard.press('End');
  await p.evaluate(() => scrollBy(0, document.querySelector('article p').getBoundingClientRect().bottom - document.getElementById('fixwords-bar').getBoundingClientRect().top + 4));
  assert.equal(await send.isVisible(), false);
  assert.ok(await gap() >= 0);
  await p.keyboard.type('x');
  assert.equal(await send.isVisible(), true);
  assert.ok(await gap() >= 0, 'the typed line stays above the bar');
  await done(p);
});
test('a comment pin enlarged by the page stays inside the page', async () => {
  const p = await openStyled({}, 'button.fixwords-note-pin{width:44px;height:44px;line-height:44px}article{margin:32px 0!important;padding:24px 0!important}article p{text-align:right}', { viewport: { width: 390, height: 844 } });
  await p.locator('article').nth(1).locator('.fixwords-stamp').click();
  await p.locator('#fixwords-dock').getByText('Comment').click();
  await p.keyboard.type('Too dear'); await p.keyboard.press('Control+Enter');
  assert.ok(await p.locator('.fixwords-note-pin').first().evaluate(n => n.getBoundingClientRect().right) <= 390);
  assert.equal(await p.evaluate(() => document.documentElement.scrollWidth), 390);
  await done(p);
});
test('markTap: labels that are unusable or not for the bar are ignored', async () => {
  const p = await openStyled({ labels: { card: 'No id', status: '{k} done', next: '  ', done: 7, edit: 'x'.repeat(31), comment: ' Say \n it ', before: 'Was', marksHead: 'X', toString: 'Y' } }, '');
  await p.locator('article').first().click();
  for (const name of ['Verdict for Roll', 'Verdicts 0/4', 'Next', '✎ Fix wording', 'Say it']) assert.ok(await p.locator('#fixwords-bar').getByText(name, { exact: true }).locator('visible=true').isVisible(), name);
  await done(p);
  for (const config of [{ labels: 'Next' }, { labels: null }, { labels: { edit: 'Other' }, markTap: false }]) {
    const q = await openStyled(config, '');
    assert.equal(await q.locator('#fixwords-title').innerText(), '✎ Fix wording');
    await done(q);
  }
});
test('markTap: page CSS sets the colours and the shape of the bar, in dark mode too', async () => {
  const css = ':root{--fixwords-surface:rgb(1,2,3);--fixwords-ink:rgb(250,240,230);--fixwords-accent:rgb(200,190,10);--fixwords-mark-2:rgb(90,20,120);--fixwords-mark-ink:rgb(255,255,200)}' +
    '#fixwords-bar#fixwords-bar{border-radius:0;font-family:monospace}#fixwords-bar#fixwords-bar button{border-radius:3px}#fixwords-bar#fixwords-bar #fixwords-send{min-height:60px}';
  for (const colorScheme of ['light', 'dark']) {
    const p = await openStyled({}, css, { colorScheme, viewport: { width: 390, height: 844 } });
    const style = (selector, name) => p.locator(selector).first().evaluate((n, k) => getComputedStyle(n)[k], name);
    await p.locator('article').first().click();
    await p.getByRole('radio').nth(1).click();
    assert.equal(await style('#fixwords-bar', 'backgroundColor'), 'rgb(1, 2, 3)');
    assert.equal(await style('#fixwords-bar', 'color'), 'rgb(250, 240, 230)');
    assert.equal(await style('#fixwords-bar', 'borderRadius'), '0px');
    assert.equal(await style('#fixwords-bar', 'fontFamily'), 'monospace');
    assert.equal(await style('#fixwords-dock button', 'borderRadius'), '3px');
    for (const chosen of ['#fixwords-dock [aria-checked=true]', '.fixwords-stamp']) {
      assert.equal(await style(chosen, 'backgroundColor'), 'rgb(90, 20, 120)');
      assert.equal(await style(chosen, 'color'), 'rgb(255, 255, 200)');
    }
    await p.locator('article').first().click();
    assert.equal(await style('#fixwords-send', 'backgroundColor'), 'rgb(200, 190, 10)');
    assert.equal(await style('#fixwords-send', 'minHeight'), '60px');
    await done(p);
  }
});
test('markTap: the README examples show every choice and stay readable in dark mode', async () => {
  for (const file of ['README.md', 'README.ja.md']) {
    const example = require('node:fs').readFileSync(file, 'utf8').match(/### .*markTap[\s\S]*?```html\n([\s\S]*?)```/)[1];
    const config = JSON.parse(example.match(/content='([^']*)'/)[1]);
    const p = await openStyled(config, example.match(/<style>([\s\S]*?)<\/style>/)[1], { colorScheme: 'dark' });
    await p.locator('article').first().click();
    assert.deepEqual(await p.getByRole('radio').allInnerTexts(), config.marks);
    await p.getByRole('radio').nth(1).click();
    const contrast = selector => p.locator(selector).first().evaluate(node => {
      const light = color => { const c = color.match(/[\d.]+/g).slice(0, 3).map(v => (v /= 255) <= .04045 ? v / 12.92 : ((v + .055) / 1.055) ** 2.4); return .2126 * c[0] + .7152 * c[1] + .0722 * c[2]; };
      let back = node; while (/^rgba.*, 0\)$/.test(getComputedStyle(back).backgroundColor)) back = back.parentNode;
      const [a, b] = [light(getComputedStyle(node).color), light(getComputedStyle(back).backgroundColor)].sort((x, y) => y - x);
      return (a + .05) / (b + .05);
    });
    for (const s of ['#fixwords-dock-label', '#fixwords-status', '#fixwords-hide', '#fixwords-dock [aria-checked=true]', '#fixwords-dock [aria-checked=false]']) assert.ok(await contrast(s) >= 4.5, file + s);
    await p.locator('article').first().click();
    for (const s of ['#fixwords-send', '#fixwords-reset']) assert.ok(await contrast(s) >= 4.5, file + s);
    await done(p);
  }
});
test('markTap: labels of the longest accepted length leave the page visible on a phone', async () => {
  const long = n => '長'.repeat(n), labels = { card: '{id}' + long(26), status: '{k}/{all}' + long(21), hide: long(10), send: long(30) };
  for (const name of ['edit', 'editDone', 'comment', 'commentEdit', 'reason', 'next', 'done', 'continue', 'pageComment', 'undo']) labels[name] = long(30);
  const p = await openStyled({ labels }, '', { viewport: { width: 390, height: 844 } });
  await p.locator('article').first().click();
  await p.getByRole('radio').first().click();
  assert.equal(await p.locator('#fixwords-hide').innerText(), long(10));
  assert.equal(await p.locator('#fixwords-dock > button').first().innerText(), long(30));
  const fits = async () => assert.ok((await p.locator('#fixwords-bar').boundingBox()).height < 844 * .55, String((await p.locator('#fixwords-bar').boundingBox()).height));
  await fits();
  await p.locator('article').first().click();
  await fits();
  assert.ok(await p.evaluate(() => document.documentElement.scrollWidth <= 390));
  await done(p);
  const q = await openStyled({ labels: { hide: long(11), edit: long(31), send: '（{parts}）' } }, '');
  assert.equal(await q.locator('#fixwords-title').innerText(), '✎ Fix wording');
  await q.locator('article').first().click();
  assert.equal(await q.locator('#fixwords-hide').innerText(), 'Hide');
  await q.getByRole('radio').first().click();
  await q.locator('article').first().click();
  assert.equal(await q.locator('#fixwords-send').innerText(), 'Send results (Verdicts 1/4)');
  await done(q);
});
// The made-up pages of the list-format tests.
async function openBody(body, lang = 'en', { meta = {}, head = '', title = 'Garden', init } = {}) {
  const p = await open(lang, { permissions: ['clipboard-read', 'clipboard-write'] }, init);
  await p.route('**/list.html', route => route.fulfill({ contentType: 'text/html; charset=utf-8', body:
    '<html lang="' + lang + '"><head><title>' + title + '</title><meta name="fixwords" content=\'' + JSON.stringify(meta) + '\'>' + head +
    '</head><body>' + body + '<script src="/fixwords.js"></script></body></html>' }));
  await p.goto(env.base + '/list.html');
  return p;
}
const rewrite = (p, selector, value) => p.evaluate(([selector, value]) => {
  const node = document.querySelector(selector);
  node.textContent = '';
  value.split('\n').forEach((line, i) => { if (i) node.appendChild(document.createElement('br')); node.appendChild(document.createTextNode(line)); });
  node.dispatchEvent(new Event('input', { bubbles: true }));
}, [selector, value]);
async function pageNote(p, value) {
  await p.locator('#fixwords-pagenote').click();
  await p.locator('#fixwords-note-input').fill(value);
  await p.keyboard.press('Control+Enter');
}
test('list: a line break is ⏎ and the last line names the sign, only when one was put in', async () => {
  for (const lang of ['en', 'ja']) {
    const p = await openBody('<p id="a">one<br>red / blue ／ green</p><p id="b">plain</p>', lang);
    await start(p);
    await edit(p, '#b', 'other');
    assert.doesNotMatch(await sendReport(p), /⏎|※|Note:/);
    await p.locator('#fixwords-panel').getByRole('button', { name: lang === 'ja' ? '閉じる' : 'Close' }).click();
    await rewrite(p, '#a', 'two\nred / blue ／ green');
    await note(p, '#a', 'first\nsecond');
    await pageNote(p, 'x\ny');
    const report = await sendReport(p);
    const lines = report.split('\n');
    assert.ok(report.includes('one⏎red / blue ／ green'), report);
    assert.ok(report.includes('two⏎red / blue ／ green'), report);
    assert.ok(report.includes('first⏎second') && report.includes('x⏎y'), report);
    assert.deepEqual(lines.slice(-2), ['', lang === 'ja' ? '※ ⏎ は改行です。' : 'Note: ⏎ marks a line break.']);
    assert.match(await p.locator('.fixwords-note-pin').getAttribute('aria-label'), /two⏎red/);
    await p.locator('#fixwords-panel').getByRole('button', { name: lang === 'ja' ? '閉じる' : 'Close' }).click();
    await p.locator('#fixwords-reset').click();
    assert.match(await p.locator('#fixwords-panel del').first().textContent(), /one⏎red/);
    await done(p);
  }
});
test('list: a deleted block reads like the page, with signs for line breaks and table cells', async () => {
  const body = '<p id="p">See <a href="#x">this page</a> and <b>that</b> one.<br>\n  Next   line</p>' +
    '<table><tbody><tr id="r"><td id="c1">Bun</td><td data-no-edit><button>Hide me</button></td><td><b>2</b> pieces</td><td></td></tr></tbody></table>' +
    '<ul><li id="l">Outer<div>Inner <em>word</em></div>Tail</li></ul>';
  for (const lang of ['en', 'ja']) {
    const cell = lang === 'ja' ? ' ｜ ' : ' | ';
    const p = await openBody(body, lang);
    await start(p);
    await edit(p, '#c1', 'Roll');
    await deleteBlock(p, '#c1');
    let report = await sendReport(p);
    assert.ok(report.includes((lang === 'ja' ? '削除：' : 'Delete: ') + 'Bun' + cell + '2 pieces\n'), report);
    assert.deepEqual(report.split('\n').slice(-2), ['', lang === 'ja' ? '※ ｜ はセルの区切りです。' : 'Note: | separates table cells.']);
    await p.locator('#fixwords-panel').getByRole('button', { name: lang === 'ja' ? '閉じる' : 'Close' }).click();
    await deleteBlock(p, '#p > fixwords-text >> nth=0');
    await deleteBlock(p, '#l > fixwords-text >> nth=0');
    report = await sendReport(p);
    assert.ok(report.includes('See this page and that one.⏎Next line\n'), report);
    assert.ok(report.includes('Outer⏎Inner word⏎Tail\n'), report);
    assert.equal(report.split('\n').pop(), lang === 'ja' ? '※ ⏎ は改行、｜ はセルの区切りです。' : 'Note: ⏎ marks a line break, | separates table cells.');
    await p.locator('#fixwords-panel').getByRole('button', { name: lang === 'ja' ? '閉じる' : 'Close' }).click();
    await p.locator('#fixwords-reset').click();
    assert.deepEqual(await p.locator('#fixwords-panel del').allTextContents(), ['See this page and that one.⏎Next line', 'Bun' + cell + '2 pieces', 'Outer⏎Inner word⏎Tail']);
    await done(p);
  }
});
test('list: words shown side by side stay apart in a deleted block, without white space in the source', async () => {
  const two = '<span>Coffee</span><span>$3</span>';
  for (const [body, expected] of [
    ['<li id="l"><div style="display:flex;gap:8px">' + two + '</div></li>', 'Coffee $3'],
    ['<li id="l"><div style="display:grid;grid-template-columns:1fr auto">' + two + '</div></li>', 'Coffee $3'],
    ['<li id="l"><div style="display:grid">' + two + '</div></li>', 'Coffee⏎$3'],
    ['<li id="l">' + two.replace(/<span>/g, '<span style="display:inline-block">') + '</li>', 'Coffee $3'],
    ['<li id="l"><span>Buy now</span><span style="display:none">Sold out</span></li>', 'Buy now Sold out'],
    ['<li id="l">Cof<b>fee</b></li>', 'Coffee']
  ]) {
    const p = await openBody('<ul>' + body + '</ul>');
    await start(p);
    await deleteBlock(p, '#l :is(span, b) >> nth=0');
    assert.equal((await sendReport(p)).split('\n')[2], '1. Delete: ' + expected, body);
    await done(p);
  }
});
test('list: a deletion saved by the old script is restored under its old key', async () => {
  for (const lang of ['en', 'ja']) {
    const key = lang === 'ja' ? 'Bun ／ 2' : 'Bun / 2';
    const p = await openBody('<table><tbody><tr id="r"><td>Bun</td><td>2</td></tr></tbody></table>', lang,
      { init: seedNotes({ v: 1, closed: false, edits: [], deletes: [{ t: 'tr', o: key, i: 1, n: 1 }] }) });
    assert.equal(await p.locator('#r').getAttribute('data-fixwords-deleted'), '');
    assert.ok((await sendReport(p)).includes(lang === 'ja' ? 'Bun ｜ 2' : 'Bun | 2'));
    assert.deepEqual(await p.evaluate(() => JSON.parse(localStorage.getItem('fixwords:' + location.pathname)).deletes), [{ t: 'tr', o: key, i: 1, n: 1 }]);
    await done(p);
  }
});
const OPENING = 'We open at seven in the morning and close at six in the evening, every day of the week.';
async function changedLine(before, after, lang = 'en', init) {
  const p = await openBody('<p id="a">' + before.replace(/\n/g, '<br>') + '</p>', lang, { init });
  await start(p);
  await rewrite(p, '#a', after);
  const report = await sendReport(p);
  const lines = report.split('\n');
  const at = lines.findIndex(line => line.startsWith(lang === 'ja' ? '   新：' : '   After: '));
  assert.ok(at > 0, report);
  // Both texts stay whole.
  assert.ok(report.includes(before.replace(/\n/g, '⏎')) && report.includes(after.replace(/\n/g, '⏎')), report);
  await done(p);
  return lines[at + 1] && lines[at + 1].startsWith('   ') ? lines[at + 1] : null;
}
test('list: the changed part of a long text is named', async () => {
  assert.equal(await changedLine(OPENING, OPENING.replace('seven', 'eight').replace('six', 'five')), '   Changed: “seven” → “eight”; “six” → “five”');
  // A pure insertion or removal takes a neighbouring word along, so that both quotes say something.
  assert.equal(await changedLine(OPENING, OPENING.replace('every day', 'every single day')), '   Changed: “every” → “every single”');
  assert.equal(await changedLine(OPENING, OPENING.replace('in the morning ', '')), '   Changed: “seven in the morning” → “seven”');
  // Punctuation alone says too little: the nearest word is taken along with it.
  assert.equal(await changedLine('From seven. ' + OPENING, 'From seven. Come early. ' + OPENING), '   Changed: “seven.” → “seven. Come early.”');
  // Changes two characters apart are one part.
  assert.equal(await changedLine(OPENING, OPENING.replace('six in', 'five on')), '   Changed: “six in” → “five on”');
  assert.equal(await changedLine(OPENING, OPENING.replace('morning and', 'morning\nand')), '   Changed: “morning” → “morning⏎”');
  const ja = 'このお店は駅から歩いて五分の場所にあり、朝七時から夕方六時まで休まず営業しています。毎朝焼きたてのパンを並べています。';
  assert.equal(await changedLine(ja, ja.replace('駅', '港').replace('パン', 'ケーキ'), 'ja'), '   変更箇所：「駅」→「港」、「パン」→「ケーキ」');
});
test('list: typing compares only the text being edited', async () => {
  const p = await openBody('<p id="a">' + OPENING + '</p><p id="b">' + OPENING + ' Welcome.</p>', 'en', { init: () => {
    const segment = Intl.Segmenter.prototype.segment;
    window.segmented = [];
    Intl.Segmenter.prototype.segment = function (s) { window.segmented.push(s); return segment.call(this, s); };
  } });
  await start(p);
  await rewrite(p, '#a', OPENING.replace('seven', 'eight'));
  await p.evaluate(() => { window.segmented = []; });
  await rewrite(p, '#b', OPENING + ' Hello.');
  const seen = await p.evaluate(() => window.segmented);
  assert.ok(seen.length > 0 && seen.length <= 2, String(seen.length));
  assert.ok(seen.every(s => /Welcome|Hello/.test(s)), seen.join('\n'));
  await done(p);
});
test('list: no changed-part line for short, emptied, scattered or mostly rewritten text', async () => {
  assert.equal(await changedLine('We open at seven every day.', 'We open at eight every day.'), null);
  assert.equal(await changedLine(OPENING, ''), null);
  assert.equal(await changedLine(OPENING, OPENING.replace('open', 'start').replace('seven', 'eight').replace('close', 'stop').replace('week', 'year')), null);
  assert.equal(await changedLine(OPENING, 'Come by whenever the lights are on; we will be happy to see you there.'), null);
});
test('list: without Intl.Segmenter the changed part is compared by characters', async () => {
  assert.equal(await changedLine(OPENING, OPENING.replace('seven', 'eleven'), 'en', () => { delete Intl.Segmenter; }), '   Changed: “s” → “el”');
});
test('list: a comment names the source text and where it is', async () => {
  const body = '<p id="top">Top words</p><h2 id="h">Payment</h2><p id="a">Cards accepted</p><p id="d">Twice</p><p id="e">Twice</p>' +
    '<ul><li id="m" data-fixwords-mark="R-1">Login works</li></ul>';
  for (const lang of ['en', 'ja']) {
    const ja = lang === 'ja';
    const p = await openBody(body, lang, { meta: { marks: ['OK'] } });
    await start(p);
    for (const id of ['#top', '#h', '#a', '#e']) await note(p, id, 'why');
    await note(p, '#m > span:first-child', 'why');
    await edit(p, '#a', 'Cash only');
    await edit(p, '#h', '');
    const report = await sendReport(p);
    const heads = report.split('\n').filter(line => /コメント（|Comment on: /.test(line)).map(line => line.replace(/^\d+\. /, ''));
    assert.deepEqual(heads, ja ? [
      'コメント（対象：Top words）',
      'コメント（対象：Payment）（見出しの文字）',
      'コメント（対象：Cards accepted）（見出し「Payment」の下）',
      'コメント（対象：Twice）（2か所目／全2か所・見出し「Payment」の下）',
      'コメント（対象：Login works）（項目「R-1」）'] : [
      'Comment on: Top words',
      'Comment on: Payment (a heading)',
      'Comment on: Cards accepted (under “Payment”)',
      'Comment on: Twice (occurrence 2 of 2; under “Payment”)',
      'Comment on: Login works (item “R-1”)']);
    await done(p);
  }
  const p = await openBody('<h2>Payment</h2><p id="a">Cards accepted</p>');
  await start(p); await note(p, '#a', 'why');
  assert.match(await sendReport(p), /1\. Comment on: Cards accepted \(under “Payment”\)\n/);
  await done(p);
});
test('list: the title does not repeat its own ending', async () => {
  for (const [lang, title, expected] of [
    ['ja', '春の案内の直し', '春の案内 文言の直し'], ['ja', '春の案内 文言の直し', '春の案内 文言の直し'], ['ja', '春の案内の文言の直し', '春の案内 文言の直し'],
    ['ja', '文言の直し', '文言の直し'], ['ja', '春の案内の見直し', '春の案内の見直し 文言の直し'], ['ja', '春の手直し', '春の手直し 文言の直し'],
    ['en', 'Spring notes — Wording changes', 'Spring notes — Wording changes'], ['en', '— Wording changes', '— Wording changes']
  ]) {
    const p = await openBody('<p>Words</p>', lang, { title, init: seedNotes({ v: 1, closed: false, edits: [], notes: [{ c: 'x' }] }) });
    assert.equal((await sendReport(p)).split('\n')[0], expected, title);
    assert.equal(await p.title(), title);
    await done(p);
  }
});
test('list: a real paste keeps the line break', async () => {
  const p = await openBody('<p id="a">Old words</p>');
  await start(p);
  await p.evaluate(() => navigator.clipboard.writeText('a\nb'));
  await p.locator('#a').click(); await p.keyboard.press('Control+A'); await p.keyboard.press('Control+V');
  await p.locator('#a').blur();
  assert.match(await sendReport(p), /After: a⏎b/);
  await done(p);
});
});

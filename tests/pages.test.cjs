const { after, before, describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setup, start, problems } = require('./helper.cjs');

const demos = [
  ['/', '✎ Fix wording'],
  ['/ja/', '✎ 文言を直す'],
];
const landings = demos.map(([route]) => route);
const repo = path.resolve(__dirname, '..');
const allowedHosts = ['github.com', 'hiroshigeaoki.github.io'];

test('the Pages root has both landing pages and an empty .nojekyll', () => {
  for (const route of landings) {
    const file = path.join(repo, route.endsWith('/') ? route + 'index.html' : route);
    assert.ok(fs.existsSync(file), file);
  }
  assert.equal(fs.readFileSync(path.join(repo, '.nojekyll'), 'utf8'), '');
});

test('each landing page carries a valid fixwords setting with a demo send_to', () => {
  for (const route of landings) {
    const html = fs.readFileSync(path.join(repo, route, 'index.html'), 'utf8');
    const meta = html.match(/<meta name="fixwords" content='([^']*)'>/);
    assert.ok(meta, route);
    const config = JSON.parse(meta[1]);
    assert.equal(config.title, 'fixwords', route);
    assert.ok(config.send_to.length > 0 && config.send_to.length <= 60, route);
  }
});

describe('GitHub Pages', () => {
  let env;
  before(async () => { env = await setup(); });
  after(async () => { if (env) await env.close(); });

  for (const [route, title] of demos) {
    test(route + ' shows the localized editing bar over HTTP', async () => {
      const page = await env.browser.newPage();
      const errors = problems(page);
      try {
        const scriptResponse = page.waitForResponse(env.base + '/fixwords.js', { timeout: 3000 });
        const [response, script] = await Promise.all([page.goto(env.base + route), scriptResponse]);
        assert.equal(response.status(), 200);
        assert.equal(script.status(), 200);
        const bar = page.locator('#fixwords-title');
        assert.equal(await bar.isVisible(), true);
        assert.equal(await bar.textContent(), title);
        assert.deepEqual(errors, []);
      } finally {
        await page.close();
      }
    });

    test(route + ' copies the setup prompt for an AI agent', async () => {
      const context = await env.browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
      const page = await context.newPage();
      try {
        await page.goto(env.base + route);
        const prompt = await page.locator('#setup-prompt').textContent();
        assert.match(prompt, /fixwords\.js/);
        assert.match(prompt, /<script src="fixwords\.js"><\/script>/);
        const button = page.locator('button.copy');
        const label = await button.textContent();
        await button.click();
        assert.equal(await page.evaluate(() => navigator.clipboard.readText()), prompt);
        // The result shows beside the button; the button keeps its label.
        assert.equal(await button.textContent(), label);
        assert.match(await page.locator('#copy-status').textContent(), route === '/' ? /^Copied$/ : /^コピーしました$/);
        assert.equal(await page.locator('#copy-status').isVisible(), true);
        // The prompt and the button label are page text like any other: the reader can reword both.
        await start(page);
        assert.equal(await page.locator('#setup-prompt').getAttribute('contenteditable'), 'plaintext-only');
        assert.equal(await button.getAttribute('contenteditable'), 'plaintext-only');
        await page.locator('#setup-prompt').click();
        await page.keyboard.press('Control+End');
        await page.keyboard.type(' Keep my CSS.');
        const edited = await page.locator('#setup-prompt').textContent();
        assert.equal(edited, prompt + ' Keep my CSS.');
        // A click on the label while editing places the caret; it does not copy.
        await page.evaluate(() => navigator.clipboard.writeText('unchanged'));
        await button.click();
        await page.keyboard.press('Control+End');
        await page.keyboard.type(' now');
        assert.equal(await button.textContent(), label + ' now');
        assert.equal(await page.evaluate(() => navigator.clipboard.readText()), 'unchanged');
        // Out of editing, the button copies the prompt as shown, edits included.
        await page.getByRole('button', { name: route === '/' ? 'Finish editing' : '直すのを終える', exact: true }).click();
        await button.click();
        assert.equal(await page.evaluate(() => navigator.clipboard.readText()), edited);
        await page.locator('#fixwords-send').click();
        const list = await page.evaluate(() => navigator.clipboard.readText());
        assert.match(list, /Keep my CSS\./);
        assert.ok(list.includes(label + ' now'), list);
      } finally {
        await context.close();
      }
    });

    test(route + ' lets the reader mark the three checks OK or NG, with an optional reason for NG, without editing', async () => {
      const context = await env.browser.newContext({ permissions: ['clipboard-read', 'clipboard-write'] });
      const page = await context.newPage();
      const errors = problems(page);
      try {
        await page.goto(env.base + route);
        // The section heading names what the reader does there, in the words its first sentence uses.
        const heading = await page.locator('section:has(.checks) h2').textContent();
        const opening = await page.locator('section:has(.checks) p').first().textContent();
        assert.match(heading, /OK or NG|OK か NG/);
        assert.ok(opening.includes(route === '/' ? 'mark each item OK or NG' : '項目ごとに OK か NG を付けて'), opening);
        const groups = page.locator('.checks .fixwords-marks');
        assert.equal(await groups.count(), 3);
        for (let i = 0; i < 3; i++) {
          assert.deepEqual(await groups.nth(i).locator('button[role=radio]').allTextContents(), ['OK', 'NG']);
        }
        await groups.nth(0).getByRole('radio', { name: 'OK', exact: true }).click();
        assert.equal(await groups.nth(0).getByRole('radio', { name: 'OK', exact: true }).getAttribute('aria-checked'), 'true');
        assert.equal(await page.locator('#fixwords-note-input').count(), 0);
        await groups.nth(1).getByRole('radio', { name: 'NG', exact: true }).click();
        const reason = page.locator('#fixwords-note-input');
        assert.equal(await reason.isVisible(), true);
        await reason.fill('Too short');
        await page.keyboard.press('Control+Enter');
        assert.equal(await page.evaluate(() => document.body.classList.contains('fixwords-editing')), false);
        // The demo hint names the send button as it reads on these pages, where verdicts relabel it.
        const sendLabel = (await page.locator('#fixwords-send').textContent()).replace(/[（(].*$/, '').trim();
        const quoted = route === '/' ? '“' + sendLabel + '”' : '「' + sendLabel + '」';
        assert.ok((await page.locator('.demo').textContent()).includes(quoted), quoted);
        // No other text on the page names the label the bar shows only without verdicts.
        assert.doesNotMatch(await page.locator('main').textContent(), /Send your changes|直した内容を送る/);
        await page.locator('#fixwords-send').click();
        const list = await page.evaluate(() => navigator.clipboard.readText());
        const expected = route === '/'
          ? '\nVerdicts (2 of 3)\nOK: first line\nNG: steps\nUnmarked: buttons\n'
          : '\n判定（3件中 2件）\nOK：最初の一文\nNG：手順\n未判定：ボタン\n';
        assert.ok(list.includes(expected), list);
        assert.match(list, /Too short/);
        assert.deepEqual(errors, []);
      } finally {
        await context.close();
      }
    });

    test(route + ' keeps the pitch and the demo hint editable and protects code and links', async () => {
      const page = await env.browser.newPage();
      try {
        await page.goto(env.base + route);
        await start(page);
        assert.match(await page.locator('.lede').textContent(), /^(Rewrites and comments go into one list\.|書き換えとコメントを1つの一覧にまとめて渡せます。)/);
        for (const selector of ['.pitch', '.lede', '.demo']) {
          assert.equal(await page.locator(selector).getAttribute('contenteditable'), 'plaintext-only', selector);
        }
        for (const selector of ['header a', 'code', 'footer']) {
          assert.ok(await page.locator(selector).count(), selector);
          assert.equal(await page.locator(`${selector}[contenteditable], ${selector} [contenteditable]`).count(), 0, selector);
        }
      } finally {
        await page.close();
      }
    });
  }

  for (const route of landings) {
    test(route + ' has valid local links and sources', async () => {
      const page = await env.browser.newPage({ javaScriptEnabled: false });
      try {
        await page.route('**/*', request => new URL(request.request().url()).origin === env.base
          ? request.continue() : request.abort());
        const response = await page.goto(env.base + route);
        assert.equal(response.status(), 200);

        if (landings.includes(route)) {
          // One external script (the repo's fixwords.js) and one inline copy-button script; nothing else.
          const scripts = page.locator('script[src]');
          assert.equal(await scripts.count(), 1);
          assert.equal(new URL(await scripts.getAttribute('src'), page.url()).href, env.base + '/fixwords.js');
          assert.equal(await page.locator('script:not([src])').count(), 1);
        }
        const references = await page.locator('[href], [src]').evaluateAll(elements =>
          elements.flatMap(element =>
            ['href', 'src'].filter(attr => element.hasAttribute(attr)).map(attr => element.getAttribute(attr))));
        for (const reference of references) {
          const url = new URL(reference, page.url());
          if (url.origin === env.base) {
            let file = path.join(repo, decodeURIComponent(url.pathname));
            if (fs.statSync(file, { throwIfNoEntry: false })?.isDirectory()) file = path.join(file, 'index.html');
            assert.ok(fs.statSync(file, { throwIfNoEntry: false })?.isFile(), reference);
          } else if (landings.includes(route) && ['http:', 'https:'].includes(url.protocol)) {
            assert.ok(allowedHosts.includes(url.hostname), reference);
          }
        }
      } finally {
        await page.close();
      }
    });
  }
});

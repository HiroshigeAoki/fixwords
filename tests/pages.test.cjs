const { after, before, describe, test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { setup, problems } = require('./helper.cjs');

const landings = ['/', '/ja/'];
const demos = [
  ['/examples/demo.html', '✎ Fix wording'],
  ['/examples/demo.ja.html', '✎ 文言を直す'],
];
const repo = path.resolve(__dirname, '..');
const allowedHosts = ['github.com', 'hiroshigeaoki.github.io'];

test('the Pages root has both landing pages, both demos and an empty .nojekyll', () => {
  for (const route of [...landings, ...demos.map(([route]) => route)]) {
    const file = path.join(repo, route.endsWith('/') ? route + 'index.html' : route);
    assert.ok(fs.existsSync(file), file);
  }
  assert.equal(fs.readFileSync(path.join(repo, '.nojekyll'), 'utf8'), '');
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
  }

  for (const route of [...landings, ...demos.map(([route]) => route)]) {
    test(route + ' has valid local links and sources', async () => {
      const page = await env.browser.newPage({ javaScriptEnabled: false });
      try {
        await page.route('**/*', request => new URL(request.request().url()).origin === env.base
          ? request.continue() : request.abort());
        const response = await page.goto(env.base + route);
        assert.equal(response.status(), 200);

        if (landings.includes(route)) assert.equal(await page.locator('script').count(), 0);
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

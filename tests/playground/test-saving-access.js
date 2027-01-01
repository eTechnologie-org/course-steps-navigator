// Saving edge cases, access to steps of other authors and quiz nesting (fixture-access.php).
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://127.0.0.1:9400';
const results = [];
const log = (name, ok, info) => { results.push({ name, ok, info }); console.error((ok ? 'ok   ' : 'FAIL ') + name + (ok ? '' : ' | ' + info)); };

(async () => {
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  page.on('pageerror', e => errors.push(e.message.slice(0, 200)));
  let dialogs = 0;
  page.on('dialog', d => { dialogs++; d.accept().catch(() => {}); });

  const ready = async () => {
    await page.waitForFunction(() => window.wp && wp.data && wp.data.select('core/editor') && wp.data.select('core/editor').getCurrentPostId(), null, { timeout: 60000 });
    await page.waitForSelector('.csnav--sidebar', { timeout: 60000 });
  };
  const edit = async (id) => {
    const open = () => page.goto(`${BASE}/wp-admin/post.php?post=${id}&action=edit`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await open();
    await page.waitForTimeout(1500);
    const optin = page.locator('#optin-modal-learndash.stellarwp-telemetry-modal--active').locator('a, button').filter({ hasText: /skip|no thanks|close|dismiss/i }).first();
    if (await optin.count()) { await optin.click().catch(() => {}); await page.waitForTimeout(1500); await open(); }
    await ready();
    if (await page.locator('.components-guide').count()) { await page.keyboard.press('Escape'); }
  };
  const button = () => page.getByRole('button', { name: /Save and (next|open)/ });
  const at = (id) => page.url().includes(`post=${id}&`);
  const arrives = (id) => page.waitForURL(new RegExp(`post=${id}&`), { timeout: 30000 }).then(() => true, () => false);
  const notice = () => page.locator('.is-error').filter({ hasText: /no title and no content/ }).count();
  // True when the page would ask before leaving.
  const warns = () => page.evaluate(() => { const e = new Event('beforeunload', { cancelable: true }); window.dispatchEvent(e); return e.defaultPrevented; });
  // Changes the first text field of the LearnDash settings like a user would.
  const setting = (value) => page.evaluate((v) => {
    // Not a visual editor: TinyMCE would put its own content back.
    const input = [...document.querySelectorAll('form[class*="metabox-location-"] :is(input[type="text"], input[type="number"], input[type="url"], textarea)[name]')].find(e => !e.disabled && !e.matches('.wp-editor-area'));
    input.dispatchEvent(new FocusEvent('focusin', { bubbles: true }));
    input.value = v;
    return input.name;
  }, value);

  // WordPress 6.7 opens its welcome guide late, and the guide hides the whole screen from
  // role locators: close it whenever it gets in the way.
  await page.addLocatorHandler(page.locator('.components-guide'), async () => { await page.locator('.components-modal__frame.components-guide button[aria-label="Close"]').click(); });
  await page.goto(`${BASE}/wp-admin/`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  const ids = await (await page.request.get(`${BASE}/csnav-tests/fixture-access.php`, { timeout: 120000 })).json();

  // 1. Quiz nesting, as the administrator.
  await edit(ids.own);
  const depth = (title) => page.evaluate((t) => {
    const row = [...document.querySelectorAll('.csnav__row')].find(r => r.innerText.includes(t));
    let n = 0;
    for (let e = row; e && !e.matches('.csnav__tree'); e = e.parentElement) { n += e.matches('ol') ? 1 : 0; }
    const parent = row && row.closest('ol').parentElement.closest('li');
    return n + ':' + (parent ? parent.querySelector('.csnav__name').innerText : '-');
  }, title);
  let d = await depth('ACC topic quiz');
  log('topic quiz is nested under its topic', d === '3:ACC topic two', d);
  d = await depth('ACC lesson quiz');
  log('lesson quiz is nested under its lesson', d === '2:ACC open lesson', d);
  d = await depth('ACC final quiz');
  log('course quiz is on the top level', d === '1:-', d);
  const names = await page.locator('.csnav__name').allInnerTexts();
  log('administrator sees the draft lesson', names.includes('ACC secret lesson') && !names.includes('Hidden step'), names.join(' | '));

  // 2. Click during an autosave: wait for it, then save the newest text.
  const isAutosave = u => /autosaves/.test(decodeURIComponent(u.toString()));
  await page.route(isAutosave, async r => { if (r.request().method() !== 'GET') { await new Promise(f => setTimeout(f, 3000)); } await r.continue(); });
  await page.evaluate(() => {
    wp.data.dispatch('core/block-editor').insertBlocks(wp.blocks.createBlock('core/paragraph', { content: 'Typed before the autosave.' }));
    wp.data.dispatch('core/editor').autosave();
  });
  await page.waitForFunction(() => wp.data.select('core/editor').isSavingPost(), null, { timeout: 10000 });
  dialogs = 0;
  await button().click();
  log('click during an autosave opens the next step', await arrives(ids.untitled), page.url());
  log('click during an autosave: no unsaved changes warning', dialogs === 0, 'dialogs=' + dialogs);
  await page.unroute(isAutosave);
  await ready();
  const raw = await page.evaluate(async (id) => (await wp.apiFetch({ path: `/wp/v2/sfwd-lessons/${id}?context=edit` })).content.raw, ids.own);
  log('click during an autosave saves the text', /Typed before the autosave/.test(raw), raw.slice(0, 100));

  // 3. Step without a title and content.
  dialogs = 0;
  const field = await setting('7');
  await button().click();
  await page.waitForTimeout(4000);
  log('unsaveable step with changed settings: stays', at(ids.untitled) && dialogs === 0, field + ' dialogs=' + dialogs);
  log('unsaveable step with changed settings: error shown', await notice() > 0, '');
  if (at(ids.untitled)) {
    await page.evaluate(() => wp.data.dispatch('core/editor').editPost({ title: 'ACC now titled' }));
    await button().click();
    log('after adding a title it saves and moves on', await arrives(ids.open) && dialogs === 0, page.url() + ' dialogs=' + dialogs);
    // Back to an untitled step: nothing changed, so nothing blocks the way.
    await edit(ids.topic1);
    await page.evaluate(() => { wp.data.dispatch('core/editor').editPost({ title: '' }); });
    await button().click();
    await page.waitForTimeout(2500);
    log('removed title: stays and shows the error', at(ids.topic1) && await notice() > 0, page.url());
  }

  // 4. Two settings requests that finish in reverse order.
  await edit(ids.topic2);
  let n = 0;
  await page.route(/meta-box-loader/, async r => { if (n++ === 0) { await new Promise(f => setTimeout(f, 2500)); } await r.fulfill({ status: 200, body: '' }); });
  const send = () => page.evaluate(() => { (window.csnavSent = window.csnavSent || []).push(wp.apiFetch({ url: window._wpMetaBoxUrl, method: 'POST', body: new FormData(), parse: false })); });
  await setting('1');
  await send();
  await page.waitForTimeout(300);
  await setting('2');
  await send();
  await page.evaluate(() => Promise.all(window.csnavSent));
  log('reverse order of responses: no false warning', await warns() === false, '');
  await setting('1');
  log('reverse order of responses: real change still warns', await warns() === true, '');
  await page.unroute(/meta-box-loader/);

  // 5. An author who may not view the draft of somebody else.
  await setting('2');
  await page.request.get(`${BASE}/csnav-tests/fixture-access.php?login=${ids.author}`);
  // The first visit of this user: their preferences arrive late and reset the sidebar.
  const isMe = u => /\/users\/me/.test(decodeURIComponent(u.toString()));
  await page.route(isMe, async r => { await new Promise(f => setTimeout(f, 2500)); await r.continue(); });
  await edit(ids.ownTopic);
  await page.waitForTimeout(3500);
  const first = await page.evaluate(() => [!!document.querySelector('.csnav--sidebar'), localStorage.getItem('csnavOpen')].join());
  log('first visit of a new user: panel stays open', first === 'true,1', first);
  await page.unroute(isMe);
  const html = await page.content();
  log('author: no title of the hidden lesson or quiz in the page', !/ACC secret/.test(html), '');
  const data = await page.evaluate(() => window.csnavData.outline);
  const item = (id) => data.find(i => i.id === id) || {};
  log('author: no status of the hidden lesson', item(ids.secret).isHidden === true && !('empty' in item(ids.secret)), JSON.stringify(item(ids.secret)));
  log('author: published lesson of somebody else is listed without a link', item(ids.open).title === 'ACC open lesson' && item(ids.open).editUrl === '', JSON.stringify(item(ids.open)));
  d = await depth('ACC own topic');
  log('author: own topic stays under the hidden lesson', d === '2:Hidden step', d);
  const progress = await page.locator('#csnav-progress').innerText();
  log('author: hidden lesson is not counted', / of 6 /.test(progress), progress);

  log('no page errors', errors.length === 0, errors.join(' | '));
  console.log(JSON.stringify(results, null, 1));
  await browser.close();
})().catch(e => { console.log(JSON.stringify(results, null, 1)); console.error('FATAL', e.message); process.exit(1); });

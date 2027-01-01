// UI test of Course Steps Navigator on a clean WP Playground (WP 7.2, Kadence, LearnDash 5.1.4).
const { chromium } = require('playwright');
const BASE = process.env.BASE || 'http://127.0.0.1:9400';
const OUT = __dirname + '/shots/';
const ids = { course: 4, l1: 5, l2: 6, l3: 7, t1: 8, t2: 9 };
const results = [];
const log = (name, ok, info) => { results.push({ name, ok, info }); };

(async () => {
  require('fs').mkdirSync(OUT, { recursive: true });
  const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  const errors = [];
  // Ignored: Chrome blocks the unload handler in TinyMCE (loaded by LearnDash on its screens), not our code;
  // and the test image of Lesson 3 at example.invalid, which cannot load by design.
  page.on('console', m => { if (m.type() === 'error' && !(/unload is not allowed/.test(m.text()) && /tinymce/.test((m.location() || {}).url || '')) && !/example\.invalid/.test((m.location() || {}).url || '')) errors.push(m.text().slice(0, 200)); });
  page.on('pageerror', e => errors.push('pageerror: ' + e.message.slice(0, 200)));

  const edit = async (id) => {
    await page.goto(`${BASE}/wp-admin/post.php?post=${id}&action=edit`, { waitUntil: 'domcontentloaded', timeout: 90000 });
    await page.waitForFunction(() => window.wp && wp.data && wp.data.select('core/editor') && wp.data.select('core/editor').getCurrentPostId(), null, { timeout: 60000 });
    await dismissOptin();
    if (!page.url().includes(`post=${id}&`)) { // LearnDash moved us away after the opt-in: open the step again.
      await page.goto(`${BASE}/wp-admin/post.php?post=${id}&action=edit`, { waitUntil: 'domcontentloaded', timeout: 90000 });
      await page.waitForFunction(() => window.wp && wp.data && wp.data.select('core/editor') && wp.data.select('core/editor').getCurrentPostId(), null, { timeout: 60000 });
    }
  };
  // LearnDash (StellarWP) telemetry opt-in modal on a fresh install: skip it like a user would.
  async function dismissOptin() {
    const m = page.locator('#optin-modal-learndash.stellarwp-telemetry-modal--active');
    if (await m.count()) {
      const skip = m.locator('a, button').filter({ hasText: /skip|no thanks|close|dismiss/i }).first();
      if (await skip.count()) { await skip.click().catch(() => {}); } else { await page.keyboard.press('Escape'); }
      await page.waitForTimeout(800);
      log('LearnDash telemetry opt-in dismissed', (await m.count()) === 0, 'clicked=' + (await skip.count() ? await skip.innerText().catch(()=>'?') : 'Escape') + ' url=' + page.url());
    }
  }
  const panel = async () => page.evaluate(() => {
    const sb = document.querySelector('.csnav--sidebar');
    return {
      open: !!sb,
      rows: sb ? [...sb.querySelectorAll('.csnav__row, .csnav__section')].map(r => r.innerText.replace(/\s+/g, ' ').trim()) : [],
      head: sb ? (sb.querySelector('.csnav__head') || sb).innerText.replace(/\s+/g, ' ').slice(0, 200) : '',
    };
  });

  // WordPress 6.7 opens its welcome guide late, and the guide hides the whole screen from
  // role locators: close it whenever it gets in the way.
  await page.addLocatorHandler(page.locator('.components-guide'), async () => { await page.locator('.components-modal__frame.components-guide button[aria-label="Close"]').click(); });
  // Login (Playground --login auto-logs in on the first request).
  await page.goto(`${BASE}/wp-admin/`, { waitUntil: 'domcontentloaded', timeout: 90000 });
  log('logged in', /wp-admin/.test(page.url()) && !/wp-login/.test(page.url()), page.url());

  // 1. First visit: panel opens by default.
  await edit(ids.l2);
  const welcome = await page.locator('.components-guide, .edit-post-welcome-guide').count();
  log('welcome guide shown by WordPress (we no longer hide it)', true, 'count=' + welcome);
  if (welcome) { await page.keyboard.press('Escape'); await page.waitForTimeout(500); }
  try { await page.waitForSelector('.csnav--sidebar', { timeout: 30000 }); } catch (e) {}
  let p = await panel();
  log('panel open by default on first visit', p.open, p.head);
  log('outline rows', p.rows.length === 7, JSON.stringify(p.rows));
  log('image-only Lesson 3 shows has content', p.rows.some(r => /Lesson 3.*has content/.test(r)), JSON.stringify(p.rows.filter(r => /Lesson 3/.test(r))));
  log('counter 3 / 5 on first visit (Lesson 1, Topic 2.1, image-only Lesson 3)', p.head.includes('3 of 5'), p.head);
  const native = await page.locator('#learndash_course_navigation_admin_meta').count();
  log('native LearnDash navigation box hidden', native === 0, 'count=' + native);
  await page.screenshot({ path: OUT + '1-editor-with-panel.png' });
  await page.locator('.csnav--sidebar').screenshot({ path: OUT + '2-panel.png' });

  // 2. Next empty from Lesson 2 -> Topic 2.2 (next empty after current).
  await page.getByRole('link', { name: /Next empty/ }).click();
  await page.waitForURL(new RegExp(`post=${ids.t2}&`), { timeout: 30000 }).catch(() => {});
  log('Next empty goes to Topic 2.2', page.url().includes(`post=${ids.t2}&`), page.url());

  // 3. Edit Topic 2.2, then Save and next -> saved, opens Lesson 3.
  await page.waitForFunction(() => wp.data.select('core/editor').getCurrentPostId(), null, { timeout: 60000 });
  await page.waitForSelector('.csnav--sidebar', { timeout: 30000 }).catch(() => {});
  await page.evaluate(() => wp.data.dispatch('core/block-editor').insertBlocks(wp.blocks.createBlock('core/paragraph', { content: 'Written in the UI test.' })));
  await page.getByRole('button', { name: /Save and next/ }).click();
  await page.waitForURL(new RegExp(`post=${ids.l3}&`), { timeout: 60000 }).catch(() => {});
  log('Save and next opens Lesson 3', page.url().includes(`post=${ids.l3}&`), page.url());
  await page.waitForSelector('.csnav--sidebar', { timeout: 30000 }).catch(() => {});
  p = await panel();
  log('Topic 2.2 now has content, counter 4 / 5', p.head.includes('4 of 5') && p.rows.some(r => /Topic 2\.2.*has content/.test(r)), p.head + ' || ' + p.rows.join(' ; '));
  log('no step labelled done', !p.rows.some(r => /\bdone\b/.test(r)), '');

  // 4. Last step: Save and next (no content changes) -> course builder. The LearnDash
  // settings boxes do not mark the post as changed, so they must be saved anyway.
  const metaBoxSave = page.waitForRequest(r => r.method() === 'POST' && /meta-box-loader/.test(r.url()), { timeout: 30000 }).then(() => true, () => false);
  await page.getByRole('button', { name: /Save and (next|open)/ }).click();
  log('Save and next saves the settings boxes without content changes', await metaBoxSave, '');
  await page.waitForURL(new RegExp(`post=${ids.course}&`), { timeout: 30000 }).catch(() => {});
  log('Save and next on last step opens the course', page.url().includes(`post=${ids.course}&`), page.url());

  // 5. Close the panel -> stays closed after reload; reopen with the toolbar icon.
  await edit(ids.l1);
  await page.waitForSelector('.csnav--sidebar', { timeout: 30000 }).catch(() => {});
  const toggle = page.locator('.editor-header__settings button[aria-label="Course navigation"], .interface-pinned-items button[aria-label="Course navigation"]').first();
  log('toolbar icon present', await toggle.count() > 0, '');
  await page.locator('.interface-pinned-items button[aria-label="Course navigation"], .editor-header__settings button[aria-label="Course navigation"]').first().screenshot({ path: OUT + '3-toolbar-icon.png' }).catch(e => log('icon screenshot', false, e.message.slice(0, 100)));
  await toggle.click();
  await page.waitForTimeout(800);
  const ls = await page.evaluate(() => localStorage.getItem('csnavOpen'));
  await edit(ids.l1);
  await page.waitForTimeout(6000);
  p = await panel();
  log('closed panel stays closed after reload', !p.open && ls === '0', 'ls=' + ls);
  await toggle.click();
  await page.waitForSelector('.csnav--sidebar', { timeout: 10000 }).catch(() => {});
  p = await panel();
  log('toolbar icon reopens panel', p.open, '');

  // 6. Saved content really in the database.
  const saved = await page.evaluate(async (id) => { const r = await wp.apiFetch({ path: `/wp/v2/sfwd-topic/${id}?context=edit` }).catch(e => ({ err: e.message })); return r.content ? r.content.raw : JSON.stringify(r); }, ids.t2);
  log('Topic 2.2 content saved in DB', /Written in the UI test/.test(saved), saved.slice(0, 120));

  // 7. Failed save: stay on the step, button usable again.
  const jsErrorsBefore = errors.length;
  const isSave = u => /sfwd-lessons/.test(decodeURIComponent(u.toString()));
  await page.route(isSave, r => (r.request().method() === 'GET' ? r.continue() : r.fulfill({ status: 500, contentType: 'application/json', body: '{"code":"csnav_test","message":"Simulated failure"}' })));
  await page.evaluate(() => wp.data.dispatch('core/block-editor').insertBlocks(wp.blocks.createBlock('core/paragraph', { content: 'Failed save test.' })));
  const btn = page.getByRole('button', { name: /Save and next|Saving/ });
  await btn.click();
  await page.waitForTimeout(4000);
  const btnText = await btn.innerText().catch(() => '?');
  log('failed save stays on the step', page.url().includes(`post=${ids.l1}&`), page.url());
  log('failed save leaves the button usable', /Save and next/.test(btnText) && await btn.isEnabled(), btnText);
  await page.unroute(isSave);
  errors.length = jsErrorsBefore; // The simulated 500 is logged by the browser as a console error.
  await btn.click();
  await page.waitForURL(new RegExp(`post=${ids.l2}&`), { timeout: 60000 }).catch(() => {});
  log('retry after a failed save opens Lesson 2', page.url().includes(`post=${ids.l2}&`), page.url());

  // 8. The post is saved but the LearnDash settings are not: stay on the step and say so.
  await page.waitForFunction(() => wp.data.select('core/editor').getCurrentPostId(), null, { timeout: 60000 });
  await page.waitForSelector('.csnav--sidebar', { timeout: 30000 }).catch(() => {});
  const errorsBefore = errors.length;
  await page.route(/meta-box-loader/, r => r.fulfill({ status: 500, body: 'Simulated failure' }));
  await btn.click();
  const notice = await page.locator('.interface-interface-skeleton__content .is-error').filter({ hasText: /LearnDash settings/ }).first().waitFor({ timeout: 20000 }).then(() => true, () => false);
  log('failed settings save stays on the step', page.url().includes(`post=${ids.l2}&`), page.url());
  log('failed settings save shows an error notice', notice, '');
  log('failed settings save leaves the button usable', await btn.isEnabled(), await btn.innerText().catch(() => '?'));
  await page.unroute(/meta-box-loader/);
  errors.length = errorsBefore; // The simulated 500 again.

  // 9. Another plugin locks saving: the button must not pretend to save.
  await page.evaluate(() => wp.data.dispatch('core/editor').lockPostSaving('csnav-test'));
  log('button disabled while saving is locked', await btn.isDisabled(), '');
  await page.evaluate(() => wp.data.dispatch('core/editor').unlockPostSaving('csnav-test'));
  log('button enabled again after unlocking', await btn.isEnabled(), '');

  // 10. The Block tab does not count as closing the panel, closing the sidebar from there does.
  const sidebar = (name) => page.evaluate((n) => { const d = wp.data.dispatch('core/edit-post'); if (n) { d.openGeneralSidebar(n); } else { d.closeGeneralSidebar(); } }, name);
  const stored = () => page.evaluate(() => localStorage.getItem('csnavOpen'));
  await sidebar('edit-post/block');
  await page.waitForTimeout(500);
  log('Block tab keeps the panel for the next step', await stored() === '1', 'ls=' + await stored());
  await sidebar('');
  await page.waitForTimeout(500);
  log('closing the sidebar from the Block tab is remembered', await stored() === '0', 'ls=' + await stored());

  log('no JS errors', errors.length === 0, errors.join(' | '));
  console.log(JSON.stringify(results, null, 1));
  await browser.close();
})().catch(e => { console.log(JSON.stringify(results, null, 1)); console.error('FATAL', e.message); process.exit(1); });

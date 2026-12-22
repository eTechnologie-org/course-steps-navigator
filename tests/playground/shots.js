const { chromium } = require('playwright');
const BASE = process.env.BASE; const OUT = __dirname + '/shots/';
(async () => {
  const b = await chromium.launch({ executablePath: process.env.CHROME_PATH || undefined });
  const page = await (await b.newContext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1 })).newPage();
  await page.goto(BASE + '/wp-admin/', { timeout: 90000 });
  await page.goto(BASE + '/wp-admin/post.php?post=5&action=edit', { waitUntil: 'domcontentloaded', timeout: 90000 });
  await page.waitForFunction(() => window.wp && wp.apiFetch, null, { timeout: 120000 });
  await page.evaluate(async () => {
    const up = (type, id, data) => wp.apiFetch({ path: `/wp/v2/${type}/${id}`, method: 'POST', data });
    const p = (t) => `<!-- wp:paragraph -->\n<p>${t}</p>\n<!-- /wp:paragraph -->`;
    await up('sfwd-courses', 4, { title: 'Digital Photography for Beginners' });
    await up('sfwd-lessons', 5, { title: 'Welcome to the course', content: p('In this course you will learn how to take sharp, well-exposed photos with any camera. Each lesson ends with a short practice task.') + p('Before you start, charge your camera and free up some space on the memory card.') });
    await up('sfwd-lessons', 6, { title: 'Camera basics', content: '' });
    await up('sfwd-topic', 8, { title: 'Aperture and shutter speed', content: p('Aperture controls how much light reaches the sensor.') });
    await up('sfwd-topic', 9, { title: 'ISO and exposure', content: '' });
    // Video only, no text: shown as "has content".
    const yt = 'https://www.youtube.com/watch?v=aqz-KE-bpKQ';
    await up('sfwd-lessons', 7, { title: 'Your first photo walk', content: `<!-- wp:embed {"url":"${yt}","type":"video","providerNameSlug":"youtube","responsive":true} -->\n<figure class="wp-block-embed is-type-video is-provider-youtube wp-block-embed-youtube"><div class="wp-block-embed__wrapper">\n${yt}\n</div></figure>\n<!-- /wp:embed -->` });
  });
  // Lesson 1 has content: a realistic editing view.
  await page.goto(BASE + '/wp-admin/post.php?post=5&action=edit', { waitUntil: 'domcontentloaded', timeout: 90000 });
  if (await page.locator('.components-guide').count()) await page.keyboard.press('Escape');
  await page.waitForSelector('.csnav--sidebar', { timeout: 60000 });
  const frame = page.frameLocator('iframe[name="editor-canvas"]');
  await frame.locator('.wp-block-post-title, h1').first().waitFor({ timeout: 60000 }).catch(() => console.log('no title in canvas'));
  await page.waitForTimeout(3000);
  await page.screenshot({ path: OUT + 'screenshot-1.png' });
  await page.locator('.csnav--sidebar').screenshot({ path: OUT + 'screenshot-2.png' });
  const btn = page.locator('button[aria-label="Course navigation"]').first();
  const bb = await btn.boundingBox();
  console.log('icon box', JSON.stringify(bb));
  if (bb) await page.screenshot({ path: OUT + 'screenshot-3.png', clip: { x: Math.max(0, bb.x - 260), y: Math.max(0, bb.y - 14), width: Math.min(1440 - Math.max(0, bb.x - 260), 420), height: bb.height + 28 } });
  await b.close();
})();

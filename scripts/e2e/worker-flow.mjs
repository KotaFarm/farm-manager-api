/**
 * End-to-end test of the worker app in a real browser, against a local API
 * and database (run by the "End-to-end" job in ci.yml, see AGENTS.md):
 * a worker opens PIN sign-in, sees Kovana's names with no farm code, then
 * presses and holds "Tap your name" and connects with the farm code (the
 * hidden path the App Review demo farm uses), taps their name, types the PIN, adds
 * work, and the entry reaches the API. Exits 1 on any failure and
 * saves a screenshot (e2e-failure.png) of where it stopped.
 *
 *   node scripts/e2e/worker-flow.mjs <app-url> <api-url>
 *   env: E2E_FARM_CODE, E2E_WORKER (name), E2E_PIN, CHROME_PATH (optional)
 *
 * Needs puppeteer installed next to it:
 *   npm i --no-save --no-package-lock --prefix scripts/e2e puppeteer@24
 */
import puppeteer from 'puppeteer';

const [appUrl = 'http://localhost:8081', apiUrl = 'http://localhost:3000'] = process.argv.slice(2);
const { E2E_FARM_CODE: code, E2E_WORKER: worker = 'E2E', E2E_PIN: pin } = process.env;
if (!code || !pin) {
  console.error('Set E2E_FARM_CODE and E2E_PIN.');
  process.exit(2);
}

const browser = await puppeteer.launch({ args: ['--no-sandbox'], executablePath: process.env.CHROME_PATH || undefined });
const page = await browser.newPage();
await page.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
const pageErrors = [];
page.on('pageerror', (e) => pageErrors.push(e.message));

/** Waits for visible text on the page, then clicks the smallest element holding it. */
async function tap(text, timeout = 15000) {
  const handle = await page.waitForFunction(
    (t) => {
      const all = [...document.querySelectorAll('body *')].filter((el) => {
        const r = el.getBoundingClientRect();
        return r.width > 0 && r.height > 0 && el.textContent.trim().includes(t);
      });
      return all.sort((a, b) => a.textContent.length - b.textContent.length)[0] ?? null;
    },
    { timeout },
    text,
  );
  await handle.asElement().click();
}

async function see(text, timeout = 15000) {
  await page.waitForFunction((t) => document.body.innerText.includes(t), { timeout }, text);
}

const steps = [];
async function step(name, fn) {
  const started = Date.now();
  await fn();
  steps.push(`✓ ${name} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
  console.log(steps.at(-1));
}

try {
  await step('opens the sign-in screen', async () => {
    await page.goto(appUrl, { waitUntil: 'networkidle0' });
    await see('Tap your name', 20000).catch(() => see('Sign in with PIN'));
  });
  await step("shows Kovana's names with no farm code", async () => {
    // With Google sign-in configured the app starts on a choice; without it, on the names.
    if (await page.evaluate(() => document.body.innerText.includes('Sign in with PIN'))) await tap('Sign in with PIN');
    await see('Tap your name');
    await see(worker);
  });
  await step('connects with a farm code by holding "Tap your name"', async () => {
    const heading = await page.waitForSelector('[data-testid="farm-code-hold"]', { visible: true });
    const box = await heading.boundingBox();
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.down();
    await new Promise((r) => setTimeout(r, 1200));
    await page.mouse.up();
    await see('Farm code');
    const input = await page.waitForSelector('input:not([type=hidden])', { visible: true });
    await input.click();
    await input.type(code);
    await tap('Connect');
  });
  await step('taps the worker name and types the PIN', async () => {
    await tap(worker);
    await see('Your PIN');
    for (const d of pin) await page.click(`[aria-label="${d}"]`); // the PIN pad's keys
    // A 6-digit PIN logs in on its 6th digit; an older, shorter one needs the tick key.
    await new Promise((r) => setTimeout(r, 500));
    const done = await page.$('[aria-label="Log in"]:not([aria-disabled="true"])');
    if (done) await done.click();
  });
  await step('skips the first-time intro', async () => {
    // A first sign-in shows three intro cards over the home screen (FirstIntro).
    await page.waitForSelector('[aria-label^="Skip"]', { visible: true, timeout: 20000 });
    // The cards fade in; a tap during the fade can be lost, so tap until they're gone.
    for (let i = 0; ; i++) {
      await page.click('[aria-label^="Skip"]').catch(() => {});
      const gone = await page
        .waitForFunction(() => !document.body.innerText.includes('Add your work'), { timeout: 3000 })
        .then(() => true, () => false);
      if (gone) break;
      if (i === 4) throw new Error(`Intro still showing: ${(await page.evaluate(() => document.body.innerText)).slice(0, 200)}`);
    }
  });
  await step('lands on the worker home', async () => {
    await see('Add work', 20000);
  });

  let saved;
  page.on('response', async (res) => {
    if (res.url().startsWith(`${apiUrl}/v1/activities`) && res.request().method() === 'POST') saved = res.status();
  });
  await step('adds work: Weeding, first field, saves', async () => {
    await tap('Add work');
    await tap('Weeding');
    await tap('Okra Field').catch(() => {}); // the field is optional when the farm has none
    await tap('Save');
  });
  await step('the entry reaches the API', async () => {
    const until = Date.now() + 20000;
    while (saved === undefined && Date.now() < until) await new Promise((r) => setTimeout(r, 250));
    if (saved !== 201 && saved !== 200) throw new Error(`POST /v1/activities answered ${saved ?? 'nothing'}`);
  });
  await step('the browser may send edits and deletes to the API (CORS)', async () => {
    // Dec 2026: the API's preflight allowed only GET/HEAD/POST, so every
    // PATCH/PUT/DELETE from the web app failed as "No internet". A real
    // browser call answered by the API (401 here, no login) proves the
    // preflight passed; a thrown TypeError means the browser refused it.
    const results = await page.evaluate(async (api) => {
      const out = {};
      for (const method of ['PATCH', 'PUT', 'DELETE']) {
        try {
          const res = await fetch(`${api}/v1/activities/1`, {
            method,
            headers: { Authorization: 'Bearer not-a-token', 'Content-Type': 'application/json', 'If-Match': '1', 'X-Farm-Id': 'x', 'X-App-Version': '0.0.0', 'X-App-Platform': 'web' },
            body: method === 'DELETE' ? undefined : '{}',
          });
          out[method] = res.status;
        } catch (e) {
          out[method] = `refused: ${e.message}`;
        }
      }
      return out;
    }, apiUrl);
    const refused = Object.entries(results).filter(([, v]) => typeof v !== 'number');
    if (refused.length) throw new Error(`browser refused ${JSON.stringify(results)}`);
  });
  if (pageErrors.length) throw new Error(`page errors: ${pageErrors.join(' | ')}`);
  console.log('End-to-end: all steps passed.');
} catch (err) {
  await page.screenshot({ path: 'e2e-failure.png', fullPage: true }).catch(() => {});
  console.error(`✗ ${err.message}\nPassed before it: ${steps.length}. Screenshot: e2e-failure.png`);
  process.exitCode = 1;
} finally {
  await browser.close();
}

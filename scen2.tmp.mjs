import { chromium } from 'playwright-core';
import { execSync } from 'node:child_process';
const errors = [];
const results = {};
const browser = await chromium.connectOverCDP('http://localhost:9222');
const ctx = browser.contexts()[0];
const page = ctx.pages()[0];
page.on('pageerror', (e) => errors.push('pageerror: ' + String(e).slice(0,120)));
const pages = ['home','projects','jds','people','matches','cockpit','vendors','audit','settings'];
for (const p of pages) {
  errors.length = 0;
  try {
    await page.goto(`http://localhost:5174/?persona=employer&page=${p}`, { waitUntil: 'load', timeout: 40000 });
    await page.waitForTimeout(3500);
    const m = await page.evaluate(() => ({
      overflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      railW: document.querySelector('nav')?.clientWidth ?? -1,
      h1: (document.querySelector('main h1, main h2')?.textContent ?? 'none').slice(0,25),
    }));
    results[p] = { ...m, errors: errors.slice(0,2) };
    try { execSync(`adb exec-out screencap -p > /home/ubuntu/shots-mobile/all/pg-${p}.png`, { timeout: 15000 }); } catch {}
  } catch (e2) { results[p] = { pageFail: String(e2).slice(0,80) }; }
  console.log('done-' + p);
}
console.log('RESULTS:' + JSON.stringify(results));
process.exit(0);

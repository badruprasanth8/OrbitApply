import { chromium } from 'playwright-core';
import fs from 'node:fs';
const errors = [];
try {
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
        topH: document.querySelector('h1,h2')?.textContent?.slice(0,30) ?? 'none',
      }));
      fs.writeFileSync(`/home/ubuntu/shots-mobile/all/pg-${p}.png`, await page.screenshot({ timeout: 15000 }));
      console.log(p, JSON.stringify({ ...m, errors: errors.slice(0,2) }));
    } catch (e2) { console.log(p, 'PAGE-FAIL', String(e2).slice(0,100)); }
  }
  console.log('ALL-DONE');
} catch (e) { console.log('FAIL', String(e).slice(0, 200)); }
process.exit(0);

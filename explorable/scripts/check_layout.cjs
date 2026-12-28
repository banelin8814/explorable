#!/usr/bin/env node
/* Layout check for a built explorable article.

     node check_layout.cjs article.html [--widths 375,560,1280]

   Opens the page in headless Chromium at each width, walks every figure through every state its controls can reach
   (and the recall cards through each of their faces), and reports outlines that touch. Exit code 0: clean.
   1: something touches. 2: no browser could be started (set XP_CHROME to a Chrome or Chromium binary). */
'use strict';
const fs = require('fs'), path = require('path');

const { launch } = require('./browser.cjs');

(async () => {
  const args = process.argv.slice(2);
  const file = args.find(a => !a.startsWith('--') && /\.html?$/.test(a));
  if (!file) { console.error('usage: node check_layout.cjs article.html [--widths 375,560,1280]'); process.exit(2); }
  const wi = args.indexOf('--widths');
  const widths = (wi >= 0 ? args[wi + 1] : '375,560,1280').split(',').map(Number).filter(Boolean);
  const browser = await launch();
  const audit = fs.readFileSync(path.join(__dirname, 'layout_audit.js'), 'utf8');
  const url = require('url').pathToFileURL(file).href;
  let bad = 0;
  for (const w of widths) {
    const ctx = await browser.newContext({ viewport: { width: w, height: w < 768 ? 812 : 900 } });
    await ctx.setOffline(true);
    const page = await ctx.newPage();
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.goto(url);
    await page.waitForTimeout(300);
    await page.addScriptTag({ content: audit });
    const res = await page.evaluate(() => window.__xpAudit());
    const f = res.findings;
    bad += f.length + errors.length;
    console.log(`${f.length || errors.length ? 'FAIL' : 'OK  '} ${w}px  ${res.states} states checked, ${f.length} touching`);
    for (const x of f) {
      console.log(`  ${x.where}  ${x.kind}, gap ${x.gap}px  (${x.count} state${x.count > 1 ? 's' : ''}, e.g. ${x.state})`);
      console.log(`      ${x.a}\n      ${x.b}`);
    }
    for (const e of errors) console.log('  page error: ' + e);
    await ctx.close();
  }
  await browser.close();
  process.exit(bad ? 1 : 0);
})().catch(e => { console.error(e.message); process.exit(2); });

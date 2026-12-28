const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');
const { launch } = require('./browser.cjs');

(async () => {
  const { index, keys, setup, scale, themes } = JSON.parse(fs.readFileSync(0, 'utf8'));
  const browser = await launch();
  try {
    const page = await browser.newPage({ viewport: { width: 400, height: 800 },
      deviceScaleFactor: scale, offline: true });
    await page.goto(pathToFileURL(index).href);
    await page.evaluate(setup);
    const stage = page.locator('#__stage');
    const images = [], bg = {};
    for (const theme of themes) {
      await page.evaluate(t => document.documentElement.dataset.theme = t, theme);
      bg[theme] = await stage.evaluate(el => '#' + getComputedStyle(el).backgroundColor
        .match(/\d+/g).slice(0, 3).map(n => Number(n).toString(16).padStart(2, '0')).join(''));
      for (const key of keys) for (const part of ['q', 'a']) {
        const fill = () => page.evaluate(([k, p]) => JSON.parse(window.__fill(k, p)), [key, part]);
        await fill();
        await page.evaluate(async () => { await document.fonts.ready; });
        const info = await fill();
        if (info.err) throw Error('Missing card: ' + key);
        const file = path.join(path.dirname(index), 'cards', [key, part, theme, 'png'].join('.'));
        if (fs.lstatSync(file, {throwIfNoEntry:false})?.isSymbolicLink()) throw Error('Unexpected symlink');
        await stage.screenshot({path: file, animations: 'disabled'});
        images.push([key, part, theme, info]);
      }
    }
    console.log(JSON.stringify({images, bg}));
  } finally { await browser.close(); }
})().catch(e => { console.error(e.message); process.exitCode = 1; });

// Rasterizes icons/icon.svg into the PNG sizes the manifest uses.
// Needs Playwright and a Chromium binary:  CHROME_BIN=... node tools/render-icons.js
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const root = path.resolve(__dirname, '..');
// The Chrome Web Store wants the drawing of the large icon to be 96 pixels wide,
// with 16 transparent pixels around it. In the toolbar every pixel is needed.
const SIZES = [{ size: 16, margin: 0 }, { size: 48, margin: 0 }, { size: 128, margin: 16 }];

(async () => {
  const browser = await chromium.launch({ headless: true, executablePath: process.env.CHROME_BIN || undefined });
  const page = await browser.newPage();
  const svg = fs.readFileSync(path.join(root, 'icons', 'icon.svg'), 'utf8');
  for (const { size, margin } of SIZES) {
    const drawing = size - margin * 2;
    await page.setViewportSize({ width: size, height: size });
    await page.setContent(`<html><body style="margin:${margin}px;background:transparent">${svg.replace(/ width="128" height="128"/, ` width="${drawing}" height="${drawing}"`)}</body></html>`);
    await page.screenshot({ path: path.join(root, 'icons', `icon${size}.png`), omitBackground: true });
    console.log('wrote', `icons/icon${size}.png`);
  }
  await browser.close();
})().catch(e => { console.error(e); process.exit(1); });

import { createRequire } from 'node:module'; const require = createRequire(import.meta.url);
import puppeteer from 'puppeteer-core';
const browser = await puppeteer.launch({ executablePath: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', headless: true, args: ['--hide-scrollbars'] });
for (const [dpr, q] of [[3, 95], [3, 80], [2, 95], [2, 85]] as const) {
  const page = await browser.newPage();
  await page.setViewport({ width: 390, height: 844, deviceScaleFactor: dpr });
  await page.goto('http://localhost:5480/game.html?as=fpsprobe');
  await new Promise((r) => setTimeout(r, 2000));
  await page.evaluate(() => {
    const el = document.createElement('div');
    el.style.cssText = 'position:fixed;left:0;top:300px;width:60px;height:60px;background:#b32f18;z-index:99999';
    document.body.appendChild(el);
    el.animate([{ transform: 'translateX(0)' }, { transform: 'translateX(300px)' }], { duration: 1000, iterations: 10 });
  });
  const cdp = await page.createCDPSession();
  const ts: number[] = [];
  let bytes = 0;
  cdp.on('Page.screencastFrame', (e) => { if (ts.length === 5) require('node:fs').writeFileSync('/private/tmp/claude-501/-Users-ybg-projects--sandbox-reddit-game-of-day-2026/86862172-b3ce-4f18-bc0e-1dedb4c25162/scratchpad/f' + dpr + '.jpg', Buffer.from(e.data, 'base64')); ts.push(e.metadata.timestamp ?? 0); bytes += e.data.length; void cdp.send('Page.screencastFrameAck', { sessionId: e.sessionId }); });
  await cdp.send('Page.startScreencast', { format: 'jpeg', quality: q, maxWidth: 390 * dpr, maxHeight: 844 * dpr, everyNthFrame: 1 });
  await new Promise((r) => setTimeout(r, 3000));
  await cdp.send('Page.stopScreencast');
  const gaps = ts.slice(1).map((t, i) => t - ts[i]!);
  console.log(`dpr ${dpr} q${q}: ${ts.length} frames in 3s, max gap ${(Math.max(...gaps) * 1000).toFixed(0)} ms, avg ${(bytes / ts.length / 1024).toFixed(0)} KB b64`);
  await page.close();
}
await browser.close();

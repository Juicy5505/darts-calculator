const { chromium } = require('playwright');
const fs = require('fs');
const V = process.argv[2] || 'a';
(async () => {
  const b = await chromium.launch({ args: [
    '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream',
    '--use-file-for-fake-video-capture=' + __dirname + (V === 'b' ? '/board_b.y4m' : '/board.y4m')] });
  const ctx = await b.newContext({ viewport: { width: 390, height: 844 }, permissions: ['camera'] });
  const p = await ctx.newPage();
  const errs = []; p.on('pageerror', e => errs.push(e.message)); p.on('console', m => m.type() === 'error' && errs.push(m.text()));
  const cal = JSON.parse(fs.readFileSync(__dirname + '/cal_' + V + '.json'));
  await p.goto('http://localhost:8765/');
  await p.evaluate(c => localStorage.setItem('cricket.camera.calibration.v1', JSON.stringify(c)), cal);
  const inputs = p.locator('.team-input'); await inputs.nth(0).fill('Sharks'); await inputs.nth(1).fill('Bullseyes');
  await p.click('#start');
  await p.click('#cam-btn');
  const t0 = Date.now();
  let lastToast = '', lastStatus = '';
  const log = [];
  while (Date.now() - t0 < 33000) {
    const [toast, status] = await p.evaluate(() => [document.getElementById('cam-toast-text').textContent, document.getElementById('cam-status').textContent]);
    if (toast !== lastToast) { log.push(((Date.now()-t0)/1000).toFixed(1) + 's TOAST ' + toast); lastToast = toast; }
    if (status !== lastStatus) { log.push(((Date.now()-t0)/1000).toFixed(1) + 's status ' + status); lastStatus = status; }
    if (Math.abs(Date.now() - t0 - 22000) < 150) await p.screenshot({ path: __dirname + '/cam_' + V + '.png' });
    await p.waitForTimeout(100);
  }
  fs.writeFileSync(__dirname + '/blobs.json', JSON.stringify(await p.evaluate(() => window.CricketCam.debug)));
  const st = await p.evaluate(() => JSON.parse(localStorage.getItem('cricket.state.v1')));
  console.log(log.join('\n'));
  for (const t of st.teams) console.log(t.name, JSON.stringify(t.marks));
  console.log('turn', st.teams[st.turn].name, 'darts', JSON.stringify(st.darts));
  console.log('errors', errs);
  await b.close();
})();

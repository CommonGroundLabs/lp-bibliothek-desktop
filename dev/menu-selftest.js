'use strict';
/* Automatik-Test der Menueleiste: klickt Eintraege wie ein Nutzer ueber Menu.getApplicationMenu()
   und prueft die Wirkung ueber die /api-Endpunkte und den Seitenzustand.
   Aufruf: LPB_DEV_SCRIPT=dev/menu-selftest.js npx electron . */
const { BrowserWindow } = require('electron');
const http = require('node:http');

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findItem(items, needle) {
  for (const item of items) {
    if (item.label && item.label.includes(needle)) return item;
    if (item.submenu && item.submenu.items) {
      const hit = findItem(item.submenu.items, needle);
      if (hit) return hit;
    }
  }
  return null;
}

module.exports = async function selftest({ app, Menu, backend, getWin }) {
  const results = [];
  const log = (line) => { results.push(line); console.log('[SELFTEST]', line); };
  const win = getWin();
  const js = (code) => win.webContents.executeJavaScript(code, true);
  const clickItem = (needle) => {
    const menu = Menu.getApplicationMenu();
    const item = findItem(menu.items, needle);
    if (!item) throw new Error(`Menueeintrag nicht gefunden: ${needle}`);
    if (typeof item.click !== 'function') throw new Error(`Kein Klick-Handler: ${needle}`);
    if (item.type === 'checkbox') {
      log(`  (Checkbox ${item.label}: vorher ${item.checked} – Electron schaltet beim Klick um)`);
    }
    item.click(item, win, {});
    log(`geklickt: ${needle}`);
  };

  try {
    await sleep(2500);

    // 1. Discogs-Zugang einrichten
    clickItem('Discogs-Zugang einrichten');
    await sleep(1200);
    const setup = await js(`(() => {
      const w = document.querySelector('#welcome');
      const f = document.querySelector('#wForm');
      return { open: w && !w.hidden, form: f && !f.hidden };
    })()`);
    log(`Discogs-Zugang: welcome=${setup.open} form=${setup.form}`);
    await js("document.querySelector('#welcome').hidden = true; document.body.classList.remove('welcome-open'); true");
    win.webContents.reload();
    await sleep(2500);

    // 2. Sammlung aktualisieren starten + abbrechen
    const before = await js("({ albums: app.albums ? app.albums.length : 0, title: document.title })");
    log(`Bibliothek geladen: ${before.albums} Alben · ${before.title}`);
    clickItem('Sammlung aktualisieren');
    log('  warte 4,5 s …');
    await sleep(4500);
    log('  lese Seitenzustand …');
    const started = await js(`(() => ({
      open: !document.querySelector('#welcome').hidden,
      progress: !document.querySelector('#wProgress').hidden,
      stage: document.querySelector('#wStage').textContent,
      count: document.querySelector('#wCount').textContent
    }))()`);
    log(`  Seite: ${JSON.stringify(started)}`);
    // Diagnose: Event-Loop-Verzoegerung und rohe HTTP-Anfrage, waehrend der Job laeuft
    const lag = await js(`(async () => {
      const t0 = performance.now();
      let n = 0;
      return await new Promise((res) => {
        const iv = setInterval(() => { n++; }, 100);
        setTimeout(() => { clearInterval(iv); res(Math.round(performance.now() - t0)); }, 600);
      });
    })()`).catch((e) => `js-fehler ${e.message}`);
    let loopLag = 0;
    {
      const t0 = Date.now();
      let ticks = 0;
      const timer = setInterval(() => { ticks++; }, 100);
      await sleep(600);
      clearInterval(timer);
      loopLag = { ticks, elapsed: Date.now() - t0 };
    }
    log(`  Diagnose: page-wait=${lag}ms loop=${JSON.stringify(loopLag)}`);
    const rawProbe = await new Promise((resolve) => {
      const req = http.get({ host: '127.0.0.1', port: backend.state.port, path: '/api/progress', timeout: 4000 }, (res) => {
        let b = ''; res.on('data', (c) => { b += c; });
        res.on('end', () => resolve({ status: res.statusCode, body: b.slice(0, 100) }));
      });
      req.on('timeout', () => { req.destroy(); resolve('RAW-TIMEOUT'); });
      req.on('error', (e) => resolve('RAW-ERR ' + e.message));
    });
    log(`  rohe Anfrage /api/progress: ${JSON.stringify(rawProbe)}`);
    let progress1 = null;
    try {
      progress1 = await backend.api('GET', '/api/progress', null, 6000);
    } catch (err) {
      log(`  /api/progress FEHLER: ${err.message} (Port ${backend.state.port})`);
    }
    log(`Sync gestartet: overlay=${started.open}/${started.progress} stage="${started.stage}" count="${started.count}" job=${progress1 && progress1.name} running=${progress1 && progress1.running}`);
    clickItem('Vorgang abbrechen');
    await sleep(3500);
    const progress2 = await backend.api('GET', '/api/progress', null, 6000);
    log(`Nach Abbruch: running=${progress2.running} exit=${progress2.exit}`);

    // 3. Aufs Handy (QR): schaltet Heimnetz frei und öffnet den QR-Dialog
    clickItem('Aufs Handy (QR-Code)');
    await sleep(7000);
    const lanInfo = await backend.api('GET', '/api/lan');
    const qr = await js(`(() => ({
      dialog: !document.querySelector('#phoneDlg').hidden,
      url: (document.querySelector('#qrAddr') || {}).textContent || '',
      hasSvg: !!(document.querySelector('#qrBox') && document.querySelector('#qrBox').querySelector('svg'))
    }))()`);
    log(`Heimnetz: state.lan=${backend.state.lan} api.lan=${lanInfo.lan} urls=${JSON.stringify(lanInfo.urls)} qrDlg=${qr.dialog} qrAddr="${qr.url}" qrSvg=${qr.hasSvg}`);
    await js("document.querySelector('#phoneDlg').hidden = true; true");

    // 4. Heimnetz wieder abschalten (Checkbox)
    clickItem('Im Heimnetz erreichbar');
    await sleep(5000);
    const lanInfo2 = await backend.api('GET', '/api/lan');
    log(`Heimnetz aus: state.lan=${backend.state.lan} api.lan=${lanInfo2.lan}`);

    // 5. Protokoll-Fenster
    clickItem('Protokoll anzeigen');
    await sleep(1800);
    const wins = BrowserWindow.getAllWindows().map((w) => w.getTitle());
    const logText = (await js("window.lpbLog ? 'preload' : 'seite'")).trim();
    log(`Fenster: ${JSON.stringify(wins)} (Seitenkontext: ${logText})`);
    const logWin = BrowserWindow.getAllWindows().find((w) => w.getTitle().startsWith('Protokoll'));
    if (logWin) {
      const text = await logWin.webContents.executeJavaScript('document.querySelector("#out").textContent');
      log(`Protokollinhalt beginnt: ${JSON.stringify(text.slice(0, 90))}`);
      logWin.close();
    }

    // 6. Zustand der Seite nach den Neustarts
    await sleep(1200);
    const after = await js("({ albums: app.albums ? app.albums.length : 0, title: document.title, err: (window.__errs || []).length })");
    log(`Seite danach: ${after.albums} Alben · ${after.title}`);
    log('SELFTEST OK');
  } catch (err) {
    log(`SELFTEST FEHLER: ${err && err.stack ? err.stack : err}`);
  } finally {
    console.log('[SELFTEST-ENDE]');
    setTimeout(() => app.quit(), 500);
  }
};

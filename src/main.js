'use strict';
/* Desktop-Programm "LP · Bibliothek": Electron-Fenster + deutscher Menueleiste.
   Der lokale Server (app_server.py) und alle Nebenprozesse (sync.py, update.py ...)
   laufen mit der mitgelieferten Python-Laufzeit, damit kein System-Python noetig ist. */
const { app, BrowserWindow, Menu, dialog, shell, ipcMain } = require('electron');
const path = require('node:path');
const fs = require('node:fs');
const { spawn } = require('node:child_process');
const backend = require('./backend');
const libraryCopy = require('./library-copy');

const ROOT = path.join(__dirname, '..');
const ASSET_ICON = path.join(ROOT, 'assets', 'icon.png');
const JOB_LABELS = {
  sync: 'Sammlung aktualisieren', previews: 'Vorschauen laden', trivia: 'Trivia laden',
  gaps: 'Lücken berechnen', demo: 'Demo-Daten erzeugen',
};

app.setName('LP Bibliothek');
if (process.env.LPB_USER_DATA) app.setPath('userData', path.resolve(process.env.LPB_USER_DATA));
if (process.platform === 'win32') app.setAppUserModelId('de.commongroundlabs.lpbibliothek');

let win = null;
let logWin = null;
let allowQuit = false;
let jobRunning = false;
let jobName = '';
let updateLog = '';

// ------------------------------------------------------------------ Hilfsmittel

function readVersion(dir) {
  try {
    return fs.readFileSync(path.join(dir, 'VERSION'), 'utf8').trim();
  } catch {
    return '?';
  }
}

function pageJs(code) {
  if (!win || win.isDestroyed()) return Promise.reject(new Error('Kein Fenster geöffnet.'));
  return win.webContents.executeJavaScript(code, true);
}

function showError(message, detail) {
  const opts = { type: 'error', title: 'LP · Bibliothek', message, detail: detail || undefined };
  if (win && !win.isDestroyed()) dialog.showMessageBox(win, opts);
  else dialog.showMessageBox(opts);
}

function appUrl() {
  return `http://127.0.0.1:${backend.state.port}/`;
}

// ------------------------------------------------------------------ Fenster

function createWindow() {
  win = new BrowserWindow({
    width: 1440,
    height: 900,
    minWidth: 900,
    minHeight: 620,
    backgroundColor: '#101012',
    title: 'LP · Bibliothek',
    icon: ASSET_ICON,
    show: false,
    webPreferences: { contextIsolation: true, nodeIntegration: false, spellcheck: false },
  });
  win.once('ready-to-show', () => win.show());
  win.on('closed', () => { win = null; });

  const origin = `http://127.0.0.1:${backend.state.port}`;
  win.webContents.setWindowOpenHandler(({ url }) => {
    if (/^https?:/i.test(url)) shell.openExternal(url);
    return { action: 'deny' };
  });
  win.webContents.on('will-navigate', (event, url) => {
    if (!url.startsWith(`http://127.0.0.1:${backend.state.port}`)) {
      event.preventDefault();
      if (/^https?:/i.test(url)) shell.openExternal(url);
    }
  });
  win.webContents.on('did-fail-load', () => {
    setTimeout(() => {
      if (win && !win.isDestroyed() && backend.state.port) win.loadURL(appUrl());
    }, 1000);
  });
  win.loadURL(`${origin}/`);
}

/** Seite neu laden (optional nach Server-Neustart mit neuem Port) und auf das Laden warten. */
function loadApp() {
  return new Promise((resolve) => {
    if (!win || win.isDestroyed()) return resolve();
    const done = () => { cleanup(); resolve(); };
    const cleanup = () => {
      win.removeListener('did-finish-load', done);
      win.removeListener('did-fail-load', done);
    };
    win.webContents.once('did-finish-load', done);
    win.webContents.once('did-fail-load', done);
    win.loadURL(appUrl());
  });
}

// ------------------------------------------------------------------ Menue-Aktionen

const JOB_JS = {
  sync: "startJob('api/sync', {}, 'Sammlung wird geladen …')",
  'sync-force': "startJob('api/sync', { force: true }, 'Sammlung wird komplett neu geladen …', 'Alle Details und Cover werden neu geprüft – das dauert bei großen Sammlungen länger.')",
  previews: "startJob('api/previews', {}, 'Vorschauen werden geladen …', 'Die Vorschauen kommen von Apple Music (iTunes). Der Fortschritt läuft live mit, Abbrechen ist jederzeit möglich.')",
  trivia: "startJob('api/trivia', {}, 'Trivia wird gesammelt …')",
  gaps: "startJob('api/gaps', {}, 'Lücken werden gesucht …')",
};

async function runJob(kind) {
  if (!win) return;
  if (kind === 'sync-force') {
    const res = await dialog.showMessageBox(win, {
      type: 'question', title: 'Sammlung komplett neu laden',
      message: 'Sammlung komplett neu laden?',
      detail: 'Alle Release-Details und Cover werden erneut von Discogs geholt (eine Anfrage pro Sekunde – bei großen Sammlungen dauert das lange).',
      buttons: ['Neu laden', 'Abbrechen'], defaultId: 1, cancelId: 1,
    });
    if (res.response !== 0) return;
  }
  win.show();
  win.focus();
  try {
    const viaUi = await pageJs(`(function () { if (typeof startJob === 'function') { ${JOB_JS[kind]}; return 'ui'; } return 'none'; })()`);
    if (viaUi === 'none') {
      const endpoints = { sync: '/api/sync', 'sync-force': '/api/sync', previews: '/api/previews', trivia: '/api/trivia', gaps: '/api/gaps' };
      await backend.api('POST', endpoints[kind], kind === 'sync-force' ? { force: true } : {});
      win.webContents.reload();
    }
  } catch (err) {
    showError('Vorgang konnte nicht gestartet werden', String(err.message || err));
  }
}

async function cancelJob() {
  try {
    await backend.api('POST', '/api/cancel', {}, 15000);
  } catch (err) {
    showError('Abbrechen fehlgeschlagen', String(err.message || err));
  }
}

async function openDiscogsSetup() {
  if (!win) return;
  win.show();
  win.focus();
  try {
    await pageJs(`(async () => {
      const st = await API.status();
      renderWelcome(st);
      const result = document.querySelector('#wResult');
      if (result && !result.hidden) {
        const change = document.querySelector('#wChange');
        if (change) change.click();
      } else {
        const user = document.querySelector('#wUser');
        if (user && !document.querySelector('#wForm').hidden) user.focus();
      }
      return true;
    })()`);
  } catch (err) {
    showError('Discogs-Zugang konnte nicht geöffnet werden', String(err.message || err));
  }
}

async function openSpotify() {
  if (!win) return;
  win.show();
  win.focus();
  try {
    await pageJs("(typeof openSpotify === 'function') ? (openSpotify(), true) : false");
  } catch (err) {
    showError('Spotify-Dialog konnte nicht geöffnet werden', String(err.message || err));
  }
}

async function phoneQr() {
  if (!win) return;
  win.show();
  win.focus();
  if (!backend.state.lan) {
    if (jobRunning) {
      const res = await dialog.showMessageBox(win, {
        type: 'question', title: 'Aufs Handy (QR)',
        message: 'Für den QR-Code muss der Server im Heimnetz erreichbar sein.',
        detail: `Dafür wird der lokale Server neu gestartet; der laufende Vorgang „${JOB_LABELS[jobName] || jobName}“ wird dabei abgebrochen.`,
        buttons: ['Heimnetz aktivieren', 'Abbrechen'], defaultId: 1, cancelId: 1,
      });
      if (res.response !== 0) return;
    }
    backend.setLan(true);
    try {
      await backend.restartServer();
    } catch (err) {
      showError('Server konnte nicht neu gestartet werden', String(err.message || err));
      buildMenu();
      return;
    }
    await loadApp();
    buildMenu();
  }
  // Nach dem Laden laeuft init() asynchron - openPhoneQr braucht nur das DOM.
  await new Promise((r) => setTimeout(r, 300));
  try {
    await pageJs("(typeof openPhoneQr === 'function') ? (openPhoneQr(), true) : false");
  } catch (err) {
    showError('QR-Fenster konnte nicht geöffnet werden', String(err.message || err));
  }
}

async function toggleLan(item) {
  const want = !!item.checked;
  if (want && jobRunning) {
    const res = await dialog.showMessageBox(win, {
      type: 'question', title: 'Im Heimnetz erreichbar',
      message: 'Der Server wird im Heimnetz erreichbar gemacht (Neustart).',
      detail: `Der laufende Vorgang „${JOB_LABELS[jobName] || jobName}“ wird dabei abgebrochen.`,
      buttons: ['Neu starten', 'Abbrechen'], defaultId: 1, cancelId: 1,
    });
    if (res.response !== 0) { buildMenu(); return; }
  }
  backend.setLan(want);
  try {
    await backend.restartServer();
  } catch (err) {
    showError('Server konnte nicht neu gestartet werden', String(err.message || err));
    return;
  }
  await loadApp();
  buildMenu();
}

// ------------------------------------------------------------------ Update (update.py)

function spawnPython(args, opts = {}) {
  return new Promise((resolve) => {
    const py = backend.state.python;
    if (!py) return resolve({ code: -1, out: 'Keine Python-Laufzeit gefunden.' });
    const proc = spawn(py.exe, [...py.prefix, '-u', ...args], {
      cwd: opts.cwd || backend.state.libraryDir,
      env: { ...process.env, PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8' },
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let out = '';
    let timer = null;
    if (opts.timeoutMs) timer = setTimeout(() => { try { proc.kill(); } catch { /* egal */ } }, opts.timeoutMs);
    const push = (chunk) => {
      const text = chunk.toString();
      out += text;
      if (opts.onLine) {
        text.split(/\r?\n/).forEach((line) => { if (line.trim()) opts.onLine(line); });
      }
    };
    proc.stdout.on('data', push);
    proc.stderr.on('data', push);
    proc.on('error', (err) => { if (timer) clearTimeout(timer); resolve({ code: -1, out: `${out}\n${err.message}` }); });
    proc.on('close', (code) => { if (timer) clearTimeout(timer); resolve({ code, out }); });
  });
}

async function checkUpdate() {
  if (!backend.state.python) {
    showError('Update nicht möglich', 'Keine Python-Laufzeit gefunden.');
    return;
  }
  const check = await spawnPython(['update.py', '--check'], { timeoutMs: 90000 });
  const out = (check.out || '').trim();
  if (check.code !== 0 || !/Neuere Version verfügbar|Bereits aktuell/.test(out)) {
    dialog.showMessageBox(win, {
      type: 'warning', title: 'Update', message: 'Update-Prüfung fehlgeschlagen',
      detail: out || `update.py endete mit Code ${check.code}.`,
    });
    buildMenu();
    return;
  }
  if (/Bereits aktuell/.test(out)) {
    dialog.showMessageBox(win, {
      type: 'info', title: 'Update', message: 'Die Bibliothek ist aktuell.',
      detail: out,
    });
    return;
  }
  const ask = await dialog.showMessageBox(win, {
    type: 'info', title: 'Update',
    message: 'Eine neuere Version der Bibliothek ist verfügbar.',
    detail: `${out}\n\nSammlung, Cover, Vorschauen und Zugangsdaten bleiben unverändert.`,
    buttons: ['Jetzt aktualisieren', 'Später'], defaultId: 0, cancelId: 1,
  });
  if (ask.response !== 0) return;

  updateLog = `Update ${new Date().toLocaleString('de-DE')}\n`;
  showLogWindow();
  const run = await spawnPython(['update.py'], { onLine: (line) => { updateLog += `${line}\n`; } });
  updateLog += `\n[Ende: Code ${run.code}]\n`;

  if (run.code !== 0) {
    dialog.showMessageBox(win, {
      type: 'error', title: 'Update', message: 'Update fehlgeschlagen',
      detail: (run.out || '').trim().slice(-2000) || `Code ${run.code}`,
    });
    return;
  }
  await dialog.showMessageBox(win, {
    type: 'info', title: 'Update', message: 'Update installiert.',
    detail: 'Die Bibliothek wird jetzt neu geladen.',
  });
  try {
    await backend.restartServer();
  } catch (err) {
    showError('Neustart nach dem Update fehlgeschlagen', String(err.message || err));
    return;
  }
  await loadApp();
  buildMenu();
}

// ------------------------------------------------------------------ Bibliotheksordner

async function chooseLibrary() {
  const res = await dialog.showOpenDialog(win, {
    title: 'Bibliotheksordner wählen (enthält app_server.py und web/)',
    properties: ['openDirectory'],
    defaultPath: backend.state.libraryDir,
  });
  if (res.canceled || !res.filePaths[0]) return;
  const dir = res.filePaths[0];
  if (!backend.isValidLibrary(dir)) {
    dialog.showMessageBox(win, {
      type: 'warning', title: 'Kein Bibliotheksordner',
      message: 'In diesem Ordner fehlen app_server.py und/oder web/.',
      detail: dir,
    });
    return;
  }
  if (jobRunning) await backend.api('POST', '/api/cancel', {}, 15000).catch(() => {});
  backend.setLibraryPath(dir);
  try {
    await backend.restartServer();
  } catch (err) {
    showError('Server konnte nicht neu gestartet werden', String(err.message || err));
    return;
  }
  await loadApp();
  buildMenu();
}

async function importCollection() {
  const res = await dialog.showOpenDialog(win, {
    title: 'Bestehende LP-Bibliothek wählen (Ordner mit app_server.py und web/collection.json)',
    properties: ['openDirectory'],
  });
  if (res.canceled || !res.filePaths[0]) return;
  const src = res.filePaths[0];
  if (!libraryCopy.isSourceLibrary(src)) {
    dialog.showMessageBox(win, {
      type: 'warning', title: 'Keine Sammlung gefunden',
      message: 'In diesem Ordner fehlt web/collection.json (oder app_server.py).',
      detail: src,
    });
    return;
  }
  const target = backend.state.libraryDir;
  if (path.resolve(src) === path.resolve(target)) {
    dialog.showMessageBox(win, { type: 'info', title: 'Sammlung übernehmen', message: 'Das ist bereits der aktive Bibliotheksordner.' });
    return;
  }
  const ask = await dialog.showMessageBox(win, {
    type: 'question', title: 'Sammlung übernehmen',
    message: 'Sammlung in den Bibliotheksordner übernehmen?',
    detail: `Quelle:\n${src}\n\nZiel:\n${target}\n\nKopiert werden Sammlung, Cover, Vorschauen, Trivia, Lücken und der Discogs-Zugang (.env). Vorhandene Dateien im Ziel werden überschrieben.`,
    buttons: ['Übernehmen', 'Abbrechen'], defaultId: 1, cancelId: 1,
  });
  if (ask.response !== 0) return;

  if (jobRunning) await backend.api('POST', '/api/cancel', {}, 15000).catch(() => {});
  let copied = [];
  try {
    copied = libraryCopy.importCollectionData(src, target);
  } catch (err) {
    showError('Übernehmen fehlgeschlagen', String(err.message || err));
    return;
  }
  try {
    await backend.restartServer();
  } catch (err) {
    showError('Server konnte nicht neu gestartet werden', String(err.message || err));
    return;
  }
  await loadApp();
  buildMenu();
  dialog.showMessageBox(win, {
    type: 'info', title: 'Sammlung übernommen',
    message: 'Die Sammlung wurde übernommen.',
    detail: `${copied.join(', ')}\n\nkopiert nach\n${target}`,
  });
}

// ------------------------------------------------------------------ Protokoll-Fenster

function showLogWindow() {
  if (logWin && !logWin.isDestroyed()) {
    logWin.show();
    logWin.focus();
    return logWin;
  }
  logWin = new BrowserWindow({
    width: 880,
    height: 560,
    minWidth: 520,
    minHeight: 320,
    title: 'Protokoll · LP Bibliothek',
    backgroundColor: '#121216',
    icon: ASSET_ICON,
    webPreferences: {
      preload: path.join(__dirname, 'log-preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
    },
  });
  logWin.setMenuBarVisibility(false);
  logWin.loadFile(path.join(__dirname, 'log.html'));
  logWin.on('closed', () => { logWin = null; });
  return logWin;
}

ipcMain.handle('log-text', () => {
  const parts = [];
  if (updateLog) parts.push(`── Update ──\n${updateLog}`);
  parts.push(`── Server ──\n${backend.getLogTail(300)}`);
  parts.push(`── Bibliotheksordner ──\n${backend.state.libraryDir}`);
  return parts.join('\n\n');
});

// ------------------------------------------------------------------ Ueber

async function showAbout() {
  const st = await backend.api('GET', '/api/status').catch(() => ({}));
  const py = backend.state.python || {};
  const detail = [
    `Programm: ${readVersion(ROOT)} (Desktop)`,
    `Seite und Skripte: ${readVersion(backend.state.libraryDir)}`,
    `Python: ${py.version || '?'} (${py.label || '?'}${py.pillow === false ? ', Pillow fehlt' : ''})`,
    `Sammlung: ${st.count ?? '?'} Alben${st.user ? ` · ${st.user}` : ''}${st.demo ? ' (Demo)' : ''}`,
    `Netzwerk: ${backend.state.lan ? 'im Heimnetz erreichbar' : 'nur lokal (127.0.0.1)'}`,
    `Bibliotheksordner: ${backend.state.libraryDir}`,
    `Electron ${process.versions.electron} · Chromium ${process.versions.chrome} · Node ${process.versions.node}`,
  ].join('\n');
  dialog.showMessageBox(win, { type: 'info', title: 'Über LP · Bibliothek', message: 'LP · Bibliothek', detail, buttons: ['OK'] });
}

// ------------------------------------------------------------------ Menueleiste

function buildMenu() {
  const jobLabel = JOB_LABELS[jobName] || jobName;
  const template = [
    {
      label: 'Datei',
      submenu: [
        { label: 'Neu laden', accelerator: 'CmdOrCtrl+R', click: () => { if (win) win.webContents.reload(); } },
        { label: 'Bibliotheksordner öffnen', click: () => shell.openPath(backend.state.libraryDir) },
        { label: 'Protokoll anzeigen', click: showLogWindow },
        { type: 'separator' },
        { label: 'Beenden', role: 'quit' },
      ],
    },
    {
      label: 'Bearbeiten',
      submenu: [
        { label: 'Rückgängig', role: 'undo' },
        { label: 'Wiederholen', role: 'redo' },
        { type: 'separator' },
        { label: 'Ausschneiden', role: 'cut' },
        { label: 'Kopieren', role: 'copy' },
        { label: 'Einfügen', role: 'paste' },
        { label: 'Alles auswählen', role: 'selectAll' },
      ],
    },
    {
      label: 'Ansicht',
      submenu: [
        { label: 'Vollbild', role: 'togglefullscreen' },
        { type: 'separator' },
        { label: 'Vergrößern', role: 'zoomin' },
        { label: 'Verkleinern', role: 'zoomout' },
        { label: 'Originalgröße', role: 'resetzoom' },
        { type: 'separator' },
        { label: 'Entwicklerwerkzeuge', role: 'toggleDevTools' },
      ],
    },
    {
      label: 'Synchronisation',
      submenu: [
        { label: 'Sammlung aktualisieren', click: () => runJob('sync') },
        { label: 'Sammlung komplett neu laden …', click: () => runJob('sync-force') },
        { type: 'separator' },
        { label: 'Vorschauen laden (iTunes)', click: () => runJob('previews') },
        { label: 'Trivia laden (Wikipedia)', click: () => runJob('trivia') },
        { label: 'Lücken berechnen', click: () => runJob('gaps') },
        { type: 'separator' },
        {
          label: jobRunning ? `Vorgang abbrechen (${jobLabel})` : 'Laufenden Vorgang abbrechen',
          enabled: jobRunning,
          click: cancelJob,
        },
      ],
    },
    {
      label: 'Einstellungen',
      submenu: [
        { label: 'Discogs-Zugang einrichten …', click: openDiscogsSetup },
        { label: 'Spotify …', click: openSpotify },
        { type: 'separator' },
        { label: 'Aufs Handy (QR-Code) …', click: phoneQr },
        { label: 'Im Heimnetz erreichbar (für Handy-App)', type: 'checkbox', checked: backend.state.lan, click: toggleLan },
        { type: 'separator' },
        { label: 'Update prüfen und installieren …', click: checkUpdate },
        { type: 'separator' },
        { label: 'Bibliotheksordner wählen …', click: chooseLibrary },
        { label: 'Bestehende Sammlung übernehmen …', click: importCollection },
      ],
    },
    {
      label: 'Hilfe',
      submenu: [
        { label: 'README öffnen', click: () => shell.openPath(path.join(backend.state.libraryDir, 'README.md')) },
        { type: 'separator' },
        { label: 'Über LP · Bibliothek', click: showAbout },
      ],
    },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ------------------------------------------------------------------ Aufgaben-Fortschritt

function startJobPolling() {
  setInterval(async () => {
    if (!backend.state.port) return;
    let p;
    try {
      p = await backend.api('GET', '/api/progress', null, 3000);
    } catch {
      return;
    }
    const running = !!(p && p.running);
    if (win && !win.isDestroyed()) {
      try {
        if (running && p.total) win.setProgressBar(Math.max(0.01, Math.min(1, p.percent / 100)));
        else win.setProgressBar(-1);
      } catch { /* Fortschrittsanzeige ist nur Beiwerk */ }
    }
    const changed = running !== jobRunning || (running && (p.name || '') !== jobName);
    if (changed) {
      jobRunning = running;
      jobName = running ? (p.name || '') : '';
      buildMenu();
    }
  }, 1200);
}

// ------------------------------------------------------------------ Start und Ende

async function boot() {
  try {
    backend.prepareLibrary();
  } catch (err) {
    dialog.showErrorBox('LP · Bibliothek', String(err.message || err));
    app.exit(1);
    return;
  }
  backend.state.python = backend.findPython();
  try {
    await backend.startServer();
  } catch (err) {
    dialog.showErrorBox('Server konnte nicht starten', String(err.message || err));
    app.exit(1);
    return;
  }
  createWindow();
  buildMenu();
  startJobPolling();
  // Entwicklerhaken: LPB_DEV_SCRIPT=<js-Datei> wird nach dem Start geladen (Automatik-Tests).
  if (process.env.LPB_DEV_SCRIPT) {
    try {
      const hook = require(path.resolve(process.env.LPB_DEV_SCRIPT));
      if (typeof hook === 'function') hook({ app, Menu, backend, getWin: () => win });
    } catch (err) {
      console.error('LPB_DEV_SCRIPT:', err);
    }
  }
}

const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (win) {
      if (win.isMinimized()) win.restore();
      win.show();
      win.focus();
    }
  });
  app.whenReady().then(boot);
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0 && backend.state.port) createWindow();
  });
  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
  app.on('before-quit', (event) => {
    if (allowQuit) return;
    event.preventDefault();
    (async () => {
      let running = false;
      try {
        if (backend.state.port) {
          const p = await backend.api('GET', '/api/progress', null, 2000);
          running = !!(p && p.running);
        }
      } catch { /* egal */ }
      if (running) {
        const res = await dialog.showMessageBox({
          type: 'question', title: 'Beenden',
          message: `Der Vorgang „${JOB_LABELS[jobName] || jobName}“ läuft noch.`,
          detail: 'Beenden bricht ihn ab. Bereits geladene Alben bleiben erhalten – beim nächsten Start geht es dort weiter.',
          buttons: ['Trotzdem beenden', 'Weiter laufen lassen'], defaultId: 1, cancelId: 1,
        });
        if (res.response !== 0) return;
        await backend.api('POST', '/api/cancel', {}, 15000).catch(() => {});
      }
      await backend.stopServer();
      allowQuit = true;
      app.quit();
    })();
  });
}

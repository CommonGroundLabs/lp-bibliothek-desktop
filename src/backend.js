'use strict';
/* Backend fuer die Desktop-App: Bibliotheksordner, Python-Laufzeit, lokaler
   Server (app_server.py) und die kleinen Helfer fuer die /api-Endpunkte. */
const path = require('node:path');
const fs = require('node:fs');
const net = require('node:net');
const http = require('node:http');
const { spawn, spawnSync } = require('node:child_process');
const { app } = require('electron');

const state = {
  libraryDir: '',
  python: null,
  server: null,
  port: 0,
  lan: false,
  logFile: '',
  starting: false,
  pythonVersion: '',
};

// ------------------------------------------------------------------ Konfiguration

function userDataDir() {
  return app.getPath('userData');
}

function configPath() {
  return path.join(userDataDir(), 'config.json');
}

function loadConfig() {
  try {
    return JSON.parse(fs.readFileSync(configPath(), 'utf8'));
  } catch {
    return {};
  }
}

function saveConfig(patch) {
  const cfg = { ...loadConfig(), ...patch };
  fs.mkdirSync(userDataDir(), { recursive: true });
  fs.writeFileSync(configPath(), JSON.stringify(cfg, null, 2), 'utf8');
  return cfg;
}

// ------------------------------------------------------------------ Bibliotheksordner

function isValidLibrary(dir) {
  return !!dir && fs.existsSync(path.join(dir, 'app_server.py')) && fs.existsSync(path.join(dir, 'web'));
}

function seedDir() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'lp-bibliothek')
    : path.join(__dirname, '..', 'build', 'seed');
}

function resolveLibraryDir() {
  const cfg = loadConfig();
  if (process.env.LPB_LIBRARY) return path.resolve(process.env.LPB_LIBRARY);
  if (cfg.libraryPath) return cfg.libraryPath;
  if (!app.isPackaged) return path.join(__dirname, '..', 'lp-bibliothek');
  return path.join(userDataDir(), 'bibliothek');
}

/** Bibliotheksordner festlegen; im ausgelieferten Programm beim Erststart aus dem Startbestand kopieren. */
function prepareLibrary() {
  let dir = resolveLibraryDir();
  const cfg = loadConfig();
  if (!isValidLibrary(dir)) {
    const isDefault = !process.env.LPB_LIBRARY && !cfg.libraryPath;
    if (!isDefault) throw new Error(`Im Bibliotheksordner fehlt app_server.py oder web/:\n${dir}`);
    const seed = seedDir();
    if (!fs.existsSync(seed)) throw new Error(`Der Startbestand fehlt:\n${seed}`);
    fs.mkdirSync(path.dirname(dir), { recursive: true });
    fs.cpSync(seed, dir, { recursive: true });
  }
  state.libraryDir = dir;
  state.lan = !!cfg.lan;
  return dir;
}

function setLibraryPath(dir) {
  saveConfig({ libraryPath: dir });
  state.libraryDir = dir;
}

function setLan(value) {
  state.lan = !!value;
  saveConfig({ lan: state.lan });
}

// ------------------------------------------------------------------ Python-Laufzeit

function probeVersion(exe, prefix) {
  const res = spawnSync(exe, [...prefix, '-c', 'import sys;print("%d.%d.%d"%sys.version_info[:3])'], {
    encoding: 'utf8', windowsHide: true, timeout: 15000,
  });
  return res.status === 0 ? (res.stdout || '').trim() : '';
}

function pythonArch() {
  return process.arch === 'arm64' ? 'arm64' : 'amd64';
}

function bundledPythonPath() {
  return app.isPackaged
    ? path.join(process.resourcesPath, 'python', 'python.exe')
    : path.join(__dirname, '..', 'build', `python-${pythonArch()}`, 'python.exe');
}

/** Gebündelte Laufzeit bevorzugen, sonst System-Python (dann muss Pillow installiert sein). */
function findPython() {
  const bundled = bundledPythonPath();
  if (fs.existsSync(bundled)) {
    const version = probeVersion(bundled, []);
    if (version) return { exe: bundled, prefix: [], label: 'gebündelt', version, pillow: true };
  }
  for (const [exe, prefix] of [['py', ['-3']], ['python', []], ['python3', []]]) {
    const version = probeVersion(exe, prefix);
    if (!version) continue;
    const pil = spawnSync(exe, [...prefix, '-c', 'import PIL;print(PIL.__version__)'], {
      encoding: 'utf8', windowsHide: true, timeout: 15000,
    });
    return { exe, prefix, label: 'System-Python', version, pillow: pil.status === 0, pillowVersion: (pil.stdout || '').trim() };
  }
  return null;
}

// ------------------------------------------------------------------ HTTP-Helfer

function api(method, apiPath, body, timeoutMs = 10000) {
  return new Promise((resolve, reject) => {
    if (!state.port) return reject(new Error('Der lokale Server läuft nicht.'));
    const data = body !== undefined && body !== null ? Buffer.from(JSON.stringify(body)) : null;
    const headers = data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {};
    const req = http.request({
      host: '127.0.0.1', port: state.port, path: apiPath, method, timeout: timeoutMs, headers,
      agent: false,   // eigene Verbindung je Aufruf: der Python-Server spricht HTTP/1.0 und schliesst danach
    }, (res) => {
      let buf = '';
      res.setEncoding('utf8');
      res.on('data', (chunk) => { buf += chunk; });
      res.on('end', () => {
        let json = {};
        try { json = JSON.parse(buf); } catch { /* keine JSON-Antwort */ }
        if (res.statusCode >= 400) {
          const err = new Error(json.error || `HTTP ${res.statusCode}`);
          err.status = res.statusCode;
          return reject(err);
        }
        resolve(json);
      });
    });
    req.on('timeout', () => req.destroy(new Error('Zeitüberschreitung')));
    req.on('error', reject);
    if (data) req.write(data);
    req.end();
  });
}

// ------------------------------------------------------------------ Server-Prozess

function portInUse(port) {
  return new Promise((resolve) => {
    const sock = net.connect({ host: '127.0.0.1', port });
    const done = (inUse) => { sock.destroy(); resolve(inUse); };
    sock.setTimeout(700);
    sock.once('connect', () => done(true));
    sock.once('timeout', () => done(false));
    sock.once('error', () => done(false));
  });
}

async function portFree(port) {
  // Auf Windows bindet ein zweiter Server still denselben Port (SO_REUSEADDR),
  // deshalb zuerst fragen, ob dort schon jemand antwortet.
  if (await portInUse(port)) return false;
  return new Promise((resolve) => {
    const probe = net.createServer();
    probe.once('error', () => resolve(false));
    probe.once('listening', () => probe.close(() => resolve(true)));
    probe.listen(port, '127.0.0.1');
  });
}

/** Die Embeddable-Distribution hat eine isolierte pythonXX._pth: ohne Eintrag fehlt der
    Bibliotheksordner in sys.path und `import spotify` in app_server.py scheitert.
    Deshalb den Ordner dort eintragen (und in allen Kindprozessen verfuegbar machen). */
function ensurePth(libraryDir) {
  if (!state.python || state.python.label !== 'gebündelt') return;
  const pyDir = path.dirname(state.python.exe);
  let entries;
  try {
    entries = fs.readdirSync(pyDir).filter((n) => /^python\d+\._pth$/i.test(n));
  } catch {
    return;
  }
  for (const name of entries) {
    const file = path.join(pyDir, name);
    let raw;
    try {
      raw = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    const want = path.resolve(libraryDir);
    const lines = raw.split(/\r?\n/);
    const present = lines.some((l) => {
      const t = l.trim();
      return t && !t.startsWith('#') && path.resolve(pyDir, t).toLowerCase() === want.toLowerCase();
    });
    if (present) continue;
    fs.writeFileSync(file, `${raw.replace(/\s*$/, '')}\n${want}\n`, 'utf8');
  }
}

async function pickPort(preferred = 8765, span = 40) {
  for (let p = preferred; p < preferred + span; p++) {
    if (await portFree(p)) return p;
  }
  return new Promise((resolve, reject) => {
    const probe = net.createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address();
      probe.close(() => resolve(port));
    });
  });
}

function getLogTail(lines = 200) {
  try {
    const text = fs.readFileSync(state.logFile, 'utf8');
    return text.split(/\r?\n/).slice(-lines).join('\n');
  } catch {
    return '';
  }
}

function waitForServer(port, timeoutMs) {
  const started = Date.now();
  return new Promise((resolve, reject) => {
    const attempt = () => {
      if (state.server && state.server.exitCode !== null) {
        return reject(new Error(`Der Server hat sich beendet (Code ${state.server.exitCode}).`));
      }
      if (Date.now() - started > timeoutMs) {
        return reject(new Error('Der Server meldet sich nicht (Zeitüberschreitung).'));
      }
      const req = http.get({ host: '127.0.0.1', port, path: '/api/status', timeout: 2000 }, (res) => {
        res.resume();
        if (res.statusCode === 200) return resolve();
        setTimeout(attempt, 250);
      });
      req.on('timeout', () => { req.destroy(); setTimeout(attempt, 250); });
      req.on('error', () => setTimeout(attempt, 250));
    };
    attempt();
  });
}

async function startServer() {
  if (state.starting) throw new Error('Der Server startet bereits.');
  state.starting = true;
  try {
    await stopServer();
    if (!state.python) state.python = findPython();
    if (!state.python) {
      throw new Error('Keine Python-Laufzeit gefunden (weder gebündelt noch als System-Python).');
    }
    ensurePth(state.libraryDir);
    state.port = await pickPort(8765);
    state.logFile = path.join(userDataDir(), 'server-desktop.log');
    fs.mkdirSync(userDataDir(), { recursive: true });
    const out = fs.openSync(state.logFile, 'w');
    const args = [
      ...state.python.prefix, '-u',
      path.join(state.libraryDir, 'app_server.py'),
      '--port', String(state.port),
      '--no-open',
    ];
    if (state.lan) args.push('--lan');
    const env = { ...process.env, PYTHONUNBUFFERED: '1', PYTHONIOENCODING: 'utf-8', LPB_PORT: String(state.port) };
    state.server = spawn(state.python.exe, args, {
      cwd: state.libraryDir, env, windowsHide: true, stdio: ['ignore', out, out],
    });
    state.server.on('exit', () => { /* Absichtlich leer: waitForServer prueft exitCode. */ });
    await waitForServer(state.port, 40000);
  } catch (err) {
    const tail = getLogTail(12);
    await stopServer();
    throw new Error(tail ? `${err.message}\n\n${tail}` : err.message);
  } finally {
    state.starting = false;
  }
}

async function stopServer() {
  const srv = state.server;
  state.server = null;
  if (!srv) {
    state.port = 0;
    return;
  }
  if (srv.exitCode === null) {
    if (process.platform === 'win32' && srv.pid) {
      // Ganzen Prozessbaum beenden: sonst laufen Kind-Jobs (sync.py & Co.) als Waisen weiter.
      spawnSync('taskkill', ['/pid', String(srv.pid), '/T', '/F'], { windowsHide: true, timeout: 10000 });
    } else {
      try { srv.kill(); } catch { /* schon weg */ }
    }
    await new Promise((resolve) => {
      if (srv.exitCode !== null) return resolve();
      const timer = setTimeout(() => { try { srv.kill('SIGKILL'); } catch { /* egal */ } resolve(); }, 3000);
      srv.once('exit', () => { clearTimeout(timer); resolve(); });
    });
  }
  state.port = 0;
}

/** Server neu starten; laeuft ein Vorgang, wird er vorher sauber abgebrochen. */
async function restartServer() {
  try {
    if (state.port) {
      const p = await api('GET', '/api/progress', null, 3000);
      if (p && p.running) await api('POST', '/api/cancel', {}, 15000);
    }
  } catch { /* Server nicht erreichbar - dann einfach neu starten */ }
  await stopServer();
  await startServer();
}

module.exports = {
  state,
  loadConfig,
  saveConfig,
  userDataDir,
  isValidLibrary,
  prepareLibrary,
  setLibraryPath,
  setLan,
  findPython,
  api,
  startServer,
  stopServer,
  restartServer,
  getLogTail,
};

'use strict';
/* Kopiert Sammlungsdaten aus einer bestehenden LP-Bibliothek in den aktiven
   Bibliotheksordner (nur Daten und Zugang, niemals Code). Ohne Electron-Abhaengigkeit,
   damit sich der Kopiervorgang auch einzeln pruefen laesst. */
const fs = require('node:fs');
const path = require('node:path');

// Sammlungsdaten und lokale Zustaende. Der Code (.py/.js/.html) wird nicht kopiert.
const DATA_FILES = [
  'web/collection.json',
  'web/previews.json',
  'web/trivia.json',
  'web/trivia_cache.json',
  'web/gaps.json',
  'web/gaps_cache.json',
  '.env',
];
const DATA_DIRS = ['web/covers'];

function isSourceLibrary(dir) {
  return !!dir
    && fs.existsSync(path.join(dir, 'app_server.py'))
    && fs.existsSync(path.join(dir, 'web', 'collection.json'));
}

function importCollectionData(src, target) {
  if (!isSourceLibrary(src)) throw new Error('Quelle enthält keine web/collection.json.');
  if (path.resolve(src) === path.resolve(target)) throw new Error('Quelle und Ziel sind derselbe Ordner.');
  const copied = [];
  for (const rel of DATA_FILES) {
    const from = path.join(src, ...rel.split('/'));
    if (!fs.existsSync(from)) continue;
    const to = path.join(target, ...rel.split('/'));
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
    copied.push(rel);
  }
  for (const rel of DATA_DIRS) {
    const from = path.join(src, ...rel.split('/'));
    if (!fs.existsSync(from)) continue;
    const to = path.join(target, ...rel.split('/'));
    fs.cpSync(from, to, { recursive: true, force: true });
    copied.push(`${rel}/`);
  }
  return copied;
}

module.exports = { DATA_FILES, DATA_DIRS, isSourceLibrary, importCollectionData };

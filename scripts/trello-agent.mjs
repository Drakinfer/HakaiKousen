// HakaiKousen — étape 6 : moniteur Trello en lecture seule.
// Node.js 18+ ; Windows et les fichiers locaux créés aux étapes précédentes.
// Aucune écriture Trello, aucun appel à Codex, aucune commande Git ou Prisma.

import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { setTimeout as sleep } from 'node:timers/promises';
import assert from 'node:assert/strict';

const BOARD_ID = '6897e4950e0e63645805995d';
const READY_ID = '6b25b3e4410c92132a5ebb45';
const API = 'https://api.trello.com';
const POLL_MS = 60_000;
const ID = /^[0-9a-f]{24}$/i;

function validateConfig(config) {
  if (
    config?.boardId !== BOARD_ID ||
    !Array.isArray(config.lists) ||
    config.lists.filter((list) => list?.id === READY_ID).length !== 1
  ) {
    throw new Error('Configuration incorrecte : tableau Hakai Kousen ou liste Prêt IA non reconnu.');
  }
  return { boardId: BOARD_ID, readyId: READY_ID };
}

function loadConfig() {
  const local = process.env.LOCALAPPDATA;
  if (!local) throw new Error('LOCALAPPDATA introuvable. Exécuter depuis Windows.');
  const file = join(local, 'HakaiKousenAgent', 'trello-board.json');
  let config;
  try {
    config = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''));
  } catch {
    throw new Error('Impossible de lire trello-board.json. Vérifier la configuration locale.');
  }
  return validateConfig(config);
}

function loadCredentials() {
  // Le secret est récupéré via un canal stdout capturé en mémoire.
  // Aucun secret dans les arguments, dans le dépôt ou dans les logs.
  const powershell = join(process.env.SystemRoot || 'C:\\Windows',
    'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
  const command = [
    "$ErrorActionPreference = 'Stop'",
    '[Console]::OutputEncoding = [System.Text.Encoding]::UTF8',
    '$path = Join-Path $env:LOCALAPPDATA "HakaiKousenAgent\\trello.xml"',
    '$cred = Import-Clixml -LiteralPath $path',
    'if ($cred -isnot [System.Management.Automation.PSCredential]) { throw "Invalid credential" }',
    '@{key=$cred.UserName;token=$cred.GetNetworkCredential().Password} | ConvertTo-Json -Compress'
  ].join('; ');
  let auth;
  try {
    const raw = execFileSync(powershell,
      ['-NoLogo', '-NoProfile', '-NonInteractive', '-Command', command],
      { encoding: 'utf8', windowsHide: true, timeout: 15_000, stdio: ['ignore', 'pipe', 'pipe'] });
    auth = JSON.parse(raw.trim());
  } catch {
    // Ne jamais afficher les sorties du sous-processus : elles peuvent contenir le secret.
    throw new Error('Impossible de déchiffrer trello.xml. Utiliser le compte Windows ayant créé le fichier.');
  }
  return makeAuthorization(auth);
}

function makeAuthorization(auth) {
  const key = typeof auth?.key === 'string' ? auth.key.trim() : '';
  const token = typeof auth?.token === 'string' ? auth.token.trim() : '';
  if (!key || !token || !/^[a-zA-Z0-9._~-]+$/.test(key) ||
      !/^[a-zA-Z0-9._~-]+$/.test(token)) {
    throw new Error('Identifiants Trello invalides dans la configuration locale.');
  }
  return `OAuth oauth_consumer_key="${key}", oauth_token="${token}"`;
}

function createTrelloReader(config, authorization, fetcher = globalThis.fetch) {
  async function get(path) {
    // Liste stricte des deux seules routes autorisées.
    const listPath = `/1/lists/${config.readyId}`;
    const cardPath = `${listPath}/cards`;
    if (path !== listPath && path !== cardPath) throw new Error('Route Trello non autorisée.');
    let response;
    try {
      response = await fetcher(new URL(path, API), {
        method: 'GET',
        headers: { Authorization: authorization, Accept: 'application/json' },
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
      });
    } catch {
      throw new Error('Connexion Trello impossible ou délai dépassé.');
    }
    if (!response.ok) {
      // Ne pas afficher la réponse brute, les URL de requête ou les en-têtes.
      if (response.status === 401 || response.status === 403) {
        throw new Error(`Accès Trello refusé (HTTP ${response.status}). Vérifier le token et ses permissions.`);
      }
      if (response.status === 429) throw new Error('Limite API Trello atteinte (HTTP 429).');
      throw new Error(`Erreur Trello HTTP ${response.status}.`);
    }
    try {
      return await response.json();
    } catch {
      throw new Error('Réponse JSON Trello incorrecte.');
    }
  }

  return async function readQueue() {
    const list = await get(`/1/lists/${config.readyId}`);
    if (list?.id !== config.readyId || list.idBoard !== config.boardId || list.closed !== false) {
      throw new Error('La liste Prêt IA est fermée, déplacée ou ne correspond plus au tableau autorisé.');
    }
    const cards = await get(`/1/lists/${config.readyId}/cards`);
    return filterQueue(cards, config);
  };
}

function filterQueue(cards, config) {
  if (!Array.isArray(cards)) throw new Error('Liste de cartes Trello incorrecte.');
  const queue = [];
  for (const card of cards) {
    if (!card || card.idBoard !== config.boardId || card.idList !== config.readyId) {
      throw new Error('Une carte ne correspond pas au tableau et à la liste autorisés.');
    }
    if (card.closed === true || card.isTemplate === true || card.cover?.isTemplate === true) continue;
    if (typeof card.name === 'string' &&
        card.name.trim().toLocaleLowerCase('fr') === 'modèle de tâche ia') continue;
    if (card.closed !== false || !ID.test(card.id) || typeof card.name !== 'string' ||
        !Number.isFinite(card.pos)) throw new Error('Carte Trello : champs obligatoires incorrects.');
    queue.push({
      id: card.id,
      // Le nom n'est jamais exécuté comme commande ou transmis à Codex.
      name: card.name.replace(/[\x00-\x1f\x7f-\x9f]/g, ' ').trim(),
      pos: card.pos
    });
  }
  return queue.sort((a, b) => a.pos - b.pos || a.id.localeCompare(b.id));
}

function showQueue(queue) {
  console.log(`[${new Date().toLocaleTimeString('fr-FR')}] Prêt IA : ${queue.length} ticket(s).`);
  if (!queue.length) {
    console.log('  Aucun ticket prêt.');
    return;
  }
  queue.forEach((card, i) => console.log(`  ${i + 1}. ${card.name} [${card.id}]`));
  console.log('  Simulation : aucun lancement de Codex et aucune carte déplacée.');
}

async function selfTest() {
  const config = validateConfig({ boardId: BOARD_ID, lists: [{ id: READY_ID }] });
  assert.throws(() => validateConfig({ boardId: 'other', lists: [{ id: READY_ID }] }), /Configuration incorrecte/);
  const a = { id: 'a'.repeat(24), idBoard: BOARD_ID, idList: READY_ID, closed: false, pos: 20, name: 'Ticket A' };
  const b = { ...a, id: 'b'.repeat(24), name: 'Ticket B', pos: 10 };
  const template = { ...a, id: 'c'.repeat(24), isTemplate: true };
  const namedTemplate = { ...a, id: 'd'.repeat(24), name: 'Modèle de tâche IA' };
  const archived = { ...a, id: 'e'.repeat(24), closed: true };
  assert.deepEqual(filterQueue([a, b, template, namedTemplate, archived], config).map((x) => x.id), [b.id, a.id]);
  assert.deepEqual(filterQueue([], config), []);
  assert.throws(() => filterQueue([{ ...a, idBoard: 'other' }], config), /ne correspond pas/);
  assert.throws(() => makeAuthorization({key:'bad"key', token:'fake'}), /Identifiants/);

  const fakeAuth = makeAuthorization({ key: 'fake-key', token: 'fake-token' });
  const calls = [];
  const read = createTrelloReader(config, fakeAuth, async (url, opts) => {
    calls.push(url.pathname);
    assert.equal(url.origin, API);
    assert.equal(opts.method, 'GET');
    assert.equal(opts.headers.Authorization, fakeAuth);
    assert.equal(opts.redirect, 'error');
    return { ok: true, json: async () => url.pathname.endsWith('/cards')
      ? [a, b] : { id: READY_ID, idBoard: BOARD_ID, closed: false } };
  });
  assert.equal((await read())[0].id, b.id);
  assert.deepEqual(calls, [`/1/lists/${READY_ID}`, `/1/lists/${READY_ID}/cards`]);

  const invalidList = createTrelloReader(config, fakeAuth, async () => ({
    ok: true, json: async () => ({ id: READY_ID, idBoard: 'other', closed: false }),
  }));
  await assert.rejects(invalidList, /ne correspond plus/);

  for (const status of [401, 403, 429, 500]) {
    const failing = createTrelloReader(config, fakeAuth, async () => ({
      ok: false, status, json: () => { throw new Error('fake-token'); },
    }));
    await assert.rejects(failing, (err) => err.message.includes(`HTTP ${status}`) && !err.message.includes('fake-token'));
  }
  console.log('Tests hors ligne réussis : configuration, isolation du tableau, tri, modèles, GET uniquement et erreurs HTTP.');
}

async function main() {
  const args = process.argv.slice(2);
  if (args.length > 1 || (args.length && !['--once', '--watch', '--self-test', '--help'].includes(args[0]))) {
    throw new Error('Usage : node trello-agent.mjs [--once | --watch | --self-test | --help]');
  }
  const mode = args[0] || '--once';
  if (mode === '--help') {
    console.log('Moniteur Trello en lecture seule. --once (défaut), --watch (60 s), --self-test (sans réseau).');
    return;
  }
  if (mode === '--self-test') return selfTest();
  if (process.platform !== 'win32') throw new Error('Le mode réel nécessite Windows (DPAPI).');

  const config = loadConfig();
  const readQueue = createTrelloReader(config, loadCredentials());
  console.log('HakaiKousen — surveillance Trello en lecture seule.');

  if (mode === '--once') {
    showQueue(await readQueue());
    return;
  }

  const stop = new AbortController();
  const requestStop = () => stop.abort();
  process.once('SIGINT', requestStop);
  process.once('SIGTERM', requestStop);
  let previous;
  console.log('Actualisation toutes les 60 secondes. Ctrl+C pour arrêter.');
  try {
    while (!stop.signal.aborted) {
      const queue = await readQueue();
      if (stop.signal.aborted) break;
      const snapshot = JSON.stringify(queue.map(({id, name}) => [id, name]));
      if (snapshot !== previous) {
        showQueue(queue);
        previous = snapshot;
      }
      await sleep(POLL_MS, undefined, { signal: stop.signal }).catch((err) => {
        if (err.name !== 'AbortError') throw err;
      });
    }
    console.log('Surveillance arrêtée proprement.');
  } finally {
    process.removeListener('SIGINT', requestStop);
    process.removeListener('SIGTERM', requestStop);
  }
}

main().catch((err) => {
  // Les erreurs des adaptateurs externes sont remplacées par des messages neutres plus haut.
  console.error(`Arrêt : ${err.message}`);
  process.exitCode = 1;
});

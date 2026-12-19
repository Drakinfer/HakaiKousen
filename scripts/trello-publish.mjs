// Extension de publication du pilote 55 : aucune invocation de Codex.
import assert from 'node:assert/strict';

export const PUBLISH_MODES = ['--publish-dry-run', '--publish', '--publish-status'];
const REPO = 'Drakinfer/HakaiKousen';
const BRANCH = 'agent/trello-55';
const BASE = 'dev';
const APPROVED_HEAD = 'c9a3166';
const APPROVED_BASE = 'bda9a35';
const FILES = ['docs/agent-progress.md', 'src/app/admin/pokemons/[id]/page.js'];
const PR_FIELDS = 'number,url,state,isDraft,isCrossRepository,baseRefName,headRefName,headRefOid,statusCheckRollup';
const phases = new Set([
  'review-local', 'publish-starting', 'publish-running', 'publish-pushing',
  'publish-creating-pr', 'publish-pending', 'publish-commenting',
  'publish-commented', 'publish-moving-final', 'review-remote', 'publish-blocked',
]);
const fail = message => { throw new Error(message); };
const shaOk = sha => typeof sha === 'string' && /^[a-f0-9]{40}$/.test(sha);
const exactFiles = files => Array.isArray(files) &&
  JSON.stringify([...files].sort()) === JSON.stringify(FILES);

function vercelResult(pr) {
  if (!pr) return { status: 'not-published', buildUrl: null };
  const checks = (pr.statusCheckRollup || []).filter(
    c => c.__typename === 'StatusContext' && c.context === 'Vercel');
  if (checks.length > 1) fail('Plusieurs contrôles Vercel : impossible de choisir.');
  if (!checks.length) return { status: 'pending', buildUrl: null };
  const check = checks[0];
  let buildUrl = null;
  try {
    const url = new URL(check.targetUrl);
    if (url.protocol === 'https:' && url.hostname === 'vercel.com' &&
        !url.port && !url.username && !url.password &&
        /^\/drakinfers-projects\/hakai-kousen\/[A-Za-z0-9]+\/?$/.test(url.pathname)) {
      buildUrl = url.origin + url.pathname;
    }
  } catch { /* Aucun lien non vérifié n'est publié. */ }
  if (check.state === 'SUCCESS') {
    if (!buildUrl) fail('Succès Vercel sans URL vérifiée pour le projet attendu.');
    return { status: 'success', buildUrl };
  }
  if (['ERROR', 'FAILURE'].includes(check.state)) return { status: 'failure', buildUrl };
  return { status: 'pending', buildUrl };
}

function checkPr(pr, sha) {
  if (!pr) return null;
  if (!Number.isSafeInteger(pr.number) || pr.number <= 0 ||
      pr.url !== 'https://github.com/' + REPO + '/pull/' + pr.number ||
      pr.baseRefName !== BASE || pr.headRefName !== BRANCH ||
      pr.headRefOid !== sha || pr.isCrossRepository !== false ||
      pr.isDraft !== false || pr.state !== 'OPEN') {
    fail('PR existante incompatible, fermée ou fusionnée : revue manuelle.');
  }
  return pr;
}

// Les commandes sont injectées pour pouvoir tester les effets GitHub hors ligne.
export function makeGitHub({ git, gh, verifyWorktree, lint, checkNoEnv }) {
  const remoteRef = 'refs/heads/' + BRANCH;
  const remoteDev = 'refs/heads/' + BASE;
  const repoArg = ['--repo', 'github.com/' + REPO];
  const parse = output => { try { return JSON.parse(output); } catch { fail('Réponse GitHub JSON invalide.'); } };
  function local() {
    verifyWorktree();
    const urls = [
      git(['remote', 'get-url', '--all', 'origin']),
      git(['remote', 'get-url', '--push', '--all', 'origin']),
    ];
    if (urls.some(url => !/^https:\/\/github\.com\/Drakinfer\/HakaiKousen(?:\.git)?$/i.test(url))) {
      fail('URL origin inattendue : aucune publication.');
    }
    const sha = git(['rev-parse', 'HEAD']);
    const base = git(['rev-parse', 'HEAD^']);
    if (!shaOk(sha) || !shaOk(base) || !sha.startsWith(APPROVED_HEAD) ||
        !base.startsWith(APPROVED_BASE)) fail('Commit/base non approuvés pour le pilote 55.');
    if (git(['branch', '--show-current']) !== BRANCH ||
        git(['status', '--porcelain=v1', '--untracked-files=all'])) fail('Worktree sale ou branche incorrecte.');
    const files = git(['diff', '--name-only', 'HEAD^', 'HEAD']).split(/\r?\n/).filter(Boolean);
    if (!exactFiles(files)) fail('Diff hors du périmètre strict du ticket 55.');
    git(['diff', '--check', 'HEAD^', 'HEAD']);
    return { sha, base, files };
  }
  function inspect() {
    const info = local();
    const output = git(['ls-remote', '--heads', 'origin', remoteDev, remoteRef]);
    const refs = new Map();
    for (const line of output.split(/\r?\n/).filter(Boolean)) {
      const [sha, ref, ...extra] = line.split(/\s+/);
      if (!shaOk(sha) || extra.length || ![remoteRef, remoteDev].includes(ref) || refs.has(ref)) {
        fail('Réponse des références Git inattendue.');
      }
      refs.set(ref, sha);
    }
    if (refs.get(remoteDev) !== info.base) fail('dev a avancé : réalignement et nouvelle approbation requis.');
    const remoteSha = refs.get(remoteRef) || null;
    if (remoteSha && remoteSha !== info.sha) fail('Branche distante divergente : jamais de force-push.');
    const prs = parse(gh(['pr', 'list', ...repoArg, '--head', BRANCH, '--state', 'all',
      '--limit', '100', '--json', PR_FIELDS]));
    if (!Array.isArray(prs) || prs.length > 1) fail('Plusieurs PR possibles : arrêt.');
    const pr = checkPr(prs[0], info.sha);
    if (pr && !remoteSha) fail('PR sans branche distante confirmée.');
    return { ...info, remoteSha, pr, vercel: vercelResult(pr) };
  }
  return {
    inspect,
    validate: () => {
      checkNoEnv();
      if (!lint()) fail('Lint de publication non validé.');
      local();
    },
    push: sha => {
      const info = inspect();
      if (info.sha !== sha || info.remoteSha) fail('État Git changé avant le push.');
      git(['push', '--no-follow-tags', 'origin', sha + ':' + remoteRef]);
    },
    createPr: sha => {
      const info = inspect();
      if (info.remoteSha !== sha || info.pr) fail('État GitHub changé avant création de PR.');
      gh(['pr', 'create', ...repoArg, '--base', BASE, '--head', BRANCH,
        '--title', '55 - Corriger la navigation Pokémon admin',
        '--body', 'Pilote Trello 55 (6abec6d2b34630bae91f13a2). Liens précédent/suivant admin. Lint local validé. Validation Preview et fusion humaines.']);
    }
  };
}

function reviewState(state, card, ids) {
  if (!state || state.cardId !== ids.card || state.branch !== BRANCH ||
      state.worktree !== ids.worktree || !phases.has(state.phase) ||
      !state.validation?.ok || !state.validation?.lintOk ||
      !exactFiles(state.validation.files) || state.codex?.report?.status !== 'ready') {
    fail('Journal du pilote 55 non validé : arrêt sans relancer Codex.');
  }
  if (card.id !== ids.card || card.idBoard !== ids.board || card.closed !== false ||
      ![ids.review, ids.running, ids.blocked].includes(card.idList)) fail('Carte ou colonne inattendue.');
  if (state.phase === 'review-local' && card.idList !== ids.review) fail('Le ticket doit être dans A valider.');
}

export async function publishPilot({ mode, state, ids, api, github, save, log = console.log }) {
  const card = await api.read();
  reviewState(state, card, ids);
  let snapshot = github.inspect();
  let current = card;
  const publishInfo = s => ({
    sha: s.sha, base: s.base, remoteSha: s.remoteSha,
    pr: s.pr ? { number: s.pr.number, url: s.pr.url } : null,
    ...s.vercel,
  });
  const print = () => log(JSON.stringify({
    phase: state.phase, cardList: current.idList, files: snapshot.files,
    ...publishInfo(snapshot), note: 'Vercel SUCCESS ne vaut pas validation fonctionnelle.'
  }, null, 2));
  if (mode === '--publish-dry-run' || mode === '--publish-status') {
    print(); return;
  }
  if (mode !== '--publish') fail('Mode de publication inconnu.');
  const journal = (phase, extra = {}) => {
    const now = new Date().toISOString();
    state = { ...state, ...extra, phase, updatedAt: now,
      publication: publishInfo(snapshot), history: [...state.history, { phase, at: now }] };
    save(state); log('État : ' + phase);
  };
  if (state.publication?.sha && state.publication.sha !== snapshot.sha) fail('SHA de publication changé.');
  if (['review-remote', 'publish-blocked'].includes(state.phase)) { print(); return; }
  if (state.phase === 'publish-commenting') fail('Commentaire possiblement écrit : vérifier manuellement, aucun doublon.');
  if (state.phase === 'review-local') {
    github.validate(); // Lint indépendant, sans fichier .env ni Codex.
    snapshot = github.inspect();
    journal('publish-starting');
  }
  if (state.phase === 'publish-starting') {
    if (current.idList === ids.review) {
      await api.move(ids.review, ids.running);
      current = await api.read();
    }
    if (current.idList !== ids.running) fail('Carte non réclamée pour publication.');
    journal('publish-running');
  }
  if (['publish-commented', 'publish-moving-final'].includes(state.phase)) {
    const target = state.destination === 'review' ? ids.review : state.destination === 'blocked' ? ids.blocked : null;
    if (!target || (target === ids.review ? snapshot.vercel.status !== 'success' : snapshot.vercel.status !== 'failure')) {
      fail('Résultat Vercel différent du commentaire déjà écrit.');
    }
    if (current.idList === ids.running) {
      journal('publish-moving-final');
      await api.move(ids.running, target);
      current = await api.read();
    }
    if (current.idList !== target) fail('Destination Trello non confirmée.');
    journal(target === ids.review ? 'review-remote' : 'publish-blocked');
    print(); return;
  }
  if (current.idList !== ids.running) fail('La carte doit rester dans En cours IA pendant la publication.');
  if (!snapshot.remoteSha) {
    if (['publish-creating-pr', 'publish-pending'].includes(state.phase)) fail('Branche distante supprimée : revue manuelle.');
    journal('publish-pushing');
    github.push(snapshot.sha);
    snapshot = github.inspect();
    if (!snapshot.remoteSha) fail('Push non confirmé ; aucune nouvelle tentative automatique.');
  }
  if (!snapshot.pr) {
    if (state.phase === 'publish-pending') fail('PR disparue : revue manuelle.');
    journal('publish-creating-pr');
    github.createPr(snapshot.sha);
    snapshot = github.inspect();
    if (!snapshot.pr) fail('Création PR non confirmée ; consulter GitHub avant reprise.');
  }
  if (snapshot.vercel.status === 'pending') {
    journal('publish-pending'); print(); return;
  }
  if (!['success', 'failure'].includes(snapshot.vercel.status)) fail('Résultat Vercel non exploitable.');
  const success = snapshot.vercel.status === 'success';
  const destination = success ? 'review' : 'blocked';
  const comment = '[Pilote 55 GitHub] PR : ' + snapshot.pr.url + ' ; commit : ' +
    snapshot.sha.slice(0, 12) + '. Lint validé. Vercel : ' +
    (success ? 'SUCCESS (build Preview)' : 'FAILURE/ERROR') +
    (snapshot.vercel.buildUrl ? '. Déploiement : ' + snapshot.vercel.buildUrl : '') +
    '. Aucun merge automatique ; URL publique et test visuel à vérifier manuellement.';
  journal('publish-commenting', { destination });
  await api.comment(comment);
  journal('publish-commented');
  // Une interruption autour du déplacement reste récupérable sans recréer la PR.
  journal('publish-moving-final');
  await api.move(ids.running, success ? ids.review : ids.blocked);
  current = await api.read();
  if (current.idList !== (success ? ids.review : ids.blocked)) fail('Déplacement final non confirmé.');
  journal(success ? 'review-remote' : 'publish-blocked');
  print();
}

export async function publishSelfTest() {
  const sha = APPROVED_HEAD.padEnd(40, '1'), base = APPROVED_BASE.padEnd(40, '2');
  const ids = { card: '55', board: 'b', worktree: 'w', review: 'r', running: 'i', blocked: 'x' };
  const make = () => {
    let card = { id: '55', idBoard: 'b', closed: false, idList: 'r' };
    let state = { cardId: '55', branch: BRANCH, worktree: 'w', phase: 'review-local',
      validation: { ok: true, lintOk: true, files: FILES }, codex: { report: { status: 'ready' } }, history: [] };
    const calls = [];
    let remoteSha = null, pr = null, status = 'pending', failPush = false, failCreate = false, failComment = false;
    const mock = {
      api: { read: async () => ({ ...card }),
        move: async (from, to) => { assert.equal(card.idList, from); card.idList = to; calls.push('move:' + to); },
        comment: async () => { calls.push('comment'); if (failComment) throw Error('comment timeout'); } },
      github: {
        inspect: () => ({ sha, base, files: FILES, remoteSha, pr, vercel: { status, buildUrl: null } }),
        validate: () => calls.push('lint'),
        push: v => { assert.equal(v, sha); remoteSha = sha; calls.push('push'); if (failPush) throw Error('push timeout'); },
        createPr: () => { pr = { number: 123, url: 'https://github.com/' + REPO + '/pull/123' }; calls.push('pr'); if (failCreate) throw Error('PR timeout'); }
      },
      run: mode => publishPilot({ mode, state, ids, api: mock.api, github: mock.github,
        save: s => { state = s; }, log: () => {} }),
      status: v => { status = v; }, failPush: () => { failPush = true; },
      failCreate: () => { failCreate = true; }, failComment: () => { failComment = true; },
      get: () => ({ state, card, calls }),
    };
    return mock;
  };
  for (const mode of ['--publish-dry-run', '--publish-status']) {
    const p = make(); await p.run(mode); assert.deepEqual(p.get().calls, []);
  }
  for (const [result, list, phase] of [['success','r','review-remote'], ['failure','x','publish-blocked']]) {
    const p = make();
    await p.run('--publish'); assert.equal(p.get().state.phase, 'publish-pending');
    await p.run('--publish'); p.status(result);
    await p.run('--publish'); await p.run('--publish');
    assert.equal(p.get().state.phase, phase); assert.equal(p.get().card.idList, list);
    assert.deepEqual(p.get().calls, ['lint','move:i','push','pr','comment','move:' + list]);
  }
  for (const operation of ['failPush','failCreate']) {
    const p = make(); p[operation](); await assert.rejects(() => p.run('--publish'), /timeout/);
    await p.run('--publish');
    assert.equal(p.get().calls.filter(x => x === 'push').length, 1);
    assert.equal(p.get().calls.filter(x => x === 'pr').length, 1);
  }
  const p = make(); await p.run('--publish'); p.status('success'); p.failComment();
  await assert.rejects(() => p.run('--publish'), /timeout/);
  await assert.rejects(() => p.run('--publish'), /Commentaire possiblement/);
  assert.equal(p.get().calls.filter(x => x === 'comment').length, 1);
  assert.equal(vercelResult({ statusCheckRollup: [{ __typename: 'CheckRun', name: 'Vercel Preview Comments', conclusion: 'SUCCESS' }] }).status, 'pending');
  assert.equal(vercelResult({ statusCheckRollup: [{ __typename: 'StatusContext', context: 'Vercel', state: 'SUCCESS',
    targetUrl: 'https://vercel.com/drakinfers-projects/hakai-kousen/test1' }] }).status, 'success');
  assert.throws(() => vercelResult({ statusCheckRollup: [{ __typename: 'StatusContext', context: 'Vercel', state: 'SUCCESS', targetUrl: 'https://example.com' }] }), /URL vérifiée/);
  assert.throws(() => checkPr({ number: 123, url: 'https://github.com/' + REPO + '/pull/123', baseRefName: 'main' }, sha), /incompatible/);
  // Adaptateur CLI : tous les retours sont simulés ; aucun git/gh réel.
  const calls = [];
  let remote = null, repo = 'https://github.com/' + REPO, prList = [];
  let localBranch = BRANCH;
  const adapter = makeGitHub({
    verifyWorktree: () => {}, checkNoEnv: () => {}, lint: () => true,
    git: args => {
      const key = args.join(' '); calls.push(key);
      if (key.startsWith('remote get-url')) return repo;
      if (key === 'rev-parse HEAD') return sha;
      if (key === 'rev-parse HEAD^') return base;
      if (key === 'branch --show-current') return localBranch;
      if (key === 'status --porcelain=v1 --untracked-files=all') return '';
      if (key === 'diff --name-only HEAD^ HEAD') return FILES.join('\n');
      if (key === 'diff --check HEAD^ HEAD') return '';
      if (key.startsWith('ls-remote --heads origin')) return base + '\trefs/heads/dev' +
        (remote ? '\n' + remote + '\trefs/heads/' + BRANCH : '');
      if (key.startsWith('push ')) {
        assert.equal(key, 'push --no-follow-tags origin ' + sha + ':refs/heads/' + BRANCH);
        remote = sha; return '';
      }
      fail('Git inattendu dans le test : ' + key);
    },
    gh: args => {
      assert.ok(args.includes('github.com/' + REPO));
      calls.push(args.slice(0, 2).join(' '));
      if (args[1] === 'list') return JSON.stringify(prList);
      if (args[1] === 'create') {
        assert.equal(args[args.indexOf('--base') + 1], BASE);
        assert.equal(args[args.indexOf('--head') + 1], BRANCH);
        prList = [{ number: 123, url: 'https://github.com/' + REPO + '/pull/123',
          baseRefName: BASE, headRefName: BRANCH, headRefOid: sha, isCrossRepository: false,
          isDraft: false, state: 'OPEN', statusCheckRollup: [] }];
        return '';
      }
      fail('GitHub inattendu dans le test.');
    }
  });
  assert.equal(adapter.inspect().remoteSha, null);
  adapter.validate();
  repo = 'https://github.com/other/repo'; assert.throws(() => adapter.inspect(), /origin inattendue/);
  repo = 'https://github.com/' + REPO;
  localBranch = 'main'; assert.throws(() => adapter.inspect(), /branche incorrecte/); localBranch = BRANCH;
  remote = 'a'.repeat(40); assert.throws(() => adapter.inspect(), /divergente/); remote = null;
  adapter.push(sha); assert.throws(() => adapter.push(sha), /changé/);
  adapter.createPr(sha); assert.throws(() => adapter.createPr(sha), /changé/);
  assert.equal(adapter.inspect().vercel.status, 'pending');
  assert.equal(calls.filter(x => x.startsWith('push ')).length, 1);
  assert.equal(calls.filter(x => x === 'pr create').length, 1);
  prList[0].baseRefName = 'preProd'; assert.throws(() => adapter.inspect(), /incompatible/);
  console.log('Tests publication hors ligne réussis : simulation, succès/échec Vercel, absence de doublons et reprises.');
}

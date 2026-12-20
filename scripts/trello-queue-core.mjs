// Orchestration multi-tickets. Toute opération réelle passe par un adaptateur.
import assert from 'node:assert/strict';

export const BOARD = '6897e4950e0e63645805995d';
export const LIST = Object.freeze({
  ready: '6b25b3e4410c92132a5ebb45',
  running: '6897e4a57436e6e1df6706f5',
  blocked: '6b25b405aa12d88c7077cd46',
  review: '6897e4a965003a60a5dbb1c4',
  validated: '68eacfea1f73e7814809778d',
  done: '6897e4aba21d99c43d6a6f3f',
});
export const REPO = 'Drakinfer/HakaiKousen';
export const ID = /^[a-f0-9]{24}$/;
export const SHA = /^[a-f0-9]{40}$/;
export const DONE = new Set(['review-remote', 'review-local', 'blocked-local', 'blocked-remote']);
const fail = msg => { throw Error(msg); };

// Public diagnostics are a fixed vocabulary, not arbitrary model or tool output.
export const BLOCKER_LABELS = Object.freeze({
  none: 'Aucun blocage déclaré.',
  api: 'Le ticket nécessite une modification API ou serveur hors périmètre UI.',
  data: 'Le ticket nécessite une opération sur les données, Prisma ou la base.',
  security: 'Le ticket concerne l’authentification, les rôles ou la sécurité.',
  dependencies: 'Le ticket nécessite une installation ou modification de dépendances.',
  configuration: 'Le ticket nécessite une modification de configuration ou de services externes.',
  clarification: 'Les critères ou le comportement attendu nécessitent une précision.',
  reproduction: 'Le comportement demandé n’a pas pu être reproduit en local.',
  technical: 'Une difficulté technique empêche une correction vérifiable.',
  other: 'Codex a déclaré un blocage sans catégorie plus précise.',
});
export const FAILURE_LABELS = Object.freeze({
  QUOTA: 'Quota ou limite de requêtes Codex détecté.',
  INTERRUPTED: 'Fin du processus Codex incertaine ou interrompue.',
  CODEX_FAILED: 'Codex n’a pas fourni une exécution réussie et un rapport final vérifiable.',
  CODEX_BLOCKED: 'Codex a déclaré le ticket bloqué.',
  NO_DIFF: 'Aucune modification de source à committer malgré un rapport ready.',
  ALREADY_FIXED_DIFF: 'Codex a annoncé un ticket déjà corrigé mais des modifications existent.',
  LINT_FAILED: 'ESLint n’a pas réussi le contrôle.',
  LINT_UNCERTAIN: 'Le résultat du lint n’a pas pu être confirmé (erreur technique ou délai).',
  DIFF_SCOPE: 'Des fichiers modifiés sont hors périmètre UI autorisé.',
  SENSITIVE_DIFF: 'Un contrôle du diff a détecté un indice sensible ; publication interdite.',
  DIFF_STRUCTURE: 'Le diff contient une suppression, un renommage, un type de fichier ou un staging interdit.',
  DIFF_CHECK: 'Le contrôle Git diff --check n’a pas été validé.',
  DIFF_CHANGED: 'Les modifications ont changé pendant la validation.',
  VALIDATION_UNCERTAIN: 'Le contrôle du worktree ou du diff n’a pas pu être confirmé.',
});
const LINT_RULES = [
  'react/no-unescaped-entities','react/jsx-key','react-hooks/exhaustive-deps','react-hooks/rules-of-hooks',
  '@next/next/no-img-element','@next/next/no-html-link-for-pages','jsx-a11y/alt-text','no-unused-vars',
  'no-undef','no-unreachable','no-duplicate-case','no-dupe-keys','no-constant-condition',
  'import/no-unresolved','import/no-duplicates',
];
export function knownBlocker(value) {
  return typeof value==='string' && Object.hasOwn(BLOCKER_LABELS,value) ? value : null;
}
export function validationFailure(code,extra={}) {
  const safe=Object.hasOwn(FAILURE_LABELS,code)?code:'VALIDATION_UNCERTAIN';
  return {ok:false,code:safe,reason:FAILURE_LABELS[safe],...extra};
}
export function validationError(error) {
  // Match only the messages emitted by our guards. Never expose error.message itself.
  const messages = new Map([
    ['Diff hors périmètre UI : validation humaine requise.','DIFF_SCOPE'],
    ['Indice de changement sensible ou d’identifiant : publication automatique interdite.','SENSITIVE_DIFF'],
    ['Staging non autorisé par Codex.','DIFF_STRUCTURE'],
    ['Suppression, renommage ou changement de type : revue manuelle.','DIFF_STRUCTURE'],
    ['Type, taille ou chemin de fichier interdit.','DIFF_STRUCTURE'],
    ['Chemin avec espace ambigu.','DIFF_STRUCTURE'],
    ['Fichier binaire interdit.','DIFF_STRUCTURE'],
    ['Contrôle Git diff --check non validé.','DIFF_CHECK'],
  ]);
  return validationFailure(messages.get(error?.message)||'VALIDATION_UNCERTAIN');
}
export function safeLintRules(output) {
  // Only rule IDs in this fixed list can leave the local machine. No source lines, paths or arbitrary text.
  if(typeof output!=='string')return [];
  const lines=output.split(/\r?\n/).filter(line=>/\bError:\s/.test(line));
  return LINT_RULES.filter(rule=>lines.some(line=>line.trimEnd().endsWith('  '+rule)));
}
export function verifiedLintRules(rules) {
  return Array.isArray(rules)?LINT_RULES.filter(rule=>rules.includes(rule)):[];
}


export function checkCard(c) {
  if (!c || !ID.test(c.id) || c.idBoard !== BOARD || c.closed !== false ||
      !Number.isSafeInteger(c.idShort) || c.idShort < 1 ||
      !Object.values(LIST).includes(c.idList)) fail('Carte ou tableau inattendu.');
  return c;
}
export function queuePlan(cards, known = new Set()) {
  if (!Array.isArray(cards)) fail('File Trello invalide.');
  const seen = new Set();
  return cards.flatMap(c => {
    if (!c || c.idBoard !== BOARD || c.idList !== LIST.ready || !ID.test(c.id) || seen.has(c.id)) fail('File Trello incohérente.');
    seen.add(c.id);
    if (c.closed === true || c.isTemplate === true || c.cover?.isTemplate === true ||
        c.name?.trim().toLowerCase() === 'modèle de tâche ia') return [];
    checkCard(c);
    if (!Number.isFinite(c.pos) || typeof c.name !== 'string') fail('Champs de carte incorrects.');
    const eligible = !known.has(c.id) && c.name.trim().length > 0 && c.name.length <= 300 &&
      typeof c.desc === 'string' && c.desc.trim().length >= 20 && c.desc.length <= 12000;
    return [{ card: c, eligible, reason: eligible ? null : known.has(c.id) ? 'journal déjà présent' : 'titre/description à compléter' }];
  }).sort((a,b) => a.card.pos - b.card.pos || a.card.id.localeCompare(b.card.id));
}
export function branchOf(c) {
  checkCard(c);
  return 'agent/trello-' + c.idShort + '-' + c.id.slice(-6);
}
export function assertJob(s) {
  if (!s || !ID.test(s.cardId) || !Number.isSafeInteger(s.idShort) || s.idShort < 1 ||
      (s.batchId ? !/^\d{8}-\d{6}-[a-f0-9]{6}$/.test(s.batchId) || s.branch !== 'agent/trello-batch-' + s.batchId : s.branch !== 'agent/trello-' + s.idShort + '-' + s.cardId.slice(-6)) ||
      !SHA.test(s.base) || !Array.isArray(s.history)) fail('Journal de ticket invalide.');
}
export function jobDocPath(job) {
  return job?.batchId ? 'docs/agent-tickets/trello-' + job.idShort + '-' + job.cardId.slice(-6) + '.md' : 'docs/agent-progress.md';
}
export function allowedFile(f, job) {
  if (f === jobDocPath(job)) return true;
  if (typeof f !== 'string' || !/^src\/[A-Za-z0-9_@().\[\] /+-]+\.(?:js|jsx|ts|tsx|css|scss|sass|json)$/i.test(f) ||
      f.split('/').some(s => !s || s === '.' || s === '..' || s.startsWith('.'))) return false;
  // Les tâches touchant l'authentification, les API ou les services restent manuelles.
  return !/(?:^|[\/._-])(?:api|auth(?:entication|orization)?|nextauth|security|middleware|login|register|signup|password|reset|session|jwt|token|secrets?|credentials?|users?|permissions?|roles?|prisma|database|neon|resend|blob|vercel)(?:[\/._-]|$)/i.test(f);
}
export function checkFiles(files, job, { allowDocOnly=false }={}) {
  if (!Array.isArray(files) || !files.length || files.length > 20 ||
      new Set(files).size !== files.length || files.some(f => !allowedFile(f,job)) ||
      (!allowDocOnly && !files.some(f => f.startsWith('src/')))) fail('Diff hors périmètre UI : validation humaine requise.');
}
export function checkTextDiff(diff) {
  // Garde conservatrice, non exhaustive. Ne pas publier des modifications de sécurité ou de services.
  const changed = diff.split(/\r?\n/).filter(l => /^[+-](?![+-])/.test(l)).join('\n');
  if (/(?:DATABASE_URL|process\.env|NEXTAUTH|API_JWT|@prisma\/client|\bprisma\s*\.|next-auth|bcrypt|jsonwebtoken|@vercel\/blob|\bresend\b|-----BEGIN [A-Z ]*PRIVATE KEY-----|postgres(?:ql)?:\/\/|(?:ghp_|github_pat_|sk-proj-|re_[A-Za-z0-9]{15}))/i.test(changed)) {
    fail('Indice de changement sensible ou d’identifiant : publication automatique interdite.');
  }
}
export function inspectVercel(checks) {
  const relevant = (checks || []).filter(x => x.__typename === 'StatusContext' && x.context === 'Vercel');
  if (relevant.length > 1) fail('Contrôles Vercel ambigus.');
  if (!relevant.length) return { status: 'pending', buildUrl: null };
  let buildUrl = null;
  try {
    const u = new URL(relevant[0].targetUrl);
    if (u.protocol === 'https:' && u.hostname === 'vercel.com' && !u.port && !u.username && !u.password &&
      /^\/drakinfers-projects\/hakai-kousen\/[A-Za-z0-9]+\/?$/.test(u.pathname)) buildUrl = u.origin + u.pathname;
  } catch {}
  if (relevant[0].state === 'SUCCESS') {
    if (!buildUrl) fail('Succès Vercel sans URL vérifiée.');
    return { status: 'success', buildUrl };
  }
  return { status: ['ERROR','FAILURE'].includes(relevant[0].state) ? 'failure' : 'pending', buildUrl };
}
export function checkPr(pr, job) {
  if (!pr) return null;
  if (!Number.isSafeInteger(pr.number) || pr.number <= 0 ||
      pr.url !== 'https://github.com/' + REPO + '/pull/' + pr.number ||
      pr.state !== 'OPEN' || pr.isDraft !== false || pr.isCrossRepository !== false ||
      pr.baseRefName !== 'dev' || pr.headRefName !== job.branch || pr.headRefOid !== job.sha) fail('PR incompatible ou déjà fermée.');
  return pr;
}

function writer(job, save, log) {
  return (phase, extra = {}) => {
    const at = new Date().toISOString();
    Object.assign(job, extra, { phase, updatedAt: at });
    job.history.push({ phase, at });
    save(job); log('État : ' + phase);
  };
}

async function finish(job, { api, save, log }, phase, destination, comment) {
  const journal = writer(job, save, log);
  journal('commenting', { finalPhase: phase, destination });
  await api.comment(job.cardId, comment);
  journal('commented');
  await finishMove(job, { api, save, log });
}
async function finishMove(job, { api, save, log }) {
  const journal = writer(job, save, log);
  const c = checkCard(await api.read(job.cardId));
  if (c.idShort !== job.idShort || ![
      ['review-remote', LIST.review], ['review-local', LIST.review],
      ['blocked-local', LIST.blocked], ['blocked-remote', LIST.blocked],
    ].some(([phase, dest]) => job.finalPhase === phase && job.destination === dest)) fail('Destination finale non valide.');
  if (c.idList === LIST.running) {
    journal('moving-final');
    await api.move(job.cardId, LIST.running, job.destination);
  }
  if (checkCard(await api.read(job.cardId)).idList !== job.destination) fail('Déplacement final non confirmé.');
  journal(job.finalPhase);
}

// Préparation et développement : jamais relancés automatiquement après une interruption.
export async function develop(card, deps) {
  const { api, git, codex, save, log = console.log, shouldStop = () => false } = deps;
  checkCard(card);
  const branch = branchOf(card);
  const base = git.preflight(branch);
  if (!SHA.test(base)) fail('Base Git non vérifiée.');
  const current = checkCard(await api.read(card.id));
  if (current.idShort !== card.idShort || current.idList !== LIST.ready ||
      current.name !== card.name || current.desc !== card.desc || shouldStop()) fail('Carte modifiée entre-temps.');
  const job = { cardId: card.id, idShort: card.idShort, branch, base, history: [], createdAt: new Date().toISOString() };
  const journal = writer(job, save, log);
  journal('claiming');
  await api.move(card.id, LIST.ready, LIST.running);
  journal('preparing');
  git.prepare(job);
  if (shouldStop()) { journal('manual-recovery'); return job; }
  journal('running');
  const result = await codex(job, current);
  journal('codex-ended', { codex: { ok: result.ok, quota: result.quota, usage: result.usage || null,
    reportStatus: result.report?.status || null } });
  if (shouldStop()) { journal('manual-recovery'); return job; }
  let validation;
  try { validation = git.validate(job, result); }
  catch { validation = { ok: false, reason: 'Diff, lint ou périmètre non validé.' }; }
  journal('validated', { validation });
  if (!validation.ok) {
    return await finish(job, deps, 'blocked-local', LIST.blocked,
      '[Agent IA] Développement bloqué. Aucun push ni nouvel essai. Consulter le journal et le worktree.') || job;
  }
  if (validation.alreadyFixed) {
    return await finish(job, deps, 'review-local', LIST.review,
      '[Agent IA] Aucun changement de source nécessaire selon la vérification locale. Aucun push. Revue humaine nécessaire.') || job;
  }
  if (checkCard(await api.read(job.cardId)).idList !== LIST.running) fail('Carte déplacée : aucun commit automatique.');
  journal('committing');
  const sha = git.commit(job, validation.files);
  if (!SHA.test(sha)) fail('Commit non confirmé.');
  journal('committed', { sha });
  if (shouldStop()) return job;
  return publish(job, deps);
}

export async function publish(job, deps) {
  const { api, git, save, log = console.log, shouldStop = () => false, wait = async () => {} } = deps;
  assertJob(job);
  if (DONE.has(job.phase)) return job;
  if (job.phase === 'commenting') fail('Commentaire possiblement écrit : reprise manuelle obligatoire.');
  if (['commented','moving-final'].includes(job.phase)) {
    if (['review-remote','blocked-remote'].includes(job.finalPhase)) {
      const snap=git.inspect(job), pr=checkPr(snap.pr,job);
      if (!pr || inspectVercel(pr.statusCheckRollup).status !== (job.finalPhase==='review-remote'?'success':'failure')) fail('Résultat Vercel changé depuis le commentaire.');
    }
    await finishMove(job, deps); return job;
  }
  if (!['committed','pushing','creating-pr','waiting-vercel'].includes(job.phase) ||
      !SHA.test(job.sha) || job.validation?.ok !== true) fail('Journal non repris automatiquement : vérifier le worktree.');
  const journal = writer(job, save, log);
  const card = checkCard(await api.read(job.cardId));
  if (card.idShort !== job.idShort || card.idList !== LIST.running) fail('Carte déplacée pendant la publication.');
  let snapshot = git.inspect(job);
  if (!snapshot.remoteSha) {
    if (['creating-pr','waiting-vercel'].includes(job.phase)) fail('Branche distante disparue.');
    if (shouldStop()) return job;
    if (checkCard(await api.read(job.cardId)).idList !== LIST.running) fail('Carte déplacée : aucun push.');
    journal('pushing');
    git.push(job);
    snapshot = git.inspect(job);
    if (snapshot.remoteSha !== job.sha) fail('Push non confirmé.');
  }
  if (!snapshot.pr) {
    if (job.phase === 'waiting-vercel') fail('PR disparue.');
    if (shouldStop()) return job;
    if (checkCard(await api.read(job.cardId)).idList !== LIST.running) fail('Carte déplacée : aucune nouvelle PR.');
    journal('creating-pr');
    git.createPr(job);
    snapshot = git.inspect(job);
    if (!snapshot.pr) fail('PR non confirmée.');
  }
  // 11 lectures max (immédiate puis toutes les 30 s, soit 5 minutes).
  for (let i=0; ; i++) {
    const pr = checkPr(snapshot.pr, job);
    const vercel = inspectVercel(pr.statusCheckRollup);
    journal('waiting-vercel', { publication: { pr: pr.number, url: pr.url, ...vercel } });
    if (vercel.status !== 'pending') {
      if (shouldStop()) return job;
      const success = vercel.status === 'success';
      await finish(job, deps, success ? 'review-remote' : 'blocked-remote', success ? LIST.review : LIST.blocked,
        '[Agent IA] PR : ' + pr.url + ' ; commit : ' + job.sha.slice(0,12) +
        '. Lint validé. Vercel : ' + vercel.status +
        (vercel.buildUrl ? '. Déploiement : ' + vercel.buildUrl : '') +
        '. Validation fonctionnelle et fusion manuelles.');
      return job;
    }
    if (i >= 10 || shouldStop()) return job;
    await wait(30_000);
    if (shouldStop()) return job;
    snapshot = git.inspect(job);
    if (!snapshot.pr || snapshot.remoteSha !== job.sha) fail('Publication modifiée pendant l’attente.');
  }
}

export async function coreSelfTest() {
  const card = { id: 'a'.repeat(24), idShort: 61, idBoard: BOARD, idList: LIST.ready,
    pos: 20, closed: false, name: 'Correction UI', desc: 'Corriger le bouton de la fiche publique.' };
  const second = { ...card, id: 'b'.repeat(24), idShort: 62, pos: 10 };
  assert.deepEqual(queuePlan([card,second]).map(x => x.card.id), [second.id,card.id]);
  assert.equal(queuePlan([card], new Set([card.id]))[0].eligible, false);
  assert.equal(queuePlan([{...card, desc:''}])[0].eligible, false);
  assert.throws(() => queuePlan([{...card,idBoard:'other'}]), /incohérente/);
  assert.equal(branchOf(card), 'agent/trello-61-aaaaaa');
  checkFiles(['src/app/admin/pokemons/[id]/page.js']);
  for (const f of ['.env','scripts/a.mjs','src/app/api/auth/route.js','src/app/login/page.js','src/../file.js']) assert.throws(() => checkFiles([f]), /périmètre/);
  assert.throws(() => checkTextDiff('+const db = process.env.DATABASE_URL;'), /sensible/);
  const base = '1'.repeat(40), sha = '2'.repeat(40);
  function mock({ blocked = false, vercel = 'pending', failPush = false, failComment = false } = {}) {
    let c = {...card}, state, remoteSha = null, pr = null, attempts = 0;
    const calls = [];
    const deps = {
      api: { read: async () => ({...c}),
        move: async (_id, from, to) => { assert.equal(c.idList,from); c.idList=to; calls.push('move:'+to); },
        comment: async () => { calls.push('comment'); if(failComment) throw Error('comment timeout'); } },
      git: { preflight: () => base, prepare: () => calls.push('prepare'),
        validate: () => ({ok:!blocked,files:['src/app/page.js']}),
        commit: () => { calls.push('commit'); return sha; },
        inspect: job => ({remoteSha, pr: pr ? {...pr,statusCheckRollup: vercel === 'pending' ? [] : [{
          __typename:'StatusContext',context:'Vercel',state:vercel === 'success' ? 'SUCCESS' : 'FAILURE',
          targetUrl:'https://vercel.com/drakinfers-projects/hakai-kousen/test1'}]} : null}),
        push: () => { remoteSha=sha; calls.push('push'); if(failPush) throw Error('push timeout'); },
        createPr: job => { calls.push('pr'); pr={number:88,url:'https://github.com/'+REPO+'/pull/88',
          state:'OPEN',isDraft:false,isCrossRepository:false,baseRefName:'dev',headRefName:job.branch,headRefOid:sha}; } },
      codex: async () => { calls.push('codex'); return {ok:!blocked,report:{status:blocked?'blocked':'ready'}}; },
      save: j => {state=structuredClone(j);}, log:()=>{}, wait:async()=>{attempts++;},
    };
    return { deps, state:()=>state, calls, card:()=>c, attempts:()=>attempts, setVercel:v=>{vercel=v;} };
  }
  const p=mock(); await develop(card,p.deps);
  assert.equal(p.state().phase,'waiting-vercel'); assert.equal(p.attempts(),10);
  p.setVercel('success'); await publish(p.state(),p.deps);
  assert.equal(p.state().phase,'review-remote'); assert.equal(p.card().idList,LIST.review);
  assert.deepEqual(p.calls,['move:'+LIST.running,'prepare','codex','commit','push','pr','comment','move:'+LIST.review]);
  const b=mock({blocked:true}); await develop(card,b.deps);
  assert.equal(b.state().phase,'blocked-local'); assert.ok(!b.calls.includes('push'));
  const r=mock({failPush:true,vercel:'failure'}); await assert.rejects(()=>develop(card,r.deps),/timeout/);
  await publish(r.state(),r.deps); assert.equal(r.state().phase,'blocked-remote');
  assert.equal(r.calls.filter(x=>x==='push').length,1); assert.equal(r.calls.filter(x=>x==='codex').length,1);
  const f=mock({vercel:'success',failComment:true}); await assert.rejects(()=>develop(card,f.deps),/timeout/);
  await assert.rejects(()=>publish(f.state(),f.deps),/reprise manuelle/);
  assert.equal(f.calls.filter(x=>x==='comment').length,1);
  assert.equal(inspectVercel([{__typename:'CheckRun',name:'Vercel Preview Comments',conclusion:'SUCCESS'}]).status,'pending');
  console.log('Tests hors ligne : file, choix dynamique, périmètre UI, publication, attente, reprise et protections OK.');
}

// Pure orchestration; injected side effects permit offline tests.
import assert from 'node:assert/strict';
import { ID, SHA, LIST, REPO, checkCard, assertJob, checkFiles, queuePlan, inspectVercel, BLOCKER_LABELS, FAILURE_LABELS, knownBlocker, validationFailure, validationError, verifiedLintRules } from './trello-queue-core.mjs';

const fail = msg => { throw Error(msg); };
export const BATCH_ID = /^\d{8}-\d{6}-[a-f0-9]{6}$/;
export const terminal = new Set(['done','empty']);
const ticketPhases = new Set(['claiming','running','validating','committing','backing-up','commenting','commented','moving-final','committed','already-fixed','blocked','review','review-local','blocked-remote','done']);
const batchPhases = new Set(['preparing','open','sealed','pushing','creating-pr','waiting-vercel','notifying','review','blocked-remote','done','empty']);
export function assertBatch(b) {
  if (!b || !BATCH_ID.test(b.id) || b.branch !== 'agent/trello-batch-'+b.id ||
      !SHA.test(b.base)||!SHA.test(b.head)||!Array.isArray(b.tickets)||!batchPhases.has(b.phase)) fail('Journal de lot invalide.');
  let head=b.base;const ids=new Set();
  for(const t of b.tickets){
    assertJob(t);
    if(t.batchId!==b.id||t.branch!==b.branch||t.base!==head||ids.has(t.cardId)||!ticketPhases.has(t.phase)) fail('Chaîne des tickets incohérente.');
    ids.add(t.cardId);
    if(t.sha){
      if(!SHA.test(t.sha)||t.sha===head||t.validation?.ok!==true) fail('Commit de ticket invalide.');
      checkFiles(t.validation.files,t);head=t.sha;
    }else if(['committed','review','blocked-remote','done'].includes(t.phase)&&!t.validation?.alreadyFixed) fail('Commit absent.');
  }
  if(head!==b.head) fail('HEAD du lot différent de la chaîne de commits.');
  if(b.publication && (!Number.isSafeInteger(b.publication.pr)||b.publication.pr<1||
      b.publication.url!=='https://github.com/'+REPO+'/pull/'+b.publication.pr||
      !['pending','success','failure'].includes(b.publication.status))) fail('Publication inattendue.');
  if(b.reconciliation){
    const r=b.reconciliation;
    if(r.method!=='explicit-squash'||r.pr!==b.publication?.pr||r.head!==b.head||r.base!==b.base||
        !SHA.test(r.commit||'')||!SHA.test(r.tree||''))fail('Preuve de réconciliation incohérente.');
  }
  return b;
}
export function batchPr(p,b) {
  if(!p) return null;
  if(!Number.isSafeInteger(p.number)||p.number<1||p.url!=='https://github.com/'+REPO+'/pull/'+p.number||
      p.isCrossRepository!==false||p.isDraft!==false||p.baseRefName!=='dev'||
      p.headRefName!==b.branch||p.headRefOid!==b.head||!['OPEN','MERGED','CLOSED'].includes(p.state)||
      b.publication&&b.publication.pr!==p.number) fail('PR différente du lot : intervention manuelle.');
  return p;
}
// Exception explicite pour un lot déjà squashé, jamais utilisée en mode automatique.
export function squashEvidence(b,p,{parents,originalTree,mergedTree}={}) {
  assertBatch(b);batchPr(p,b);
  const sha=p?.mergeCommit?.oid;
  if(b.phase!=='review'||b.publication?.status!=='success'||p?.state!=='MERGED'||
      p.number!==b.publication.pr||!SHA.test(sha||'')||sha===b.head)
    fail('Lot ou fusion non éligible à la réconciliation squash.');
  if(!Array.isArray(parents)||parents.length!==2||parents[0]!==sha||parents[1]!==b.base)
    fail('Le commit squash ne part pas exactement de la base du lot.');
  if(!SHA.test(originalTree||'')||originalTree!==mergedTree)
    fail('Contenu du commit squash différent du lot : réconciliation interdite.');
  return {method:'explicit-squash',pr:p.number,commit:sha,head:b.head,base:b.base,tree:originalTree};
}

const localComplete = new Set(['committed','already-fixed','blocked']);
function journal(b,d,phase,extra={}) {
  Object.assign(b,extra,{phase,updatedAt:new Date().toISOString()});
  assertBatch(b);d.save(b);d.log?.('Lot : '+phase);
}
function ticket(b,t,d,phase,extra={}) {
  Object.assign(t,extra,{phase});t.history.push({phase,at:new Date().toISOString()});
  assertBatch(b);d.save(b);d.log?.('Trello #'+t.idShort+' : '+phase);
}
async function cardAt(t,d,lists) {
  const c=checkCard(await d.api.read(t.cardId));
  if(c.id!==t.cardId||c.idShort!==t.idShort||!lists.includes(c.idList)) fail('Carte déplacée ou modifiée : intervention manuelle.');
  return c;
}
async function finish(b,t,d,phase,to,comment) {
  if(t.phase==='commenting') fail('Commentaire possiblement écrit : ne pas le dupliquer.');
  if(!['commented','moving-final'].includes(t.phase)){
    await cardAt(t,d,[LIST.running]);
    ticket(b,t,d,'commenting',{finalPhase:phase,destination:to});
    await d.api.comment(t.cardId,comment);
    ticket(b,t,d,'commented');
  }
  if(t.finalPhase!==phase||t.destination!==to) fail('Destination de ticket incohérente.');
  const c=await cardAt(t,d,[LIST.running,to]);
  if(c.idList===LIST.running){
    ticket(b,t,d,'moving-final');await d.api.move(t.cardId,LIST.running,to);
  }
  await cardAt(t,d,[to]);ticket(b,t,d,phase);
}
export function resumableOpen(b) {
  // If a task was interrupted mid-effect, do not infer success or relaunch Codex.
  return b.tickets.every(t=>localComplete.has(t.phase));
}
// Comments use only fixed labels, verified IDs and controlled numeric/enum values.
export function blockedComment(t, {state,quota=false}={}) {
  const v=t.validation||{};
  const code=Object.hasOwn(FAILURE_LABELS,v.code)?v.code:'VALIDATION_UNCERTAIN';
  const blocker=knownBlocker(t.codex?.blockerCode);
  const lines=[
    '[Agent IA] Ticket #'+t.idShort+' bloqué — lot '+t.batchId,
    'Cause : '+FAILURE_LABELS[code]+' ('+code+').',
  ];
  if(code==='CODEX_BLOCKED'&&blocker&&blocker!=='none')lines.push('Motif déclaré par Codex : '+BLOCKER_LABELS[blocker]);
  if(Number.isInteger(t.codex?.exitCode))lines.push('Code de sortie Codex : '+t.codex.exitCode+'.');
  const status=t.codex?.reportStatus;
  if(['ready','already_fixed','blocked'].includes(status))lines.push('Rapport Codex : '+status+'.');
  lines.push('ESLint : '+(v.lintOk===true?'réussi':v.lintOk===false?'échoué':'non exécuté ou résultat non confirmé')+'.');
  const rules=verifiedLintRules(v.lintRules);
  if(rules.length)lines.push('Règles ESLint identifiées : '+rules.join(', ')+'.');
  if(state==='manual')lines.push('Modifications : sauvegarde ou intégrité non confirmée. Ne rien supprimer.');
  else if(state==='stash'&&SHA.test(t.stash||''))lines.push('Modifications : sauvegarde Git locale vérifiée (stash '+t.stash+').');
  else if(state==='clean')lines.push('Modifications : aucune modification Git à sauvegarder ; worktree vérifié propre.');
  else lines.push('Modifications : état à vérifier.');
  lines.push('Aucun commit validé par le worker pour ce ticket.');
  if(state==='manual')lines.push('Suite : arrêt du lot ; intervention manuelle nécessaire avant toute reprise.');
  else if(quota)lines.push('Suite : lot suspendu ; attendre le retour du quota, puis réarmer manuellement.');
  else if(code==='CODEX_BLOCKED'){
    const action=['api','data','security','dependencies','configuration'].includes(blocker)
      ? 'traiter manuellement ce besoin hors périmètre UI.'
      : blocker==='clarification'?'compléter les critères et préparer une nouvelle carte.'
      :'consulter le rapport local et corriger la cause avant une nouvelle carte.';
    lines.push('Suite : '+action+' Le lot peut continuer.');
  }else if(code==='LINT_FAILED')lines.push('Suite : examiner et corriger les erreurs ESLint ; le lot peut continuer.');
  else lines.push('Suite : examiner le journal et corriger la cause ; le lot peut continuer.');
  lines.push('Détails locaux : --status et queue-'+t.cardId+'-result.json dans le dossier HakaiKousenAgent de LOCALAPPDATA (si le rapport existe). Aucun nouvel essai automatique de cette carte.');
  return lines.join('\n');
}

async function develop(b,c,d) {
  const current=checkCard(await d.api.read(c.id));
  if(current.idList!==LIST.ready||current.id!==c.id||current.idShort!==c.idShort||
      current.name!==c.name||current.desc!==c.desc) fail('Carte changée entre deux lectures.');
  if(d.stop())return;
  d.verify(b);const t={cardId:c.id,idShort:c.idShort,batchId:b.id,branch:b.branch,base:b.head,history:[]};
  b.tickets.push(t);ticket(b,t,d,'claiming');
  await d.api.move(c.id,LIST.ready,LIST.running);
  ticket(b,t,d,'running');
  const r=await d.codex(t,current);
  ticket(b,t,d,'validating',{codex:{ok:r.ok===true,quota:r.quota===true,usage:r.usage||null,reportStatus:r.report?.status||null,blockerCode:knownBlocker(r.report?.blockerCode),exitCode:Number.isInteger(r.code)?r.code:null}});
  if(r.quota){b.quota=true;d.save(b);}
  if(r.signal||r.code===null){
    ticket(b,t,d,'backing-up',{manualRecovery:true,validation:validationFailure('INTERRUPTED')});
    await finish(b,t,d,'blocked',LIST.blocked,blockedComment(t,{state:'manual',quota:r.quota}));
    fail('Fin de processus Codex incertaine : aucune reprise automatique.');
  }
  let v;
  try{v=d.validate(t,r);}catch(error){v=validationError(error);}
  if(r.quota)v=validationFailure('QUOTA');
  if(r.quota||!v.ok){
    ticket(b,t,d,'backing-up',{validation:v});
    let stash;
    try{stash=d.backup(t);d.verify(b);}
    catch{
      // Do not touch the dirty files; if Trello is reachable, identify the block.
      ticket(b,t,d,'backing-up',{manualRecovery:true});
      await finish(b,t,d,'blocked',LIST.blocked,blockedComment(t,{state:'manual',quota:r.quota}));
      fail('Récupération manuelle du worktree requise.');
    }
    ticket(b,t,d,'backing-up',{stash:stash||null});
    await finish(b,t,d,'blocked',LIST.blocked,blockedComment(t,{state:stash?'stash':'clean',quota:r.quota}));
    return;
  }
  if(v.alreadyFixed){d.verify(b);ticket(b,t,d,'already-fixed',{validation:v});return;}
  await cardAt(t,d,[LIST.running]);ticket(b,t,d,'committing',{validation:v});
  const sha=d.commit(t,v.files);
  if(!SHA.test(sha)||sha===b.head)fail('Commit non confirmé.');
  b.head=sha;ticket(b,t,d,'committed',{sha});d.verify(b);
}
async function verifyPending(b,d){
  for(const t of b.tickets)if(['committed','already-fixed'].includes(t.phase))await cardAt(t,d,[LIST.running]);
}
async function notify(b,d,success){
  for(const t of b.tickets){
    if(['blocked','review','review-local','blocked-remote','done'].includes(t.phase))continue;
    if(d.stop())return false;
    const phase=success?(t.sha?'review':'review-local'):'blocked-remote';
    const dest=success?LIST.review:LIST.blocked;
    const p=b.publication;
    const message='[Agent IA] Lot '+b.id+'. '+(t.sha?'Commit : '+t.sha+'. Lint validé. ':'Déjà corrigé selon la vérification locale ; aucun commit. ')+
      (p?'PR : '+p.url+'. Vercel : '+p.status+'. '+(p.buildUrl?'Déploiement : '+p.buildUrl+'. ':''):'Aucun push ni PR. ')+
      (success?'Validation fonctionnelle et fusion manuelles.':'Build Preview en échec. Ne pas fusionner la PR. Consulter le déploiement Vercel ; résolution manuelle du lot requise.');
    await finish(b,t,d,phase,dest,message);
  }
  return true;
}
export async function advance(b,d){
  assertBatch(b);
  if(terminal.has(b.phase))return;
  if(b.tickets.some(t=>t.manualRecovery||t.phase==='commenting'))fail('État incertain : récupération manuelle obligatoire.');
  if(b.quota){d.log?.('Quota : lot suspendu. Utiliser --ack-quota après rétablissement.');return;}
  if(b.phase==='open'){
    if(!resumableOpen(b))fail('Ticket interrompu : aucune relance automatique.');
    d.verify(b);
    while(!d.stop()){
      const known=new Set([...d.known(),...b.tickets.map(t=>t.cardId)]);
      const plan=queuePlan(await d.api.queue(),known);
      const next=plan.find(p=>p.eligible);
      if(next){await develop(b,next.card,d);if(b.quota)return;continue;}
      // Queue freshly read, no eligible card: freeze the batch before publishing.
      if(d.stop())return;
      if(plan.length)d.log?.('Cartes non éligibles ignorées : compléter les descriptions / consulter les journaux.');
      await verifyPending(b,d);
      if(b.head!==b.base){d.verify(b);if(!d.lint())fail('Lint final du lot non validé : aucun push.');d.verify(b);}
      if(d.stop())return;
      if(queuePlan(await d.api.queue(),new Set([...d.known(),...b.tickets.map(t=>t.cardId)])).some(p=>p.eligible))continue;
      journal(b,d,'sealed');break;
    }
  }
  if(d.stop())return;
  if(b.phase==='sealed'&&b.head===b.base){
    journal(b,d,'notifying');
  }
  if(['sealed','pushing','creating-pr','waiting-vercel'].includes(b.phase)){
    d.verify(b);await verifyPending(b,d);
    let s=d.inspect(b);let p=batchPr(s.pr,b);
    if(p&&p.state!=='OPEN')fail('PR déjà fermée pendant publication.');
    if(!s.remoteSha){
      if(['creating-pr','waiting-vercel'].includes(b.phase)||p)fail('Branche distante disparue.');
      if(d.stop())return;
      if(s.dev!==b.base)fail('dev a avancé avant le push : nouvelle validation manuelle.');
      journal(b,d,'pushing');d.push(b);s=d.inspect(b);p=batchPr(s.pr,b);
    }
    if(s.remoteSha!==b.head)fail('Push non confirmé ou branche distante divergente.');
    if(!p){
      if(b.phase==='waiting-vercel'||s.dev!==b.base)fail('PR disparue ou dev avancé : arrêt.');
      if(d.stop())return;
      journal(b,d,'creating-pr');d.createPr(b);s=d.inspect(b);p=batchPr(s.pr,b);
    }
    if(!p||p.state!=='OPEN'||s.remoteSha!==b.head)fail('PR non confirmée.');
    const v=inspectVercel(p.statusCheckRollup);
    journal(b,d,'waiting-vercel',{publication:{pr:p.number,url:p.url,...v}});
    if(v.status==='pending'||d.stop())return;
    if(v.status==='success'&&p.mergeStateStatus==='DIRTY')fail('PR en conflit : intervention manuelle.');
    journal(b,d,'notifying');
  }
  if(b.phase==='notifying'){
    if(b.publication){
      const s=d.inspect(b),p=batchPr(s.pr,b);
      if(s.remoteSha!==b.head||!p||p.state!=='OPEN'||inspectVercel(p.statusCheckRollup).status!==b.publication.status)fail('Publication changée avant notification.');
    }
    const success=!b.publication||b.publication.status==='success';
    if(await notify(b,d,success))journal(b,d,b.publication?(success?'review':'blocked-remote'):'empty');
  }
  if(['review','blocked-remote'].includes(b.phase)&&!d.stop()){
    const s=d.inspect(b),p=batchPr(s.pr,b);
    if(!p)fail('PR du lot introuvable.');
    if(p.state==='OPEN'){d.log?.('En attente de validation/fusion humaine : '+p.url);return;}
    if(p.state==='CLOSED')fail('PR fermée sans fusion : résolution manuelle requise.');
    if(b.phase==='blocked-remote')fail('Lot Vercel en échec, réconciliation manuelle nécessaire.');
    const merged=d.merged(p,b);
    if(merged!=='success'){d.log?.('Déploiement dev après fusion : '+merged);return;}
    for(const t of b.tickets){
      if(t.phase==='done'||t.phase==='blocked')continue;
      if(d.stop())return;
      const c=await cardAt(t,d,[LIST.review,LIST.validated,LIST.done]);
      if(c.idList!==LIST.done)await d.api.move(t.cardId,c.idList,LIST.done);
      await cardAt(t,d,[LIST.done]);ticket(b,t,d,'done');
    }
    journal(b,d,'done');
  }
}

import assert from 'node:assert/strict';
import { BOARD, LIST, REPO, checkFiles, validationFailure, validationError, safeLintRules } from './trello-queue-core.mjs';
import { advance, assertBatch, blockedComment, squashEvidence } from './trello-batch-core.mjs';
const sha=n=>n.toString(16).padStart(40,'0');
const card=(n,pos=n)=>({id:n.toString(16).padStart(24,'0'),idShort:n,idBoard:BOARD,idList:LIST.ready,
  closed:false,pos,name:'Ticket '+n,desc:'Description de test suffisamment complète.'});
function mock({failAt=0,quota=0,backupFails=false,stopAt=0,pushFails=false,commentFails=false,already=0,vercel='SUCCESS',blockedCode=null,failValidation=null,cleanBackup=false,interrupted=0}={}){
  const cards=[card(2),card(1)],calls=[],comments=[],base=sha(100),id='20261220-120000-abcdef';
  let b={id,branch:'agent/trello-batch-'+id,base,head:base,phase:'open',tickets:[]};
  let head=base,remoteSha=null,pr=null,stopped=false,saved;
  const get=id=>cards.find(c=>c.id===id);
  const d={
    api:{queue:async()=>cards.filter(c=>c.idList===LIST.ready).map(c=>({...c})),
      read:async id=>({...get(id)}),move:async(id,from,to)=>{assert.equal(get(id).idList,from);get(id).idList=to;calls.push('move:'+get(id).idShort+':'+to);},
      comment:async (id,message)=>{calls.push('comment:'+get(id).idShort);comments.push({id,message});if(commentFails)throw Error('comment timeout');}},
    known:()=>[],stop:()=>stopped,save:x=>{saved=structuredClone(x);},verify:x=>{assertBatch(x);assert.equal(x.head,head);},
    codex:async t=>{calls.push('codex:'+t.idShort);assert.equal(t.base,head);if(t.idShort===stopAt)stopped=true;
      return {ok:t.idShort!==failAt&&t.idShort!==quota,quota:t.idShort===quota,code:t.idShort===interrupted?null:0,report:{status:t.idShort===already?'already_fixed':t.idShort===failAt&&blockedCode?'blocked':'ready',blockerCode:t.idShort===failAt?blockedCode:'none',summary:'SECRET_TEST_NE_PAS_PUBLIER'}};},
    validate:(t,r)=>t.idShort===failAt&&failValidation?failValidation:({ok:r.ok,alreadyFixed:r.report.status==='already_fixed',files:['src/app/page.js'],lintOk:r.ok}),
    backup:t=>{calls.push('stash:'+t.idShort);if(backupFails)throw Error('dirty');return cleanBackup?null:sha(900+t.idShort);},
    commit:t=>{calls.push('commit:'+t.idShort);head=sha(200+t.idShort);return head;},lint:()=>true,
    inspect:()=>({dev:base,remoteSha,pr:pr?{...pr,statusCheckRollup:[{__typename:'StatusContext',context:'Vercel',state:vercel,targetUrl:'https://vercel.com/drakinfers-projects/hakai-kousen/test1'}]}:null}),
    push:()=>{calls.push('push');remoteSha=head;if(pushFails)throw Error('push timeout');},
    createPr:x=>{calls.push('pr');pr={number:77,url:'https://github.com/'+REPO+'/pull/77',state:'OPEN',isDraft:false,isCrossRepository:false,baseRefName:'dev',headRefName:x.branch,headRefOid:x.head};},
    merged:()=> 'success'
  };
  return {d,cards,calls,comments,get b(){return b;},resume:()=>{b=structuredClone(saved);stopped=false;},setVercel:x=>{vercel=x;},merge:()=>{pr.state='MERGED';remoteSha=null;},clearStop:()=>{stopped=false;}};
}
export async function selfTest(){
  const m=mock();await advance(m.b,m.d);
  assert.deepEqual(m.calls.filter(x=>/^(codex|commit|push|pr)/.test(x)),['codex:1','commit:1','codex:2','commit:2','push','pr']);
  assert.equal(m.b.phase,'review');assert.equal(m.b.tickets[1].base,m.b.tickets[0].sha);
  assert.ok(m.cards.every(c=>c.idList===LIST.review));await advance(m.b,m.d);assert.equal(m.calls.filter(x=>x==='pr').length,1);
  const mergedSha=sha(1000),tree=sha(1001);
  const squashPr={...m.d.inspect().pr,state:'MERGED',mergeCommit:{oid:mergedSha}};
  const proof=squashEvidence(m.b,squashPr,{parents:[mergedSha,m.b.base],originalTree:tree,mergedTree:tree});
  assert.equal(proof.method,'explicit-squash');assert.equal(proof.head,m.b.head);
  assert.throws(()=>squashEvidence(m.b,squashPr,{parents:[mergedSha,m.b.base],originalTree:tree,mergedTree:sha(1002)}),/Contenu/);
  assert.throws(()=>squashEvidence(m.b,squashPr,{parents:[mergedSha,sha(1003)],originalTree:tree,mergedTree:tree}),/base/);
  assert.throws(()=>squashEvidence(m.b,{...squashPr,state:'OPEN'},{parents:[mergedSha,m.b.base],originalTree:tree,mergedTree:tree}),/éligible/);
  assert.throws(()=>squashEvidence(m.b,{...squashPr,headRefOid:sha(1004)},{parents:[mergedSha,m.b.base],originalTree:tree,mergedTree:tree}),/PR différente/);
  assert.throws(()=>assertBatch({...m.b,reconciliation:{...proof,head:sha(1005)}}),/incohérente/);
  console.log('Tests hors ligne : réconciliation squash explicite, base, contenu et PR vérifiés OK.');
  m.merge();await advance(m.b,m.d);assert.equal(m.b.phase,'done');assert.ok(m.cards.every(c=>c.idList===LIST.done));
  const dynamic=mock();dynamic.cards.splice(0,1);
  const original=dynamic.d.lint;let added=false;
  dynamic.d.lint=()=>{if(!added){added=true;dynamic.cards.push(card(3));}return original();};
  await advance(dynamic.b,dynamic.d);
  assert.deepEqual(dynamic.calls.filter(x=>/^(codex|commit|push|pr)/.test(x)),['codex:1','commit:1','codex:3','commit:3','push','pr']);
  const f=mock({failAt:1});await advance(f.b,f.d);assert.equal(f.b.tickets[0].phase,'blocked');assert.equal(f.b.tickets[1].base,f.b.base);assert.ok(f.calls.includes('stash:1'));assert.equal(f.b.phase,'review');
  const q=mock({quota:2});await advance(q.b,q.d);assert.equal(q.b.quota,true);assert.ok(!q.calls.includes('push'));await advance(q.b,q.d);assert.equal(q.calls.filter(x=>x.startsWith('codex:')).length,2);
  q.b.quota=false;await advance(q.b,q.d);assert.equal(q.b.phase,'review');assert.equal(q.b.tickets[1].phase,'blocked');
  const u=mock({failAt:1,backupFails:true});await assert.rejects(()=>advance(u.b,u.d),/manuelle/);assert.ok(!u.calls.includes('push'));await assert.rejects(()=>advance(u.b,u.d),/incertain/);
  const s=mock({stopAt:1});await advance(s.b,s.d);assert.equal(s.b.tickets[0].phase,'committed');assert.ok(!s.calls.includes('push'));s.clearStop();await advance(s.b,s.d);assert.equal(s.b.phase,'review');assert.equal(s.calls.filter(x=>x==='codex:1').length,1);
  const p=mock({pushFails:true,vercel:'PENDING'});await assert.rejects(()=>advance(p.b,p.d),/timeout/);p.resume();await advance(p.b,p.d);assert.equal(p.b.phase,'waiting-vercel');p.setVercel('SUCCESS');await advance(p.b,p.d);assert.equal(p.b.phase,'review');assert.equal(p.calls.filter(x=>x==='push').length,1);
  const v=mock({vercel:'FAILURE'});await advance(v.b,v.d);assert.equal(v.b.phase,'blocked-remote');assert.ok(v.cards.every(c=>c.idList===LIST.blocked));
  const c=mock({commentFails:true});await assert.rejects(()=>advance(c.b,c.d),/timeout/);c.resume();await assert.rejects(()=>advance(c.b,c.d),/incertain/);assert.equal(c.calls.filter(x=>x.startsWith('comment:')).length,1);
  const a=mock({already:1});await advance(a.b,a.d);assert.equal(a.b.tickets[0].phase,'review-local');assert.equal(a.b.tickets[0].sha,undefined);assert.equal(a.calls.filter(x=>x.startsWith('commit:')).length,1);
  const e=mock({already:1});e.cards.splice(0,1);await advance(e.b,e.d);assert.equal(e.b.phase,'empty');assert.ok(!e.calls.includes('push'));
  assert.throws(()=>checkFiles(['src/app/page.js','docs/agent-progress.md'],m.b.tickets[0]),/périmètre/);
  checkFiles(['src/app/page.js','docs/agent-tickets/trello-1-000001.md'],m.b.tickets[0]);

  // The actual Trello comments use a fixed vocabulary and differentiated reasons.
  const reason=mock({failAt:1,blockedCode:'data',failValidation:validationFailure('CODEX_BLOCKED'),cleanBackup:true});
  await advance(reason.b,reason.d);
  const msg=reason.comments.find(c=>c.id===card(1).id).message;
  assert.match(msg,/CODEX_BLOCKED/);assert.match(msg,/Prisma ou la base/);
  assert.match(msg,/aucune modification Git à sauvegarder/);assert.match(msg,/travail|worktree vérifié propre/);
  assert.match(msg,/Le lot peut continuer/);assert.ok(!msg.includes('SECRET_TEST_NE_PAS_PUBLIER'));
  assert.equal(reason.b.tickets[0].codex.blockerCode,'data');
  const lintFail=mock({failAt:1,failValidation:validationFailure('LINT_FAILED',{lintOk:false,lintRules:['react/jsx-key','SECRET_TEST_NE_PAS_PUBLIER']})});
  await advance(lintFail.b,lintFail.d);
  const lintMsg=lintFail.comments.find(c=>c.id===card(1).id).message;
  assert.match(lintMsg,/LINT_FAILED/);assert.match(lintMsg,/react\/jsx-key/);assert.match(lintMsg,/stash /);
  assert.ok(!lintMsg.includes('SECRET_TEST_NE_PAS_PUBLIER'));
  assert.match(q.comments.find(c=>c.id===card(2).id).message,/Quota.*détecté/);
  assert.match(u.comments.find(c=>c.id===card(1).id).message,/intervention manuelle/);
  const inter=mock({interrupted:1});await assert.rejects(()=>advance(inter.b,inter.d),/incertaine/);
  assert.match(inter.comments[0].message,/INTERRUPTED/);assert.ok(!inter.calls.includes('push'));
  assert.match(v.comments[0].message,/Ne pas fusionner/);
  assert.deepEqual(safeLintRules('Error: secret test  react/jsx-key\nWarning: test  no-undef\nError: test  TOKEN_TEST'),['react/jsx-key']);
  assert.equal(validationError(Error('Diff hors périmètre UI : validation humaine requise.')).code,'DIFF_SCOPE');
  assert.equal(validationError(Error('SECRET_TEST_NE_PAS_PUBLIER')).code,'VALIDATION_UNCERTAIN');
  const unsafe=blockedComment({...reason.b.tickets[0],validation:{code:'SECRET_TEST_NE_PAS_PUBLIER'},codex:{blockerCode:'SECRET_TEST_NE_PAS_PUBLIER',reportStatus:'SECRET_TEST_NE_PAS_PUBLIER'},stash:'SECRET_TEST_NE_PAS_PUBLIER'},{state:'stash'});
  assert.ok(!unsafe.includes('SECRET_TEST_NE_PAS_PUBLIER'));assert.match(unsafe,/VALIDATION_UNCERTAIN/);
  console.log('Tests hors ligne : commentaires différenciés, codes de blocage, lint, quota, récupération et absence de texte sensible OK.');
  console.log('Tests hors ligne : deux tickets / un push / une PR, ordre des commits, échec isolé, quota, arrêt, reprise, Vercel, fusion et absence de doublons OK.');
}

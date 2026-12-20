// HakaiKousen — unique branche et PR par lot, un commit par ticket réussi.
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { setTimeout as sleep } from 'node:timers/promises';
import { LIST, REPO, SHA, DONE, queuePlan, checkFiles, checkTextDiff, inspectVercel } from './trello-queue-core.mjs';
import { ROOT, WORKTREE, PILOT_CARD, localDir, jsonFile, loadAuth, createApi, git, gh, verifyDirs, clean, noEnv,
  codexEntry, runCodex, lint, changes, validate, commit, zlist, sameFiles, codexEnv, stamp, listJobs, lockDir,
  pilotLock, acquire, selfTest as oldTests } from './trello-queue-worker.mjs';
import { BATCH_ID, assertBatch, batchPr, terminal, resumableOpen, advance, squashEvidence } from './trello-batch-core.mjs';
import { selfTest } from './trello-batch-test.mjs';

const fail=message=>{throw Error(message);};
const folder=()=>path.join(localDir(),'batch-jobs');
const marker=()=>path.join(lockDir(),'stop-requested');
const repoArg=['--repo','github.com/'+REPO];
const fields='number,url,state,isDraft,isCrossRepository,baseRefName,headRefName,headRefOid,statusCheckRollup,mergeCommit,mergeStateStatus';
function save(b){
  assertBatch(b);fs.mkdirSync(folder(),{recursive:true});
  const file=path.join(folder(),b.id+'.json'),tmp=file+'.'+process.pid+'.tmp';
  const fd=fs.openSync(tmp,'w');
  try{fs.writeFileSync(fd,JSON.stringify(b,null,2),'utf8');fs.fsyncSync(fd);}finally{fs.closeSync(fd);}
  fs.renameSync(tmp,file);
}
function batches(){
  if(!fs.existsSync(folder()))return [];
  return fs.readdirSync(folder()).filter(f=>BATCH_ID.test(f.slice(0,-5))&&f.endsWith('.json')).sort().map(f=>{
    const b=assertBatch(jsonFile(path.join(folder(),f)));
    if(f!==b.id+'.json')fail('Journal associé à un autre lot.');
    return b;
  });
}
function activeBatch(){
  const active=batches().filter(b=>!terminal.has(b.phase));
  if(active.length>1)fail('Plusieurs lots inachevés : intervention manuelle.');
  return active[0]||null;
}
function known(){return [PILOT_CARD,...listJobs().map(j=>j.cardId),...batches().flatMap(b=>b.tickets.map(t=>t.cardId))];}
function checkLegacy(){
  if(listJobs().some(j=>!DONE.has(j.phase)))fail('Ancien worker : ticket inachevé. Traiter avant le lot.');
  const prs=JSON.parse(gh(['pr','list',...repoArg,'--base','dev','--state','open','--limit','100','--json','number,headRefName']));
  if(!Array.isArray(prs)||prs.length>=100)fail('Liste de PR non vérifiable.');
  if(prs.some(p=>/^agent\/trello-/.test(p.headRefName)))fail('Une PR agent historique est encore ouverte : fusionner ou fermer manuellement avant le lot.');
}
function checkRoot(){
  verifyDirs();noEnv();
  if(git(['branch','--show-current'],ROOT)!=='dev'||git(['status','--porcelain=v1','--untracked-files=all'],ROOT))fail('Dépôt principal : dev propre requis.');
  if(JSON.parse(gh(['repo','view','github.com/'+REPO,'--json','nameWithOwner'])).nameWithOwner!==REPO)fail('Dépôt GitHub incorrect.');
}
function syncDev(){
  checkRoot();
  const scriptFiles=['scripts/trello-batch-worker.mjs','scripts/trello-batch-core.mjs','scripts/trello-batch-test.mjs','scripts/trello-queue-worker.mjs','scripts/trello-queue-core.mjs'];
  const loaded=scriptFiles.map(f=>git(['rev-parse','HEAD:'+f],ROOT));
  git(['fetch','--no-tags','--no-recurse-submodules','origin','refs/heads/dev:refs/remotes/origin/dev'],ROOT);
  const base=git(['rev-parse','refs/remotes/origin/dev'],ROOT);
  if(!SHA.test(base))fail('dev distante non vérifiée.');
  git(['merge','--ff-only','refs/remotes/origin/dev'],ROOT);
  if(git(['rev-parse','HEAD'],ROOT)!==base)fail('dev local diverge de dev distante.');
  for(const [i,f] of scriptFiles.entries()){
    // Do not execute stale automation if dev changed the worker while it was watching.
    if(loaded[i]!==git(['rev-parse',base+':'+f],ROOT)||git(['hash-object','--',f],ROOT)!==loaded[i])fail('Worker différent de dev : redémarrage nécessaire.');
  }
  const rules=git(['show',base+':AGENTS.md'],ROOT);
  if(!['## Database','## Prisma','## Security','## Environment variables','agent/trello-batch-*'].every(x=>rules.includes(x)))fail('AGENTS.md incomplet ou lot non autorisé.');
  if(git(['rev-parse','HEAD:package-lock.json'])!==git(['rev-parse',base+':package-lock.json']))fail('Lockfile changé : mettre à jour les dépendances du worktree manuellement.');
  return base;
}
function login(){
  const entry=codexEntry();
  const status=spawnSync(process.execPath,[entry,'login','status'],{env:codexEnv(),encoding:'utf8',windowsHide:true,timeout:30000,stdio:['ignore','pipe','pipe']});
  if(status.error||status.status!==0||!/Logged in using ChatGPT/i.test(String(status.stdout||'')+String(status.stderr||'')))fail('Codex doit être connecté avec ChatGPT.');
  return entry;
}
function refs(b){
  if(!BATCH_ID.test(b.id)||b.branch!=='agent/trello-batch-'+b.id)fail('Branche lot non vérifiée.');
  const dev='refs/heads/dev', feature='refs/heads/'+b.branch, result=new Map();
  for(const line of git(['ls-remote','--heads','origin',dev,feature]).split(/\r?\n/).filter(Boolean)){
    const [sha,ref,...extra]=line.split(/\s+/);
    if(!SHA.test(sha)||extra.length||![dev,feature].includes(ref)||result.has(ref))fail('Références distantes incohérentes.');
    result.set(ref,sha);
  }
  if(!result.has(dev))fail('dev distante absente.');
  return {dev:result.get(dev),remoteSha:result.get(feature)||null};
}
function inspect(b){
  const r=refs(b);
  if(r.remoteSha&&r.remoteSha!==b.head)fail('Branche distante divergente : aucune réécriture.');
  const prs=JSON.parse(gh(['pr','list',...repoArg,'--head',b.branch,'--state','all','--limit','100','--json',fields]));
  if(!Array.isArray(prs)||prs.length>1)fail('PR ambiguë.');
  const pr=batchPr(prs[0],b);
  if(pr&&pr.state==='OPEN'&&!r.remoteSha)fail('PR ouverte sans branche distante.');
  return {...r,pr};
}
function verify(b){
  assertBatch(b);verifyDirs();noEnv();clean();
  if(git(['branch','--show-current'])!==b.branch||git(['rev-parse','HEAD'])!==b.head)fail('Branche ou HEAD du lot changé.');
  const shas=git(['rev-list','--reverse',b.base+'..'+b.head]).split(/\r?\n/).filter(Boolean);
  if(JSON.stringify(shas)!==JSON.stringify(b.tickets.filter(t=>t.sha).map(t=>t.sha)))fail('Historique du lot non conforme.');
  for(const t of b.tickets.filter(t=>t.sha)){
    const files=zlist(['diff','--name-only','-z',t.base,t.sha]);
    if(git(['rev-parse',t.sha+'^'])!==t.base||!sameFiles(files,t.validation.files))fail('Commit hors périmètre.');
    checkFiles(files,t);git(['diff','--check',t.base,t.sha]);
    checkTextDiff(git(['diff','--no-ext-diff','--no-textconv','--unified=0',t.base,t.sha]));
  }
}
function backup(t){
  // Only a known, verified task diff can be stashed. No reset, clean or drop.
  const files=changes(t,{forBackup:true});
  if(!files.length){clean();return null;}
  const old=git(['stash','list','-1','--format=%H']);
  git(['stash','push','--include-untracked','-m','HakaiKousen batch '+t.batchId+' ticket '+t.cardId,'--',...files.map(f=>':(literal)'+f)]);
  const sha=git(['stash','list','-1','--format=%H']);
  if(!SHA.test(sha)||sha===old||git(['rev-parse',sha+'^1'])!==t.base)fail('Sauvegarde non confirmée.');
  const tracked=zlist(['diff','--name-only','-z',t.base,sha]);
  // The untracked parent may not exist when the task has only tracked changes.
  const parents=git(['rev-list','--parents','-n','1',sha]).split(/\s+/);
  const untracked=parents.length===4?zlist(['ls-tree','-r','--name-only','-z',parents[3]]):[];
  if(!sameFiles([...new Set([...tracked,...untracked])],files))fail('Sauvegarde incomplète : ne pas poursuivre.');
  clean();return sha;
}
function merged(p,b,explicitSquash=false){
  const sha=p.mergeCommit?.oid;
  if(!SHA.test(sha||''))fail('Commit de fusion non vérifié.');
  checkRoot();
  git(['fetch','--no-tags','--no-recurse-submodules','origin','refs/heads/dev:refs/remotes/origin/dev'],ROOT);
  git(['merge-base','--is-ancestor',sha,'refs/remotes/origin/dev'],ROOT);
  let evidence=null;
  if(explicitSquash){
    // Validate the original local commit chain and exact content of the merged commit.
    verify(b);
    evidence=squashEvidence(b,p,{
      parents:git(['rev-list','--parents','-n','1',sha],ROOT).split(/\s+/),
      originalTree:git(['rev-parse',b.head+'^{tree}'],ROOT),
      mergedTree:git(['rev-parse',sha+'^{tree}'],ROOT),
    });
  }else{
    // Default remains strict: ticket SHAs must be preserved in the merged history.
    git(['merge-base','--is-ancestor',b.head,sha],ROOT);
  }
  const statuses=JSON.parse(gh(['api','--hostname','github.com','repos/'+REPO+'/commits/'+sha+'/status']));
  if(statuses.sha!==sha||!Array.isArray(statuses.statuses))fail('Statut du commit dev non vérifiable.');
  const result=inspectVercel(statuses.statuses.map(s=>({__typename:'StatusContext',context:s.context,state:String(s.state).toUpperCase(),targetUrl:s.target_url})));
  if(evidence&&result.status==='success'){
    // Keep an auditable record BEFORE Trello cards can move to Done. Never modify old ticket SHAs.
    b.reconciliation={...evidence,checkedAt:stamp(),buildUrl:result.buildUrl};
    save(b);console.log('Réconciliation squash : contenu identique, PR fusionnée sur dev, Vercel réussi.');
  }
  return result.status;
}
function newBatch(){
  clean();checkLegacy();const base=syncDev();login();
  if(!/^agent\/trello-/.test(git(['branch','--show-current'])))fail('Branche initiale du worktree non autorisée.');
  const now=stamp().replace(/[-:]/g,'');
  const id=now.slice(0,8)+'-'+now.slice(9,15)+'-'+randomBytes(3).toString('hex');
  const b={id,branch:'agent/trello-batch-'+id,base,head:base,phase:'preparing',tickets:[],createdAt:stamp()};
  assertBatch(b);
  const r=refs(b);
  if(r.dev!==base||r.remoteSha||git(['branch','--list',b.branch]))fail('Branche déjà présente ou dev a changé.');
  save(b);git(['switch','-c',b.branch,base]);verify(b);b.phase='open';save(b);return b;
}
const pause=async(ms,stop)=>{for(let i=0;i<ms&&!stop();i+=1000)await sleep(1000);};
async function main(){
  const [mode='--help',...rest]=process.argv.slice(2);
  if(mode==='--reconcile-squash'){
    if(rest.length!==1||!BATCH_ID.test(rest[0]))fail('Usage : --reconcile-squash <identifiant-lot>');
  }else if(rest.length||!['--help','--self-test','--plan','--preflight','--status','--run-once','--resume','--watch','--request-stop','--ack-quota'].includes(mode))fail('Option inconnue.');
  if(mode==='--help')return console.log('Lots Trello : --self-test | --plan | --preflight | --status | --run-once | --resume | --watch | --request-stop | --ack-quota | --reconcile-squash <identifiant-lot>');
  if(mode==='--self-test'){await oldTests();return selfTest();}
  if(process.platform!=='win32')fail('Ce worker utilise le compte Windows local.');
  if(mode==='--status'){
    console.log('Verrou : '+(fs.existsSync(lockDir())?'présent':'absent'));
    return console.log(JSON.stringify(batches(),null,2));
  }
  if(mode==='--request-stop'){
    if(!fs.existsSync(lockDir()))return console.log('Aucun worker verrouillé.');
    // Prevent a stop request against the historical per-ticket worker.
    const owner=jsonFile(path.join(lockDir(),'owner.json'));
    if(owner.mode!=='batch')fail('Le verrou appartient à un autre worker.');
    fs.writeFileSync(marker(),'stop','utf8');return console.log('Arrêt demandé. Attendre la fin du ticket et la libération du verrou.');
  }
  if(fs.existsSync(lockDir())||fs.existsSync(pilotLock()))fail('Worker verrouillé. Vérifier son état, ne pas supprimer automatiquement le verrou.');
  if(mode==='--ack-quota'){
    acquire();
    try{
      const b=activeBatch();
      if(!b?.quota||b.phase!=='open'||!resumableOpen(b)||b.tickets.some(t=>t.manualRecovery))fail('Quota non réarmable automatiquement.');
      verify(b);login();b.quota=false;save(b);return console.log('Quota réarmé manuellement, aucun ticket relancé.');
    }finally{fs.rmSync(lockDir(),{recursive:true,force:true});}
  }
  const api=createApi(loadAuth());
  const plan=async()=>queuePlan(await api.queue(),new Set(known()));
  if(mode==='--plan'||mode==='--preflight'){
    if(mode==='--preflight'){checkRoot();clean();login();if(!activeBatch())checkLegacy();}
    const p=(await plan()).map(x=>({id:x.card.id,idShort:x.card.idShort,title:x.card.name,eligible:x.eligible,reason:x.reason}));
    console.log(JSON.stringify({active:activeBatch()?.id||null,tickets:p},null,2));
    return console.log('Simulation : aucune écriture Git/Trello ni appel IA.');
  }
  acquire();
  let stopped=false;
  const onStop=()=>{stopped=true;console.log('Arrêt demandé : finir le ticket, aucune nouvelle tâche ni publication.');};
  process.on('SIGINT',onStop);process.on('SIGTERM',onStop);
  try{
    fs.writeFileSync(path.join(lockDir(),'owner.json'),JSON.stringify({pid:process.pid,at:stamp(),mode:'batch'}),'utf8');
    const stop=()=>stopped||fs.existsSync(marker());
    const d={api,save,known,stop,log:console.log,verify,validate,commit,backup,lint,inspect,merged:(p,b)=>merged(p,b,mode==='--reconcile-squash'),
      codex:(t,c)=>runCodex(login(),t,c),
      push:b=>{verify(b);const s=inspect(b);if(s.dev!==b.base||s.remoteSha||s.pr)fail('État distant changé avant push.');
        git(['push','--no-follow-tags','origin',b.head+':refs/heads/'+b.branch]);},
      createPr:b=>{const s=inspect(b);if(s.dev!==b.base||s.remoteSha!==b.head||s.pr)fail('État distant changé avant PR.');
        const body='Lot '+b.id+' — un commit par ticket. Validation fonctionnelle et fusion manuelles (merge commit, pas squash).\n\n'+
          b.tickets.filter(t=>t.sha).map(t=>'- Trello #'+t.idShort+' : '+t.cardId+' — '+t.sha).join('\n');
        gh(['pr','create',...repoArg,'--base','dev','--head',b.branch,'--title','HakaiKousen — lot Trello '+b.id,'--body',body]);}};
    if(mode==='--reconcile-squash'){
      const b=activeBatch();
      if(!b||b.id!==rest[0]||b.phase!=='review'||b.quota||b.publication?.status!=='success')
        fail('Seul le lot actif en revue, explicitement identifié, peut être réconcilié.');
      checkRoot();verify(b);
      const p=inspect(b).pr;
      if(!p||p.state!=='MERGED')fail('PR du lot non fusionnée : aucune réconciliation.');
      if(stop())return;
      // This call cannot develop, commit, push or create a PR: phase must be review.
      await advance(b,{...d,codex:()=>fail('Codex interdit pendant la réconciliation.'),commit:()=>fail('Commit interdit.'),push:()=>fail('Push interdit.'),createPr:()=>fail('Création de PR interdite.')});
      console.log('Lot : '+b.id+' ('+b.phase+').');return;
    }
    do{
      if(stop())break;
      let b=activeBatch();
      if(!b){
        if(mode==='--resume'){console.log('Aucun lot à reprendre.');break;}
        if((await plan()).some(p=>p.eligible)&&!stop())b=newBatch();
        else console.log('Aucun nouveau ticket éligible.');
      }
      if(b){
        if(b.phase==='preparing')fail('Préparation interrompue : intervention manuelle.');
        await advance(b,d);
        if(mode!=='--watch'){
          for(let i=0;i<10&&b.phase==='waiting-vercel'&&!stop();i++){await pause(30_000,stop);if(!stop())await advance(b,d);}
        }
        if(b.quota)break;
        if(!terminal.has(b.phase))console.log('Lot conservé : '+b.id+' ('+b.phase+').');
      }
      if(mode==='--watch'&&!stop())await pause(60_000,stop);
    }while(mode==='--watch'&&!stop());
  }finally{
    process.removeListener('SIGINT',onStop);process.removeListener('SIGTERM',onStop);
    fs.rmSync(lockDir(),{recursive:true,force:true});console.log('Worker arrêté.');
  }
}
main().catch(e=>{console.error('Arrêt : '+e.message);process.exitCode=1;});

# HakaiKousen — Guide des commandes de l’agent IA

Ce guide concerne le worker Trello **par lots**, installé le 20 décembre 2026. Il sert de référence pour le pilotage, les validations et la récupération après interruption. Les commandes sont écrites pour Windows PowerShell.

> Le test réel avec deux tickets reste à effectuer. Le démarrage automatique avec Windows n'est pas encore configuré.

## 1. Environnement de travail

| Élément | Valeur |
|---|---|
| Dépôt principal | `G:\Hakaikousen\HakaiKousen` |
| Worktree réservé à Codex | `G:\Hakaikousen\HakaiKousenAgent` |
| Dépôt GitHub | `Drakinfer/HakaiKousen` |
| Branche d'intégration | `dev` |
| Branches des lots | `agent/trello-batch-<date>-<heure>-<suffixe>` |
| Worker à lancer | `scripts/trello-batch-worker.mjs` |
| Modèle configuré | `gpt-6.2-sol` |
| Journaux locaux | `%LOCALAPPDATA%\HakaiKousenAgent\batch-jobs` |

Lancer toutes les commandes du worker depuis le dépôt principal :

```powershell
cd G:\Hakaikousen\HakaiKousen
```

Le dépôt principal doit être sur `dev`, sans changements Git non committés. Le worktree de l'agent doit être propre, disposer de ses dépendances et ne contenir aucun fichier `.env*` hormis le modèle `.env.example`. Ne pas supprimer les secrets : déplacer les éventuels fichiers de développement dans un emplacement sûr avant un lancement d'agent, sans les afficher. Les identifiants de Trello sont stockés sous la forme chiffrée déjà configurée et liés au compte Windows.

Le worker ne doit pas être exécuté en parallèle avec les anciens scripts `trello-worker.mjs` ou `trello-queue-worker.mjs`. Ne pas travailler manuellement dans le worktree pendant qu'il tourne.

## 2. Fonctionnement de Trello et Git

| Colonne | Signification |
|---|---|
| Backlog | Ticket à préparer, hors file d'exécution. |
| Prêt IA | Autorisation de traiter le ticket, dans le périmètre UI autorisé. |
| En cours IA | Développement en cours ou résultat local conservé jusqu'à la publication du lot. |
| Bloqué IA | Ticket en échec ou lot en échec sur Vercel ; examiner les journaux. |
| A valider | Résultat disponible pour la revue humaine. Normalement, PR publiée et build Preview réussi ; exception : ticket déjà corrigé sans commit. |
| Validé | Statut renseigné manuellement après validation fonctionnelle. |
| Terminé | Pour les tickets associés à un lot publié, fusion vérifiée sur dev et build Vercel de la fusion réussi. |

Le worker traite les tickets éligibles dans l'ordre Trello (du haut vers le bas). Une description contient au moins 20 caractères utiles et au plus 12 000 caractères ; titre non vide de 300 caractères maximum. Les cartes modèles, archivées et déjà connues des journaux ne sont pas retraitées automatiquement. Une carte peut être éligible selon `--plan` mais être refusée ensuite si son contenu ou ses modifications sont hors périmètre.

Un lot comprend :
1. Une nouvelle branche depuis la dernière version de `dev`.
2. Un développement et un commit par ticket réussi nécessitant une modification.
3. Une relecture de la file après chaque ticket et avant de clôturer le lot. Une carte ajoutée avant la clôture peut donc être intégrée à ce même lot.
4. Un lint global, un push et une PR vers `dev` quand il ne reste plus de ticket éligible.
5. Le contrôle Vercel Preview et la mise à jour des cartes.
6. La validation humaine et la fusion manuelle avec un **merge commit**.
7. Le contrôle Vercel du commit de fusion sur `dev`, puis le passage à Terminé.

Il n'y a qu'un lot actif à la fois. Un lot sans modification à publier ne produit ni push ni PR. Les cartes déjà corrigées peuvent être envoyées en revue sans commit. Un nouveau lot ne démarre qu'après la clôture du précédent. Un lot dont la PR est ouverte attend la fusion humaine ; un lot dont la PR a été fermée sans fusion ou qui a échoué sur Vercel peut nécessiter une intervention manuelle.

**Aucun push direct sur dev, preProd ou main ; aucune fusion automatique ; aucun accès local aux bases de données, Blob ou Resend par ce worker.** Les déploiements GitHub/Vercel utilisent l'isolation d'environnement déjà configurée. Vérifier cette isolation si la configuration change.

## 3. Toutes les commandes du worker

Toutes les commandes ci-dessous sont réellement prises en charge par la version par lots. L'option `--help` affiche également la liste.

| Commande à ajouter après `node scripts/trello-batch-worker.mjs` | Rôle | Effets |
|---|---|---|
| `--help` | Aide | Aucun. |
| `--self-test` | Tests hors ligne du code de l'automatisation | Aucun appel à Codex, Trello ou GitHub. |
| `--plan` | Liste des cartes de Prêt IA, éligibilité et lot actif | Lecture de Trello et des journaux. |
| `--preflight` | Contrôle des chemins, dépôts, état Git, dépendances présentes, connexion Codex, anciens lots et file | Vérifications locales et lectures des services ; aucun développement IA ni écriture Git/Trello. |
| `--run-once` | Exécuter un cycle de lot ou avancer le lot actif | Codex, commits, push, PR et mises à jour Trello selon la phase. |
| `--watch` | Surveiller la file en continu, avec une pause de 60 s entre cycles | Même automatisation, répétée tant que le worker tourne. |
| `--status` | Afficher le verrou et tous les journaux de lot | Lecture locale, possible pendant un traitement. |
| `--resume` | Avancer le lot actif au dernier point sûr, y compris développer des tickets restants s'il est encore ouvert | Peut effectuer des écritures ou lancer Codex. Ne crée pas de nouveau lot si aucun n'est actif. |
| `--request-stop` | Demander un arrêt propre au worker actif | Écrit une demande d'arrêt locale. N'interrompt pas brutalement Codex. |
| `--ack-quota` | Lever la suspension de quota après rétablissement | Réarme le lot uniquement si son état et son worktree sont vérifiables. Ne lance pas Codex. |

### 3.1. Aide et vérifications sans consommation IA

```powershell
node scripts/trello-batch-worker.mjs --help
node scripts/trello-batch-worker.mjs --self-test
node scripts/trello-batch-worker.mjs --plan
node scripts/trello-batch-worker.mjs --preflight
```

Un plan vide (`"tickets": []`) signifie que rien ne se trouve dans la colonne Prêt IA après filtrage des modèles et cartes archivées. `"eligible": false` signale une carte à compléter ou déjà connue. Le préflight ne garantit pas que Codex pourra réussir chaque ticket, ni que Vercel réussira son build.

### 3.2. Lancer un lot (commande recommandée pour la recette)

```powershell
node scripts/trello-batch-worker.mjs --run-once
```

Cette commande traite les cartes éligibles du lot, pas seulement la première. Elle peut consommer le quota Codex de l'abonnement et déclencher un déploiement Preview via GitHub. Les tickets ajoutés avant la clôture du lot peuvent aussi être traités.

Après publication, elle effectue jusqu'à dix attentes de 30 secondes pour Vercel si le statut reste en attente. Si la PR demeure ouverte ou le build en attente, elle conserve le journal et s'arrête. Un prochain `--resume` pourra avancer le même lot.

### 3.3. Surveillance continue (après la recette réelle)

```powershell
node scripts/trello-batch-worker.mjs --watch
```

Le terminal reste ouvert. Lorsqu'il ne traite pas de ticket, le worker attend entre deux cycles ; une interrogation sans développement ne lance pas Codex. Pendant une PR ouverte, il attend la validation/fusion plutôt que de créer un second lot. Le worker ne continue pas si Windows est arrêté. Le lancement automatique à l'ouverture de session reste à configurer.

### 3.4. Consulter l'état

```powershell
node scripts/trello-batch-worker.mjs --status
```

Le JSON affiche l'identifiant du lot, `branch`, `base`, `head`, la phase, les tickets, leurs SHA de commit, le résultat de validation et, si publiée, l'URL de PR ainsi que le statut Vercel. Les données d'usage, lorsqu'elles sont disponibles, sont des compteurs de tokens et non une facture ni une mesure exacte du quota restant.

### 3.5. Reprendre le lot actif

```powershell
node scripts/trello-batch-worker.mjs --status
node scripts/trello-batch-worker.mjs --resume
```

À utiliser après une simple attente Vercel, un arrêt propre ou une fusion manuelle. Le worker vérifie l'état local et distant, évite de relancer les tickets déjà enregistrés et n'ouvre pas une seconde PR lorsque la première est retrouvée.

Si une interruption s'est produite pendant une opération dont l'issue est incertaine (commit, commentaire, Codex en cours, etc.), la reprise automatique peut être refusée. Ne pas modifier le journal pour contourner ce refus.

### 3.6. Réarmer après épuisement du quota

Attendre le rétablissement réel du quota affiché par Codex/ChatGPT. Puis :

```powershell
node scripts/trello-batch-worker.mjs --status
node scripts/trello-batch-worker.mjs --ack-quota
node scripts/trello-batch-worker.mjs --resume
```

`--ack-quota` ne vérifie pas le nombre de tokens restants et ne recharge pas le quota : c'est une confirmation manuelle que la suspension peut être levée. Le worker vérifie aussi la connexion Codex et la cohérence du worktree. Les tickets bloqués ne sont pas relancés automatiquement. Pour demander une nouvelle tentative, préparer une nouvelle carte (par exemple une copie corrigée), après avoir examiné la cause de l'échec et la sauvegarde éventuelle.

## 4. Recette réelle avec deux tickets

1. Vérifier que la PR d'installation du worker est fusionnée dans `dev`, que la PR historique #65 est clôturée et que les anciens workers sont arrêtés.
2. Synchroniser `dev` avec les commandes de la section 7.
3. Placer exactement deux petites tâches UI indépendantes dans Prêt IA. Aucun autre ticket éligible ne doit s'y trouver pendant cette recette. Ne pas utiliser de tickets de base de données, API, rôles, migrations, secrets ou dépendances.
4. Examiner le plan et le préflight :

```powershell
node scripts/trello-batch-worker.mjs --plan
node scripts/trello-batch-worker.mjs --preflight
```

Les deux cartes doivent apparaître avec `"eligible": true`. Exemple de description à adapter à une vraie tâche :

```text
Objectif : corriger le libellé d'un bouton sur une page existante.
Résultat attendu : afficher le nouveau libellé exact.
Critères : le bouton conserve son action, son accessibilité et son rendu mobile.
Périmètre : uniquement le composant UI concerné.
```

5. Lancer puis attendre la fin du cycle :

```powershell
node scripts/trello-batch-worker.mjs --run-once
node scripts/trello-batch-worker.mjs --status
```

6. Vérifier les résultats : deux SHA distincts, même branche, une PR, lint validé, Vercel réussi et les deux cartes dans A valider. Si un ticket était déjà corrigé, aucun commit n'est attendu pour lui ; si un ticket échoue, vérifier le scénario de blocage plutôt que de considérer la recette nominale comme réussie.
7. Examiner la PR et tester les fonctionnalités sur son URL Preview (voir section 8).
8. Après validation, déplacer les cartes dans Validé. Fusionner la PR avec **Create a merge commit** sur GitHub, attendre le build de `dev`, puis lancer `--resume` pour faire passer les cartes en Terminé.

Ne pas fusionner la PR si une fonctionnalité est incorrecte. Ne pas modifier ou rebaser la branche active du lot sans plan de récupération : le worker attend exactement les SHA enregistrés.

## 5. Arrêt propre et redémarrage du PC

### Avant d'éteindre Windows

Depuis un second terminal PowerShell (en laissant ouvert celui de l'agent) :

```powershell
cd G:\Hakaikousen\HakaiKousen
node scripts/trello-batch-worker.mjs --request-stop
node scripts/trello-batch-worker.mjs --status
```

Attendre l'affichage `Worker arrêté.` dans le terminal de l'agent, puis vérifier :

```powershell
node scripts/trello-batch-worker.mjs --status
git -C "G:\Hakaikousen\HakaiKousenAgent" status --short --branch
```

Le verrou doit être absent. Le worker finit normalement le ticket courant jusqu'à un point sûr, sans commencer un nouveau ticket ni lancer une publication supplémentaire après la prise en compte de l'arrêt. Une action réseau ou Git déjà engagée peut se terminer. En cas d'état incertain, les fichiers et journaux doivent être préservés pour une récupération manuelle.

Éviter de fermer le terminal, d'utiliser le gestionnaire des tâches ou de couper l'alimentation pendant une opération. Préférer `--request-stop` à Ctrl+C : Ctrl+C peut aussi interrompre le processus enfant selon la console Windows.

### Après redémarrage

```powershell
cd G:\Hakaikousen\HakaiKousen
node scripts/trello-batch-worker.mjs --status
```

Si le verrou est absent et le lot en attente à un point sûr :

```powershell
node scripts/trello-batch-worker.mjs --resume
```

Après la recette finale, `--watch` peut aussi reprendre le lot à son point sûr et continuer à surveiller la file. Ne pas relancer une deuxième instance si un worker tourne déjà.

## 6. Dépannage et journaux

### Examiner les fichiers locaux sans afficher les identifiants

```powershell
$agentDir = Join-Path $env:LOCALAPPDATA "HakaiKousenAgent"

Get-ChildItem (Join-Path $agentDir "batch-jobs") -Filter *.json
Get-ChildItem (Join-Path $agentDir "queue-jobs") -Filter *.json
```

La commande privilégiée reste `--status`. Les fichiers JSON de lot contiennent les étapes, les commit SHA, les éventuelles sauvegardes Git, les rapports de validation et les références distantes. Les résultats détaillés de Codex sont également enregistrés sous `queue-<id-carte>-result.json` dans le dossier local de l'agent. Consulter uniquement le fichier correspondant à la carte souhaitée.

**Ne jamais afficher, partager ni versionner `trello.xml`, les fichiers d'identifiants, les fichiers .env ou le contenu de l'authentification Codex/GitHub.**

### Erreurs fréquentes

| Symptôme | Action |
|---|---|
| Aucun ticket éligible | Vérifier la colonne Prêt IA, la description et les journaux d'exécution précédente. |
| Worktree non propre | Examiner le diff et préserver les modifications. Ne pas réinitialiser automatiquement. |
| Identifiants/config Codex du worktree | Mettre de côté les fichiers locaux concernés en sécurité ; ne pas les supprimer ou les partager. |
| Dépôt principal non propre | Terminer le travail humain ; committer ou sauvegarder les changements après vérification. |
| Ancienne PR d'agent ouverte | Terminer la validation et la fusion de cette PR ou la fermer manuellement après décision. |
| dev a avancé avant le push ou la PR | Conserver la branche et le lot ; réconciliation manuelle nécessaire. |
| Vercel en attente | Vérifier le build, puis `--resume`. |
| Échec Vercel | Ne pas fusionner ; inspecter le build et le lot bloqué. La résolution nécessite une intervention manuelle. |
| Quota | Attendre le rétablissement ; `--ack-quota` puis `--resume` si l'état est sûr. |
| Lock présent après interruption / état incertain | Identifier le processus et préserver les journaux. Ne pas effacer le verrou à l'aveugle. |
| PR modifiée, squashée ou fermée sans fusion | Arrêt de réconciliation possible ; conserver les SHA et demander une procédure adaptée. |
| Worker différent de dev | Le dépôt principal a changé les scripts : redémarrer avec la version synchronisée après contrôle de l'état. |

Pour inspecter le worktree :

```powershell
$worktree = "G:\Hakaikousen\HakaiKousenAgent"
git -C $worktree status --short --branch
git -C $worktree diff --stat
git -C $worktree diff --check
git -C $worktree log -8 --oneline
git -C $worktree stash list
```

Afficher le diff si nécessaire (uniquement en local et après contrôle de l'absence de secrets) :

```powershell
git -C $worktree diff
```

Les modifications d'un ticket en échec peuvent être mises de côté dans un stash vérifié lorsque c'est sûr. Consulter une sauvegarde particulière sans l'appliquer :

```powershell
git -C $worktree stash list
git -C $worktree stash show --include-untracked --stat 'stash@{0}'
```

Remplacer `stash@{0}` par la référence réellement identifiée dans la liste. Une sauvegarde de ticket peut contenir des changements non validés ; ne pas l'appliquer dans le worktree actif.

> Ne pas exécuter `git reset --hard`, `git clean -fd`, `git stash drop`, un force-push ou une suppression de journal/verrou pour forcer une reprise. Un changement manuel de phase ou d'historique peut provoquer des doublons ou perdre des modifications.

## 7. Commandes Git de maintenance

### Synchroniser le dépôt principal

À effectuer hors développement actif et après vérification du statut :

```powershell
cd G:\Hakaikousen\HakaiKousen
git status --short --branch
git fetch origin
git switch dev
git merge --ff-only origin/dev
git status --short --branch
git log -8 --oneline
```

`--ff-only` empêche la création d'une fusion locale accidentelle si les historiques divergent. En cas de divergence, arrêter et examiner plutôt que réécrire l'historique.

### Identifier les worktrees et les branches

```powershell
git worktree list
git branch --list "agent/trello-*"
git -C "G:\Hakaikousen\HakaiKousenAgent" branch --show-current
git -C "G:\Hakaikousen\HakaiKousenAgent" log -10 --oneline
```

### Créer et publier une branche de maintenance manuelle

Pour une modification du worker, de la documentation ou de la configuration, travailler hors traitement agent sur une branche dédiée, pas directement sur dev.

```powershell
git switch dev
git merge --ff-only origin/dev
git switch -c feat/agent-maintenance
```

Après modification, utiliser `git add --` suivi des chemins exacts souhaités, puis :

```powershell
git diff --cached --check
git diff --cached --stat
git commit -m "chore: update agent maintenance"
git push -u origin feat/agent-maintenance
gh pr create --base dev --head feat/agent-maintenance --title "chore: update agent maintenance" --body "Maintenance de l'agent, validation manuelle."
```

Adapter le nom de la branche et du commit à la tâche. Ne pas publier de secrets ni utiliser cette procédure pour forcer un lot déjà actif.

## 8. GitHub, Vercel et validation humaine

### Vérifier les outils et connexions

```powershell
node --version
npm --version
git --version
codex --version
codex login status
gh --version
gh auth status
gh repo view --json nameWithOwner,defaultBranchRef
```

La connexion Codex doit indiquer ChatGPT. Authentifier les outils au besoin depuis leur interface officielle ; ne pas imprimer les tokens.

### Consulter les PR et le build

```powershell
gh pr list --base dev --state open
```

Récupérer le numéro de PR depuis `--status`. Exemple (remplacer 123 par le numéro réel) :

```powershell
$pr = 123
gh pr view $pr --json number,url,state,baseRefName,headRefName,headRefOid,statusCheckRollup
gh pr checks $pr
gh pr view $pr --web
```

La PR doit cibler `dev` et sa branche doit correspondre au lot. Dans la PR, ouvrir le lien Preview Vercel, tester les fonctionnalités et contrôler les éventuelles régressions. Le lien Vercel de suivi dans les journaux peut ouvrir le tableau de bord de déploiement plutôt que le site Preview lui-même. Un build réussi ne prouve pas que le ticket fonctionne.

### Fusionner après validation

Sur GitHub, choisir **Create a merge commit**. Ne pas utiliser **Squash and merge** ni **Rebase and merge** pour les lots : le worker vérifie que le SHA de fin du lot appartient à l'historique fusionné, et les commits individuels doivent rester identifiables.

Alternative manuelle en CLI, uniquement après revue et avec le bon numéro de PR :

```powershell
gh pr view $pr --json number,state,baseRefName,headRefName,headRefOid
gh pr merge $pr --merge
```

Si GitHub n'autorise pas ce mode de fusion, ne pas contourner les règles de protection ; traiter la configuration avec le mainteneur.

Une fois le déploiement de la fusion sur dev réussi :

```powershell
node scripts/trello-batch-worker.mjs --resume
node scripts/trello-batch-worker.mjs --status
```

Le worker vérifie la fusion et le déploiement, puis place dans Terminé les cartes du lot qui étaient dans A valider ou Validé. Il conserve les cartes réellement bloquées. Après confirmation du statut du lot, synchroniser le dépôt principal.

## 9. Annuler un ticket (revert)

Un commit est associé à chaque ticket réussi nécessitant un changement. On peut annuler ce commit sans réécrire l'historique. Néanmoins, un ticket suivant peut dépendre de lui : un revert doit être relu, testé et publié via une PR.

**Cette procédure est prévue pour un lot déjà fusionné et terminé.** Si le lot est encore actif, ne pas changer sa branche ou son HEAD : le worker refuserait la réconciliation. Arrêter le worker et demander une procédure adaptée.

Exemple : récupérer depuis `--status` le SHA complet du commit du ticket concerné. Sur le dépôt principal propre :

```powershell
git fetch origin
git switch dev
git merge --ff-only origin/dev
git switch -c fix/revert-ticket
```

Puis (remplacer la valeur du SHA avant utilisation) :

```powershell
$sha = "SHA_COMPLET_DU_COMMIT_A_ANNULER"
git show --stat $sha
git revert $sha
npm run lint
git diff --check
git status --short --branch
```

Si le revert rencontre un conflit, inspecter le conflit. `git revert --abort` permet d'annuler la tentative si nécessaire. Ne publier qu'après validation fonctionnelle. Pour la publication manuelle de la correction :

```powershell
git push -u origin fix/revert-ticket
gh pr create --base dev --head fix/revert-ticket --title "fix: revert ticket" --body "Annulation ciblée d'un commit, à valider."
```

Le revert ne remet pas automatiquement l'ancienne carte Trello en Prêt IA. Mettre à jour la carte ou créer un nouveau ticket de correction.

## 10. Vérifications applicatives utiles

Les commandes suivantes concernent les tests humains du site dans un environnement local correctement configuré pour Neon development, pas un lancement automatique par le worker :

```powershell
npm run lint
npx prisma validate
npx prisma generate
npm run dev
```

`npm run lint` vérifie le code, `prisma validate` valide le schéma et `prisma generate` génère le client sans appliquer de migration. Arrêter le serveur de développement avec Ctrl+C dans son propre terminal.

Vérifier la cible Neon et le rôle `hakai_agent` avant tout test qui se connecte à une base. Si les variables de développement ne sont pas présentes, ne pas deviner leur valeur ni copier les identifiants de production. Préférer le Preview Vercel isolé pour les tests du lot avant fusion.

**Attention :** dans ce projet, le script `npm run build` comprend `prisma migrate deploy`. Inspecter `package.json` et vérifier la cible avant tout build/migration. Ne pas l'utiliser comme simple test de compilation. `npx next build` n'exécute pas la commande Prisma de ce script, mais la compilation peut exécuter du code applicatif qui contacte une base. Ne jamais lancer ces commandes depuis le worker sans décision explicite et environnement approprié.

## 11. Mémo quotidien

| Besoin | Commande rapide, depuis le dépôt principal |
|---|---|
| Que puis-je développer ? | `node scripts/trello-batch-worker.mjs --plan` |
| Tout est-il prêt ? | `node scripts/trello-batch-worker.mjs --preflight` |
| Lancer le prochain lot | `node scripts/trello-batch-worker.mjs --run-once` |
| Laisser l'agent travailler en continu | `node scripts/trello-batch-worker.mjs --watch` |
| Où en est-il ? | `node scripts/trello-batch-worker.mjs --status` |
| Arrêter avant d'éteindre | `node scripts/trello-batch-worker.mjs --request-stop` |
| Reprendre le lot | `node scripts/trello-batch-worker.mjs --resume` |
| Quota de nouveau disponible | `node scripts/trello-batch-worker.mjs --ack-quota` puis `--resume` |

**Règle générale :** en cas de doute, consulter l'état et préserver le travail avant une nouvelle exécution. Ne jamais contourner les restrictions d'AGENTS.md.

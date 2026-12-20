
# AGENTS.md — HakaiKousen

## Project

HakaiKousen is a Pokémon-oriented web application.

Stack:
- Next.js 14
- React 18
- JavaScript
- Tailwind CSS and Sass
- Prisma 6
- PostgreSQL on Neon
- NextAuth
- Vercel
- Vercel Blob
- Resend

Follow existing project conventions.
Respond to the user in French.

## Git workflow

Branches:
- main: production.
- preProd: preproduction.
- dev: development.
- agent/trello-*: automated development.
- agent/trello-batch-*: sequential batches based on dev.

### Authorization

Moving a Trello card to "Prêt IA" grants permission to:
- Create a dedicated batch branch from dev.
- Implement and validate each eligible card in Trello order, using earlier successful commits as the next base.
- Create one local commit per successful ticket (no empty commit for an already-fixed card).
- Push the batch branch and open one Pull Request targeting dev only after the eligible queue is exhausted.
- Keep failed ticket changes in a verified local stash only if the diff is within the approved scope and no work can be lost. Otherwise stop for manual recovery.
- Stop on quota or uncertain state. Do not retry Codex automatically.
- Wait for manual merge and verified dev deployment before beginning another batch.
- Use a separate docs/agent-tickets/trello-<idShort>-<suffix>.md journal per ticket; do not edit the shared progress file in batch mode.
- Preserve individual commits by choosing a merge commit (not squash) when the maintainer merges the batch.

GitHub write operations must be performed by the automation worker,
not by Codex directly.

### Restrictions

- Operate exclusively on Drakinfer/HakaiKousen.
- Preserve existing user changes.
- Keep changes focused on the requested task.
- Never force-push or rewrite shared history.
- Never push directly to dev, preProd or main.
- Never merge Pull Requests automatically without explicit authorization.
- Never expose GitHub credentials to Codex.
- Never modify branch protection rules.
- Never deploy to production or preproduction automatically.

### High-risk changes

Request explicit approval before publishing changes involving:
- Prisma schema or database migrations.
- Dependency installations or upgrades.
- CI/CD workflows or deployment configuration.
- Environment variables or security configuration.
- AGENTS.md or automation scripts.

### Validation

- Run relevant tests and lint before publishing.
- Block a failed ticket. Continue locally only after verifying the failed diff was safely preserved and the worktree is clean at the previous successful commit.
- Never publish if the batch lint or final integrity validation fails.
- Report the branch, commits, Pull Request URL and test results.
- Never report deployment or functional validation as successful
  unless it has actually been verified.

## Database

The Neon project contains three independent branches:

- production: forbidden.
- preprod: forbidden.
- development: authorized.

Use only the dedicated hakai_agent database role.

- Verify the database endpoint and role before operations.
- Never access production or preproduction databases.
- Stop if the target cannot be verified.
- Never import personal production data.
- Use synthetic users and test data.
- Preserve Pokémon reference data.
- Clean up temporary records created during tests.
- Request approval before destructive operations.

## Prisma

Schema: prisma/schema.prisma.

- Preserve applied migration history.
- Create migrations when required.
- Test migrations exclusively on development.
- Inspect existing data constraints before changes.
- Never reset the database without approval.
- Never execute destructive migrations without approval.

## Environment variables

- Use local development credentials exclusively.
- Never print or commit credentials.
- Never retrieve production secrets.
- Keep .env files outside version control.
- Use placeholders in .env.example.
- Report missing required variables.
- Never silently replace environment credentials.

## External services

- Use the development Blob store exclusively.
- Use the dedicated development Resend key.
- Never send test emails to real users.
- Use simulated recipients or approved test addresses.
- Never deploy to production or preproduction.
- Request approval before changing external services.

## Build and validation

The current npm run build script runs:

prisma migrate deploy && next build

This may modify the database.

- Verify the database target before running this script.
- Use npx next build for build-only validation.
- Inspect package.json before running commands.
- Run relevant lint and Prisma checks.
- Run existing tests when available.
- Add regression tests when appropriate.
- Never invent successful test results.

## Code quality

- Reuse existing components and utilities.
- Avoid unnecessary dependencies.
- Maintain Next.js 14 compatibility.
- Do not upgrade major dependencies without approval.
- Avoid unrelated refactoring.
- Follow existing naming conventions.

## Security

- Validate input on the server.
- Enforce authentication and authorization.
- Preserve role-based access control.
- Never expose sensitive user information.
- Never weaken existing security protections.

## Working method

1. Understand the task.
2. Inspect relevant files.
3. Identify risks.
4. Implement changes.
5. Run relevant validation.
6. Report results.

Ask for clarification only when a missing decision
prevents safe implementation.

## Persistent documentation

Maintain docs/agent-progress.md (or the dedicated ticket journal in batch mode) with:

- Current objective.
- Current Git branch.
- Completed work.
- Modified files.
- Validation results.
- Known issues.
- Next action.

Use docs/roadmap.md for long-term planning.

Never include credentials in documentation.

## Session shutdown

When asked to prepare for shutdown:

1. Finish the current step or stop at a safe checkpoint.
2. Do not start new operations.
3. Verify that no migration or database operation
   remains in progress.
4. Update docs/agent-progress.md.
5. Check the Git working tree.
6. Report whether shutdown is safe.

Do not push changes automatically.

## Session recovery

When resuming:

1. Read AGENTS.md.
2. Read docs/agent-progress.md.
3. Verify the current Git branch.
4. Inspect existing modifications.
5. Verify pending operations.
6. Resume from the last validated checkpoint.

Never assume interrupted operations succeeded.

## Completion report

For each completed task, report:

- Summary.
- Modified files.
- Database changes.
- Tests and validation.
- Known limitations.
- Remaining manual actions.

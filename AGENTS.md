## Git workflow

Branches:
- main: production.
- preProd: preproduction.
- dev: development.
- agent/trello-*: automated development.

### Authorization

Moving a Trello card to "Prêt IA" grants permission to:
- Create a dedicated branch from dev.
- Implement and validate the requested task.
- Create local commits.
- Push the dedicated agent/trello-* branch.
- Open a Pull Request targeting dev.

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
- Stop if validation fails.
- Report the branch, commits, Pull Request URL and test results.
- Never report deployment or functional validation as successful
  unless it has actually been verified.
# Coding Standards

## No Prose Comments in Code

**Never write prose comments** (`//`, `/* ... */`, `/** ... */`, `{/* ... */}`) in application source code.

- **Code is the source of truth, not comments.** Comments drift out of sync as code evolves and hide unclear naming or structure.
- **Make code self-documenting.** Use descriptive variable, function, and type names, small single-purpose functions, and explicit TypeScript types.
- **Document domain rules and external constraints outside code.** Record domain terms in [`GLOSSARY.md`](./GLOSSARY.md) and architecture or external API gotchas in `docs/`.

### Scope

- Applies to all application source and root scripts (`backend/src/`, `frontend/src/`, `start-dev.js`, `test-setup.js`).
- Does not apply to infra/config files (`.env.example`, `nginx.conf`, `docker-compose.yml`, Prisma/SQL migrations, shell scripts) or `.agents/` skill files.

### Exemptions

Only compiler, bundler, and static-analysis directives required for tooling to work are permitted:

- `/// <reference ... />`
- `@ts-expect-error`, `@ts-ignore`, `@ts-nocheck`, `@ts-check`
- `eslint-disable*` / `eslint-enable*`
- `prettier-ignore`
- `istanbul ignore` / `v8 ignore` / `c8 ignore`

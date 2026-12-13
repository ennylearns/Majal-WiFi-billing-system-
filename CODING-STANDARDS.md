# Coding Standards

Prose comments in `backend/src/` and `frontend/src/` are disallowed and enforced automatically by ESLint (`eslint-rules/no-prose-comments.js`).

## Design & Documentation Judgement

- **Make code self-documenting.** Use descriptive variable, function, and type names, small single-purpose functions, and explicit TypeScript types.
- **Document domain rules and external constraints outside code.** Record domain terms in [`GLOSSARY-MAP.md`](./GLOSSARY-MAP.md) (and context glossaries) and architecture or external API gotchas in `docs/`.

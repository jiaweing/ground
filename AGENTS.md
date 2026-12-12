# Ground

- Package manager is bun (`bun@1.4.5`). Commit `bun.lock` only; no other lockfiles.
- Lint and format with Ultracite (Biome). Check with `bun run check`, fix with `bun run fix`.
- A change merges when `bun install --frozen-lockfile`, `bun run check`, `bun run check-types` and `bun run test` pass.
- The workspace format is specified in `docs/format.md`. Architecture and performance budgets are in `docs/plan.md`; a change that misses a budget does not merge.
- UI follows `docs/design/app-ui.md`. Shared shadcn primitives live in `packages/ui`.
- `apps/web` is a static export served by the Tauri shell (`apps/web/src-tauri`), so it cannot use server-only Next.js features.
- Never commit `.env*`, `.claude/settings.local.json` or `.claude/test-credentials*`.

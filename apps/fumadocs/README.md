# Ground docs

The docs site at https://docs-ground.amajor.ai, built with Fumadocs as a static export.

```bash
bun run dev      # http://localhost:4000
bun run build    # static site in out/
```

Pages are in `content/docs`. `content/docs/format.md` is generated from `docs/format.md` at build time. Deploying is in [docs/deploy-docs.md](../../docs/deploy-docs.md).

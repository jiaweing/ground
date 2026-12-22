# Deploying the docs site

The docs (`apps/fumadocs`) live at https://docs-ground.amajor.ai. Both parts run on the Cloudflare Workers free tier.

```
browser ──> docs-ground.amajor.ai ──> Worker ground-docs-forward ──> Worker ground-docs
            (A Major account)         (apps/fumadocs/edge/forward.js)  (static files, other account)
```

- **`ground-docs`** holds the site. `next build` writes plain static files to `apps/fumadocs/out` (`output: "export"`), and `wrangler.jsonc` serves them as Worker static assets. Search loads a prebuilt index from `/api/search`; `/docs.md`, `/docs/<page>.md`, `/llms.txt` and the share images are files too. `public/_redirects` sends `/` to `/docs`.
- **`ground-docs-forward`** owns the domain. A Worker can only take a custom domain from a zone in its own account, and `amajor.ai` is in the A Major account, so this Worker forwards every request to `ground-docs.j14.workers.dev`. It drops the `X-Robots-Tag: noindex` header that keeps the workers.dev copy out of search results.

## Ship a docs change

From `apps/fumadocs`, with `CLOUDFLARE_API_TOKEN` set to a token for the account in `wrangler.jsonc`:

```sh
bun run deploy
```

That builds and uploads the files. The forwarding Worker does not change.

Without building on your own machine: run the **Build sites** workflow on GitHub, download its `docs` artifact into `apps/fumadocs/out`, and run `bun x wrangler@4 deploy`. The same workflow builds the web app (`web` artifact, `apps/web/out`).

## Change the forwarding Worker

Only when `edge/forward.js` changes. Upload it as the Worker `ground-docs-forward` in the A Major account (module `forward.js`), through the Cloudflare API or dashboard. Its custom domain is `docs-ground.amajor.ai`.

## Pages

`content/docs/*.mdx` are the pages. `content/docs/format.md` is generated from `docs/format.md` at build time (`scripts/sync-format.mjs`) and is not committed: edit `docs/format.md`.

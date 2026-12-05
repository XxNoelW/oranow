# OraNow sync worker

This folder is the optional Phase 4 backend. The static site does not need it: without an account, timetables stay in the browser.

The worker URL the site calls is `https://oranow.knoel99-morcik.workers.dev` (`js/config.js`). CORS allows `https://xxnoelw.github.io` (and localhost, so you can try it on your own machine).

## Deploy

From this `worker/` directory, on a machine that is logged in to the Cloudflare account that should own the worker:

```bash
npx wrangler d1 create oranow
```

Copy the database id into `wrangler.toml` (`database_id`). Then:

```bash
npx wrangler d1 migrations apply oranow --remote
npx wrangler deploy
```

Local check, still from this directory:

```bash
npx wrangler d1 migrations apply oranow --local
npx wrangler dev
npm test
```

`npm test` does not need a deploy. It runs the worker against an in-memory SQLite database with the same SQL migration.

Nothing in this folder stores a secret in the repo. Session tokens and share codes are random, and only their SHA-256 hashes are written to D1. Passwords are PBKDF2-SHA-256 (100000 iterations) via WebCrypto.

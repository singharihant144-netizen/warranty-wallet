# Standalone GitHub deployment

## Render build

The repository now includes an independent Node/SQLite server. It uses email/password accounts and does not require ChatGPT sign-in.

- Repository: https://github.com/singharihant144-netizen/warranty-wallet
- Branch: main
- Runtime: Node 24
- Build: `npm ci && npm run build:standalone`
- Start: `npm run start:standalone`
- Health check: `/health`
- Blueprint: `render.yaml`

## Storage

The free blueprint stores SQLite account data, product records and uploaded file BLOBs under `DATA_DIR=./data`. Render free instances have an ephemeral filesystem. Data may disappear after restart, sleep or redeployment. The application displays a warning. Use the demo with disposable records and download any important files separately.

For durable storage, choose a paid service with an attached persistent disk, set `DATA_DIR` to its mount path, and set `STORAGE_MODE=persistent`. A paid upgrade needs owner approval. The free blueprint deliberately does not create a paid service.

## Local run

```sh
npm ci
npm run build:standalone
npm run start:standalone
```

Set `PUBLIC_ORIGIN` when using a custom public origin. Render supplies `RENDER_EXTERNAL_URL` for the default service domain. Keep production HTTPS and the secure session cookie. Password recovery, email verification and WhatsApp delivery remain future enhancements.

## Validation

`node tests/standalone-integration.mjs` starts a temporary server and verifies 20 functional assertions, including account sessions, private file access, validation, product persistence during runtime, downloads, trash and restore. It deletes its disposable database afterwards.

## Earlier cloud prototype

The original Workers/D1/R2 version remains in the repository for reference. The Render service uses only `standalone/server.mjs` and the standalone Vite build. Its deployment is separate from the prior private ChatGPT Sites URL.

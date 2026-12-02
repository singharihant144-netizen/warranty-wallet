# Warranty Wallet

**Source:** https://github.com/singharihant144-netizen/warranty-wallet

**Standalone deployment:** Node 24 + React/TypeScript + SQLite on Render, with email/password accounts. See [DEPLOYMENT.md](DEPLOYMENT.md). The free Render blueprint uses temporary storage and warns users about resets.

A college project by Arihant Singh. A personal home for purchase receipts, warranties and guarantees, inspired by the problem addressed by [WarrantyWallet.in](https://warrantywallet.in/). This is a fresh implementation with an original interface, no subscriptions and no product-count limits.

## Application features

- Landing page with a CSS wallet illustration and reduced-motion support.
- Standalone email/password login with secure password hashing and account-scoped records. The earlier cloud variant retains its host sign-in.
- Add and edit products: category, brand, model, serial number, purchase date, amount, seller, support contact and notes.
- Multiple named warranty, guarantee and extended-warranty periods for a product.
- Upload multiple invoices, warranty cards and guarantees as PDF, JPEG, PNG or WebP. Files are checked by their content signature, not just extension.
- Private original-file viewing and downloads. The standalone build stores file bytes in SQLite; the cloud prototype uses R2.
- Dashboard counts, search, category/status filters, grid/list view and sorting.
- In-app expiry reminder centre and configurable 30/15/7/1-day calendar alarms.
- Personal claim log with status, issue, reference and notes. The manufacturer still handles actual claim submission and approval.
- Recoverable trash; restoring a product keeps its documents and claims.
- JSON record export and iCalendar reminder export.
- A clearly labelled, session-only demo with sample purchases. Demo changes are kept separate from account data.

There is no subscription gate or product quota. Individual uploads are bounded at 20 MB for reliability. Actual available database and object storage are subject to hosting infrastructure capacity. A product currently supports up to 30 coverage periods; the product count is unbounded by application policy.

## Original cloud prototype stack and data model

React + TypeScript, Vinext/Vite, Cloudflare Workers, D1 (SQLite) and R2. Lucide provides UI icons. DM Sans and Manrope provide typography, with local system fallbacks.

| Table | Purpose |
|---|---|
| products | Owner-scoped JSON product details, coverage periods and claim history; soft deletion |
| documents | Owner and product references, original filename, verified MIME type, byte count and private R2 object key |
| preferences | Display name and selected reminder lead times, scoped to owner |

The backend derives ownership from platform-provided identity headers. Each product mutation, upload and document download authorizes ownership server-side. Missing identity is rejected. Hosting must provide the trusted authentication boundary; these headers must never be accepted directly from public visitors on a different, unprotected hosting stack.

## Development

Use Node 22.13 or newer. Install the locked dependencies with `npm ci`, then run `npm run dev`. The hosted deployment uses `.openai/hosting.json` for identity and storage bindings. Apply generated D1 migrations to your local preview database before testing personal records. The local and production databases are separate.

```sh
npm run db:generate
npm run build
node --import ./scripts/sites-env.mjs ./node_modules/wrangler/bin/wrangler.js d1 execute DB --local --config dist/server/wrangler.json --persist-to .wrangler/state --file drizzle/0000_gray_exodus.sql
node node_modules/typescript/bin/tsc --noEmit
node --import ./scripts/sites-env.mjs tests/integration.mjs
```

The integration test uses disposable Miniflare D1/R2 storage and fabricated local identities. It checks account isolation, uploads/downloads, validation, trash/restore, claims and reminder settings. It does not create records in the deployed production database. Do not use fabricated identity headers as a production authentication system.

## Demonstration for college

1. Open the landing page and select **Take a look inside** for a demo without adding personal records.
2. Show product cards, coverage status and the reminder centre.
3. Add a purchase through The product, The protection and The paperwork.
4. Add another coverage period to explain component or extended warranties.
5. Open a product and record a sample service claim, then update its status.
6. Move a sample product to Trash, then restore it.
7. In Settings, show reminder preferences and download the calendar or JSON records.
8. For persistent, cross-device records and original document storage, use the personal wallet after sign-in rather than the session-only demo.

## Reminder behaviour

Expiry is calculated against the current date in Asia/Kolkata. The reminder centre shows approaching coverage expiries within the largest selected lead-time window. Calendar exports include an alarm for each selected lead time and an all-day expiry event. A user must import the calendar file and enable notifications in their calendar app. The current website does not send background email, push or WhatsApp messages.

## WhatsApp: future enhancement

The requested chat upload, document lookup and proactive expiry-message workflows are deliberately shown as a future upgrade, not as an active connection. They require a Meta business setup, an authorized WhatsApp sender, recipient opt-in, suitable message templates, a signed webhook handler, account/phone linking and a scheduled delivery service. Production messages cannot be assumed free: provider and Meta pricing depend on the message type and current terms.

Primary research: [Meta WhatsApp Business Platform](https://developers.facebook.com/documentation/business-messaging/whatsapp/overview), its access-token, template, webhook, opt-in and pricing documentation. The reference website's public landing page and sign-up options were inspected; no reference-site account was created and no private reference-site data was accessed.

## Deliberate boundaries

- No AI features or AI-labelled product flows are included.
- The standalone build uses email/password accounts. Google login, OTP, email verification and password recovery are not implemented.
- Saving a receipt or card does not activate, extend or guarantee manufacturer coverage.
- The JSON export includes document metadata; users download original file contents separately.
- WhatsApp automation and actual manufacturer claim submission are future integrations.
- The previously existing GitHub repository was not used as the codebase for this fresh build.

## Source layout

`app/wallet-app.tsx` implements the interactive UI; `app/globals.css` supplies responsive styles. `app/api/wallet/route.ts` implements the authenticated API. `db/schema.ts` and `drizzle/` define durable records. `app/chatgpt-auth.ts` preserves the host authentication integration. `tests/integration.mjs` exercises the backend against disposable storage.

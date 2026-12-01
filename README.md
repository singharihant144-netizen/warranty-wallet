# Warranty Wallet

A private document wallet for product warranties, invoices and expiry dates.

## Run locally

Use Node.js 24 or later. Run `npm start` and open http://127.0.0.1:3000. Create your account from the home page. SQLite stores accounts, records and documents in `data/wallet.sqlite`. Back up the database while the server is stopped. Set `PORT` to change the local port or `DATA_DIR` to change the storage directory.

The first milestone supports signup, login, logout, adding and editing products, deleting records, private PDF/image downloads and expiry status in India time. There is no pricing or per-account record limit. The local server binds to loopback. A deployment needs HTTPS and durable private storage.

Upcoming milestones include reminder delivery, WhatsApp account linking and bot retrieval, and OCR. Payments are outside the first release.

## Deploy on Render

Connect the private repository as a Blueprint. The configuration provisions one Docker web service and a persistent disk at `/var/data`. Review Render's compute and disk charges before applying the Blueprint. The app uses Render's HTTPS origin and secure session cookies. A free service with ephemeral storage cannot safely retain wallet records.

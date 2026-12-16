# EW Dashboard — private PWA project

This project packages the existing dashboard as an installable Progressive Web App and adds a private single-account server.

## What's in this package
- Existing workout program, logging, progress, check-in, macro counter, and barcode scanner.
- PWA manifest, app icons, and offline app-shell service worker.
- Private username/password login and sign-out.
- Node.js API server with SQLite persistence.
- Workout sessions, archived sessions, check-ins, macro entries, barcode lookup, and CSV export.
- Render deployment blueprint with a persistent data disk.
- Optional automatic AES-256-GCM encrypted off-site backups to Cloudflare R2 or another S3-compatible provider, plus restore verification.

## Run locally
Requirements: Node.js 20+ and npm.

1. Open a terminal in `backend/`.
2. Copy `.env.example` to `.env`.
3. Set `ADMIN_USERNAME` and `ADMIN_PASSWORD` (at least 12 characters). Do not share or commit `.env`.
4. Run `npm install`.
5. Export the environment variables in your terminal (or use a local dotenv runner); then run `npm start`.
6. Open `http://localhost:3000`.

Example macOS/Linux shell:
```bash
export NODE_ENV=development
export DATA_DIR=./data
export ADMIN_USERNAME=your-private-username
export ADMIN_PASSWORD='use-a-long-unique-password'
npm install
npm start
```

## Deploy privately with Render
1. Create a Render account and connect a private Git repository containing this project.
2. Create a new Blueprint from the repository and use `render.yaml`.
3. In the service's Environment settings, set `ADMIN_USERNAME` and `ADMIN_PASSWORD` to unique values. Keep them secret.
4. Confirm the persistent disk is mounted at `/var/data`.
5. Configure the optional second backup provider below before the first deploy, if you want off-site backups enabled immediately.
6. Deploy and wait for `/api/health` to report healthy.
7. Open the generated HTTPS URL and sign in.

A persistent disk may incur a hosting charge; check the provider's current pricing before enabling it. Do not use ephemeral/free storage for real workout history because it can be lost on redeploy.

## Configure a second backup provider (Cloudflare R2)

The server can automatically back up its SQLite database to a separate object-storage provider. Cloudflare R2 is the documented default; the code uses the S3-compatible API so another S3-compatible provider can be configured too.

1. Create a private R2 bucket. Keep public access disabled.
2. Create an R2 S3 API token with Object Read & Write permission, restricted to this bucket.
3. Copy the S3 endpoint shown by Cloudflare. It looks like `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`.
4. Generate a 32-byte backup key on your computer with `openssl rand -base64 32`. Store an offline copy somewhere separate from both Render and Cloudflare. Losing this key means losing the ability to decrypt your backups.
5. In Render → your service → Environment, set `BACKUP_S3_ENDPOINT`, `BACKUP_S3_BUCKET`, `BACKUP_S3_ACCESS_KEY_ID`, `BACKUP_S3_SECRET_ACCESS_KEY`, and `BACKUP_ENCRYPTION_KEY`. Keep all credentials private. The region defaults to `auto` for R2.
6. Deploy. The first cloud backup is normally attempted about one minute after startup; later backups run every 24 hours by default. Check the service logs for `[Backup] Encrypted off-site backup uploaded`.

Optional settings are `BACKUP_PREFIX=ew-dashboard`, `BACKUP_INTERVAL_HOURS=24`, and `BACKUP_RETENTION_DAYS=30`. All required cloud-backup values must be present or automatic off-site backups remain disabled. A backup upload failure is logged and retried at the next scheduled run. The cloud provider receives encrypted backup data, not a readable database.

To make a manual local backup (and a cloud upload when configured), run `npm run backup` from `backend/`. To download, decrypt, and verify a remote backup to a separate file, run `npm run restore:cloud -- <backup-object-key> [output-file]` from `backend/`. Stop the live service before manually replacing its database; the restore command itself never overwrites it.

The server database backup includes workout history, archived workouts, check-ins, macro food entries, and account/session/settings tables. Macro-goal preferences that remain only in browser storage are not included.

## Install on iPhone
1. Open the deployed HTTPS URL in Safari.
2. Tap Share → Add to Home Screen.
3. Choose Add, then launch EW Dashboard from the Home Screen.

## Privacy and limitations
- The app is single-account by design; there is no public registration.
- Passwords are stored as salted scrypt hashes; session tokens are stored hashed and sent in HttpOnly, SameSite cookies.
- HTTPS is required in production.
- The SQLite database lives on the persistent disk. With cloud-backup credentials configured, the server automatically uploads encrypted off-site snapshots on a schedule. You can also run `npm run backup` manually. Keep the backup encryption key stored separately and test restores periodically.
- Barcode lookup sends only the barcode digits to Open Food Facts. Review product values against the package label.
- The app shell can load offline after it has been cached. Server-backed saves and lookups require an internet connection.
- Daily macro goals remain in browser local storage for now; food entries are stored on the server.
- This package includes deployment configuration, but it cannot create a hosting account or deploy without your account authorization.


## Security notes

This project includes a private sign-in gate, salted scrypt password hashing, random server-side sessions stored as hashes, HttpOnly/SameSite cookies (Secure in production), sign-in throttling, origin checks, Helmet security headers, input limits, and API responses marked private/no-store. The service worker caches only the app shell and never caches API/private records. The server has no file-upload endpoint.

The frontend JavaScript and styles are still public to anyone who visits the website; that is normal for a web app. The important protection is that account data and write/export API routes require a valid session. Do not put passwords, API keys, or private credentials in frontend files or commit a real `.env` file. Use unique credentials and keep hosting/GitHub accounts secured with two-factor authentication.

This is defense-in-depth, not a guarantee against every attack and not a substitute for malware scanning. Before opening the ZIP on your computer, scan it with Microsoft Defender (right-click the ZIP or extracted folder and choose Scan with Microsoft Defender). Keep Node dependencies updated and review security advisories before deploying.

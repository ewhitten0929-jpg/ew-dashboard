# EW Dashboard backend

Node 20+ / Express / SQLite backend. It serves the frontend and its API from one origin.

## Local setup
1. Install Node.js 20 or newer.
2. Copy `.env.example` to `.env` and choose a unique username and password of at least 12 characters.
3. Keep `.env` private; never commit it.
4. Run `npm install`.
5. Set the environment variables from `.env` in your shell or hosting dashboard.
6. From this directory run `npm start`; open `http://localhost:3000`.

On first startup, the server creates the single private account from `ADMIN_USERNAME` and `ADMIN_PASSWORD`. If the database already has an account, changing these variables does not overwrite it.

## Production
Use HTTPS and a persistent disk mounted at `/var/data`. Set `DATA_DIR=/var/data`, `NODE_ENV=production`, `ADMIN_USERNAME`, and `ADMIN_PASSWORD`.

## Automatic encrypted off-site backups (recommended)
The server can send a second copy of the SQLite database to Cloudflare R2 or another S3-compatible object-storage provider. This is separate from Render's persistent disk. When all cloud-backup variables are configured, the server makes an encrypted snapshot about once every 24 hours (configurable) and keeps the most recent 30 days by default.

For Cloudflare R2:
1. Create a private R2 bucket. Do not enable public access for it.
2. Create an R2 S3 API token with Object Read & Write permissions, scoped to that bucket only. The backup uses upload, list, and delete operations for the retention policy.
3. Copy the S3 endpoint shown by Cloudflare. It has the form `https://<ACCOUNT_ID>.r2.cloudflarestorage.com`.
4. Generate a separate encryption key on your own computer with `openssl rand -base64 32`. Keep a second secure copy of this key somewhere separate from both Render and R2. Without this key, the encrypted backups cannot be decrypted.
5. Add the endpoint, bucket, access key ID, secret access key, and encryption key as private environment variables in Render. Never put credentials or the encryption key in frontend files, Git, screenshots, or messages.
6. Deploy. Check the service logs for `[Backup] Encrypted off-site backup uploaded`. The first automatic run occurs about one minute after startup unless a successful backup was already made within the configured interval.

Required environment variables:
- `BACKUP_S3_ENDPOINT`
- `BACKUP_S3_BUCKET`
- `BACKUP_S3_ACCESS_KEY_ID`
- `BACKUP_S3_SECRET_ACCESS_KEY`
- `BACKUP_ENCRYPTION_KEY` (base64-encoded 32-byte key)

Optional settings:
- `BACKUP_S3_REGION=auto` (use `auto` for R2; set the provider's region for other S3-compatible services)
- `BACKUP_PREFIX=ew-dashboard`
- `BACKUP_INTERVAL_HOURS=24` (allowed: 1–168)
- `BACKUP_RETENTION_DAYS=30` (allowed: 7–3650)

The snapshot is encrypted on the server with AES-256-GCM before upload. The object-storage provider receives ciphertext, not a readable SQLite database. Keep the encryption key safe and separate: loss of that key makes the cloud backups unusable. The application never sends cloud credentials or the encryption key to the browser.

If any required cloud-backup setting is missing, automatic cloud backups stay disabled and the app continues to run. A failed upload is logged and retried at the next scheduled run; it does not stop normal dashboard use.

## Manual backup
Run `npm run backup` from this directory. This creates a local SQLite backup. When cloud-backup credentials are configured, it also creates and uploads an encrypted off-site backup. To restore a selected remote backup to a separate output file and verify SQLite integrity, run `npm run restore:cloud -- <backup-object-key> [output-file]`. The restore command never replaces the live database.

## API
The API includes login/session management, rotation workout logs, archived logs, check-ins, macro entries, barcode lookup through Open Food Facts, and CSV export.

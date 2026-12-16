# EW Dashboard project status

## Implemented in this package
- PWA manifest, icons, service worker, and iPhone home-screen metadata.
- Private login gate and sign-out.
- Node/Express API and SQLite schema.
- Persistent workout and archived workout logging.
- Daily check-in storage.
- Food/macro entry storage.
- Open Food Facts barcode lookup.
- Workout CSV export.
- Render deployment blueprint and persistent data disk.
- Optional automatic encrypted off-site database backups to Cloudflare R2 or another S3-compatible provider.
- Automatic daily backup scheduling, configurable retention, manual local + cloud backup, and a separate-file cloud restore/verification command.

## Still requires the owner's action
- Create/connect a private Git repository and Render account.
- Set private username/password environment variables in the host.
- Create a private bucket in a second storage provider and enter its credentials as server environment secrets.
- Generate and safely store the independent backup encryption key.
- Review hosting/storage costs and deploy.
- Confirm the live site and add it to the iPhone Home Screen.
- Verify the first successful off-site backup in the service logs.

## Not included
- Multi-user registration or sharing.
- Cloud sync of macro-goal preferences (they currently remain in browser storage and are not part of the server database backup).
- Automatic backup of browser-only data or device files.

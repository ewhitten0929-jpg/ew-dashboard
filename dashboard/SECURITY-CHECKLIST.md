# Security checklist

- [ ] Keep the Git repository private.
- [ ] Set a unique admin password of at least 12 characters in the hosting provider's secret environment settings.
- [ ] Enable two-factor authentication on hosting and storage-provider accounts.
- [ ] Keep all `.env` files, passwords, session tokens, database files, backup files, S3 credentials, and the backup encryption key out of Git.
- [ ] Use HTTPS in production and keep the persistent disk private.
- [ ] Create a private off-site object-storage bucket and scope its API credentials to that bucket only.
- [ ] Store the 32-byte backup encryption key separately from the hosting account and object-storage account; keep a secure offline copy.
- [ ] Confirm the service logs show successful encrypted off-site backups.
- [ ] Periodically use the restore command to download, decrypt, and verify a backup to a separate file. Do not overwrite the live database until you have checked the restored file.
- [ ] Keep Node dependencies updated and review security advisories.
- [ ] Scan downloaded ZIP files with Microsoft Defender before opening them.

This is defense-in-depth, not a guarantee against every attack. Backups protect against some forms of data loss but do not replace secure account access or an independently stored encryption key.

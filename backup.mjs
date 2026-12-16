import Database from "better-sqlite3";
import fs from "node:fs";
import path from "node:path";
import { runCloudBackup, getCloudBackupConfiguration } from "./cloud-backup.mjs";

const dataDir = process.env.DATA_DIR || path.join(process.cwd(), "data");
const source = path.join(dataDir, "ew-dashboard.sqlite");
const backupDir = process.env.BACKUP_DIR || path.join(dataDir, "backups");
if (!fs.existsSync(source)) {
  console.error(`Database not found: ${source}`);
  process.exit(1);
}
fs.mkdirSync(backupDir, { recursive: true, mode: 0o700 });
const stamp = new Date().toISOString().replaceAll(":", "-").replaceAll(".", "-");
const destination = path.join(backupDir, `ew-dashboard-${stamp}.sqlite`);
const db = new Database(source, { readonly: true, fileMustExist: true });
try {
  await db.backup(destination);
  console.log(`Local backup written to ${destination}`);

  const config = getCloudBackupConfiguration();
  if (config) {
    const result = await runCloudBackup(db, { config });
    console.log(`Encrypted cloud backup uploaded: ${result.key}`);
  } else {
    console.log("Cloud backup is not configured; only the local backup was created.");
  }
} finally {
  db.close();
}

import Database from "better-sqlite3";
import { createDecipheriv } from "node:crypto";
import { createWriteStream, createReadStream } from "node:fs";
import { mkdtemp, rm, mkdir, stat, open } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { pipeline } from "node:stream/promises";
import { GetObjectCommand, S3Client } from "@aws-sdk/client-s3";
import { getCloudBackupConfiguration } from "./cloud-backup.mjs";

const objectKey = process.argv[2];
if (!objectKey) {
  console.error("Usage: npm run restore:cloud -- <backup-object-key> [output-file]");
  process.exit(2);
}

const config = getCloudBackupConfiguration();
if (!config) {
  console.error("Cloud backup is not configured. Set the S3 credentials and BACKUP_ENCRYPTION_KEY first.");
  process.exit(1);
}
if (!objectKey.startsWith(`${config.prefix}/`) || !objectKey.endsWith(".sqlite.enc")) {
  console.error("The backup key must point to an encrypted EW Dashboard backup in the configured prefix.");
  process.exit(2);
}

const outputPath = path.resolve(process.argv[3] || path.join(process.cwd(), "restore", "ew-dashboard-restored.sqlite"));
const tempDir = await mkdtemp(path.join(os.tmpdir(), "ew-dashboard-restore-"));
const encryptedPath = path.join(tempDir, "download.sqlite.enc");
let outputCreated = false;
const client = new S3Client({
  region: config.region,
  endpoint: config.endpoint,
  credentials: { accessKeyId: config.accessKeyId, secretAccessKey: config.secretAccessKey }
});

try {
  const response = await client.send(new GetObjectCommand({ Bucket: config.bucket, Key: objectKey }));
  if (!response.Body) throw new Error("The storage provider returned an empty backup object.");
  await pipeline(response.Body, createWriteStream(encryptedPath, { flags: "wx", mode: 0o600 }));

  const encryptedSize = (await stat(encryptedPath)).size;
  if (encryptedSize < 35) throw new Error("The backup file is too short or is not a valid EW Dashboard encrypted backup.");

  const handle = await open(encryptedPath, "r");
  let header;
  let authTag;
  try {
    header = Buffer.alloc(19);
    authTag = Buffer.alloc(16);
    await handle.read(header, 0, header.length, 0);
    await handle.read(authTag, 0, authTag.length, encryptedSize - authTag.length);
  } finally {
    await handle.close();
  }

  if (header.subarray(0, 7).toString("ascii") !== "EWDBAK1") {
    throw new Error("Unrecognized backup format.");
  }

  const iv = header.subarray(7, 19);
  const decipher = createDecipheriv("aes-256-gcm", config.encryptionKey, iv);
  decipher.setAuthTag(authTag);

  await mkdir(path.dirname(outputPath), { recursive: true, mode: 0o700 });
  const outputStream = createWriteStream(outputPath, { flags: "wx", mode: 0o600 });
  outputStream.once("open", () => { outputCreated = true; });
  await pipeline(
    createReadStream(encryptedPath, { start: 19, end: encryptedSize - 17 }),
    decipher,
    outputStream
  );

  const restoredDb = new Database(outputPath, { readonly: true, fileMustExist: true });
  try {
    const integrity = restoredDb.pragma("integrity_check");
    if (integrity.length !== 1 || integrity[0].integrity_check !== "ok") {
      throw new Error("The decrypted database did not pass SQLite integrity_check.");
    }
  } finally {
    restoredDb.close();
  }

  console.log(`Backup downloaded, decrypted, and verified: ${outputPath}`);
  console.log("This command writes a separate file and does not replace your live database.");
} catch (error) {
  if (outputCreated) await rm(outputPath, { force: true }).catch(() => {});
  throw error;
} finally {
  client.destroy();
  await rm(tempDir, { recursive: true, force: true });
}

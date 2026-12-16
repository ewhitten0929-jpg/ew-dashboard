import { createCipheriv, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, rm, stat } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import {
  S3Client,
  PutObjectCommand,
  ListObjectsV2Command,
  DeleteObjectCommand
} from "@aws-sdk/client-s3";

const FORMAT_MAGIC = Buffer.from("EWDBAK1", "ascii");
const REQUIRED_ENV = [
  "BACKUP_S3_ENDPOINT",
  "BACKUP_S3_BUCKET",
  "BACKUP_S3_ACCESS_KEY_ID",
  "BACKUP_S3_SECRET_ACCESS_KEY",
  "BACKUP_ENCRYPTION_KEY"
];

function decodeEncryptionKey(encoded) {
  const key = Buffer.from(String(encoded || ""), "base64");
  const cleanInput = String(encoded || "").replace(/=+$/, "");
  const cleanRoundTrip = key.toString("base64").replace(/=+$/, "");
  if (key.length !== 32 || cleanInput !== cleanRoundTrip) {
    throw new Error("BACKUP_ENCRYPTION_KEY must be a base64-encoded 32-byte key.");
  }
  return key;
}

export function getCloudBackupConfiguration(env = process.env) {
  const configured = REQUIRED_ENV.some(name => String(env[name] || "").trim());
  if (!configured) return null;

  const missing = REQUIRED_ENV.filter(name => !String(env[name] || "").trim());
  if (missing.length) {
    throw new Error(`Cloud backup is partially configured. Missing: ${missing.join(", ")}`);
  }

  const endpoint = String(env.BACKUP_S3_ENDPOINT).trim();
  let parsedEndpoint;
  try { parsedEndpoint = new URL(endpoint); }
  catch { throw new Error("BACKUP_S3_ENDPOINT must be a valid HTTPS URL."); }
  if (parsedEndpoint.protocol !== "https:") {
    throw new Error("BACKUP_S3_ENDPOINT must use HTTPS.");
  }

  const retentionDays = Number(env.BACKUP_RETENTION_DAYS || 30);
  if (!Number.isInteger(retentionDays) || retentionDays < 7 || retentionDays > 3650) {
    throw new Error("BACKUP_RETENTION_DAYS must be a whole number between 7 and 3650.");
  }

  const intervalHours = Number(env.BACKUP_INTERVAL_HOURS || 24);
  if (!Number.isFinite(intervalHours) || intervalHours < 1 || intervalHours > 168) {
    throw new Error("BACKUP_INTERVAL_HOURS must be between 1 and 168.");
  }

  const prefix = String(env.BACKUP_PREFIX || "ew-dashboard")
    .replace(/^\/+|\/+$/g, "")
    .replace(/[^a-zA-Z0-9!_.*'()\-/]/g, "-") || "ew-dashboard";

  return {
    endpoint,
    region: String(env.BACKUP_S3_REGION || "auto").trim(),
    bucket: String(env.BACKUP_S3_BUCKET).trim(),
    accessKeyId: String(env.BACKUP_S3_ACCESS_KEY_ID).trim(),
    secretAccessKey: String(env.BACKUP_S3_SECRET_ACCESS_KEY).trim(),
    encryptionKey: decodeEncryptionKey(env.BACKUP_ENCRYPTION_KEY),
    prefix,
    retentionDays,
    intervalHours
  };
}

function makeS3Client(config) {
  return new S3Client({
    region: config.region,
    endpoint: config.endpoint,
    credentials: {
      accessKeyId: config.accessKeyId,
      secretAccessKey: config.secretAccessKey
    }
  });
}

async function* encryptedFileChunks(filePath, key, iv) {
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  // Format: 7-byte magic, 12-byte IV, ciphertext, then 16-byte GCM tag.
  yield Buffer.concat([FORMAT_MAGIC, iv]);
  for await (const chunk of createReadStream(filePath)) {
    const encrypted = cipher.update(chunk);
    if (encrypted.length) yield encrypted;
  }
  const finalChunk = cipher.final();
  if (finalChunk.length) yield finalChunk;
  yield cipher.getAuthTag();
}

async function pruneOldBackups(client, config) {
  const cutoff = Date.now() - config.retentionDays * 24 * 60 * 60 * 1000;
  const prefix = `${config.prefix}/`;
  let continuationToken;
  let deleted = 0;

  do {
    const page = await client.send(new ListObjectsV2Command({
      Bucket: config.bucket,
      Prefix: prefix,
      ContinuationToken: continuationToken,
      MaxKeys: 1000
    }));

    for (const object of page.Contents || []) {
      const key = object.Key || "";
      // Only prune files created by this app; leave unrelated bucket contents alone.
      if (!/^ew-dashboard-\d{4}-\d{2}-\d{2}T[\d-]+Z\.sqlite\.enc$/.test(key.slice(prefix.length))) continue;
      if (!object.LastModified || object.LastModified.getTime() >= cutoff) continue;
      await client.send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key }));
      deleted += 1;
    }
    continuationToken = page.IsTruncated ? page.NextContinuationToken : undefined;
  } while (continuationToken);

  return deleted;
}

/** Creates a consistent SQLite snapshot, encrypts it locally, then uploads only ciphertext. */
export async function runCloudBackup(db, { config = getCloudBackupConfiguration(), now = new Date() } = {}) {
  if (!config) return null;

  const client = makeS3Client(config);
  const tempDir = await mkdtemp(path.join(os.tmpdir(), "ew-dashboard-backup-"));
  const snapshotPath = path.join(tempDir, "database.sqlite");
  const encryptedPath = path.join(tempDir, "database.sqlite.enc");
  const stamp = now.toISOString().replaceAll(":", "-").replaceAll(".", "-");
  const key = `${config.prefix}/ew-dashboard-${stamp}.sqlite.enc`;
  const iv = randomBytes(12);

  try {
    await db.backup(snapshotPath);
    await pipeline(
      Readable.from(encryptedFileChunks(snapshotPath, config.encryptionKey, iv)),
      createWriteStream(encryptedPath, { flags: "wx", mode: 0o600 })
    );

    const encryptedSize = (await stat(encryptedPath)).size;
    await client.send(new PutObjectCommand({
      Bucket: config.bucket,
      Key: key,
      Body: createReadStream(encryptedPath),
      ContentLength: encryptedSize,
      ContentType: "application/octet-stream",
      Metadata: {
        "backup-format": "ewdbak1",
        "encrypted": "aes-256-gcm"
      }
    }));

    let pruned = 0;
    try {
      pruned = await pruneOldBackups(client, config);
    } catch (error) {
      // A successful upload remains successful if retention cleanup is temporarily unavailable.
      console.error("[Backup] Uploaded successfully, but old-backup cleanup failed:", error.message);
    }

    return { key, encryptedBytes: encryptedSize, pruned };
  } finally {
    client.destroy();
    await rm(tempDir, { recursive: true, force: true });
  }
}

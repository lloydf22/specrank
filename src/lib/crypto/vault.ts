import { createCipheriv, createDecipheriv, randomBytes } from "crypto";

const ALGO = "aes-256-gcm";

function masterKey(): Buffer {
  const hex = process.env.ENCRYPTION_MASTER_KEY;
  if (!hex || !/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new Error("ENCRYPTION_MASTER_KEY must be set to 64 hex characters (32 bytes).");
  }
  return Buffer.from(hex, "hex");
}

/** Returns `iv:authTag:ciphertext` (all hex). */
export function encryptApiKey(plainText: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGO, masterKey(), iv);
  const encrypted = Buffer.concat([cipher.update(plainText, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv.toString("hex"), tag.toString("hex"), encrypted.toString("hex")].join(":");
}

export function decryptApiKey(cipherPayload: string): string {
  const [ivHex, tagHex, dataHex] = cipherPayload.split(":");
  if (!ivHex || !tagHex || !dataHex) throw new Error("Malformed encrypted key payload.");
  const decipher = createDecipheriv(ALGO, masterKey(), Buffer.from(ivHex, "hex"));
  decipher.setAuthTag(Buffer.from(tagHex, "hex"));
  return Buffer.concat([decipher.update(Buffer.from(dataHex, "hex")), decipher.final()]).toString("utf8");
}

/** Safe-to-display mask, e.g. "...a9f2". Never reveals more than 4 chars. */
export function lastFour(plainText: string): string {
  return `...${plainText.slice(-4)}`;
}

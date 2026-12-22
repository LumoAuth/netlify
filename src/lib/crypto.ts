import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/**
 * LumoAuth API keys are encrypted before they go into Netlify's team configuration.
 * A build can read that configuration, and a build runs code that the extension does not control.
 * Only the extension's own functions hold EXTENSION_ENCRYPTION_KEY.
 */
export class EncryptionKeyError extends Error {}

const loadKey = (hex = process.env.EXTENSION_ENCRYPTION_KEY): Buffer => {
  if (!hex || !/^[0-9a-f]{64}$/i.test(hex)) {
    throw new EncryptionKeyError("EXTENSION_ENCRYPTION_KEY must be 64 hexadecimal characters (openssl rand -hex 32)");
  }
  return Buffer.from(hex, "hex");
};

/** `context` ties the ciphertext to one connection of one team, so a copy elsewhere does not decrypt. */
export const encrypt = (plaintext: string, context: string, key = loadKey()): string => {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv).setAAD(Buffer.from(context));
  const body = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  return `v1.${Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url")}`;
};

export const decrypt = (sealed: string, context: string, key = loadKey()): string => {
  const [version, data] = sealed.split(".");
  const bytes = Buffer.from(data ?? "", "base64url");
  if (version !== "v1" || bytes.length < 29) throw new Error("Unknown ciphertext");
  const decipher = createDecipheriv("aes-256-gcm", key, bytes.subarray(0, 12), { authTagLength: 16 })
    .setAAD(Buffer.from(context))
    .setAuthTag(bytes.subarray(12, 28));
  return Buffer.concat([decipher.update(bytes.subarray(28)), decipher.final()]).toString("utf8");
};

export const keyContext = (teamId: string, connectionId: string): string => `${teamId}:${connectionId}`;

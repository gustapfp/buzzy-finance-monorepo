import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { ALGORITHM, DEVELOPMENT_KEY, IV_BYTES, KEY_BYTES, TAG_BYTES, VERSION } from "./consts";

// Node decodes base64 leniently, so a value counts only when encoding it again gives the same text.
const decode = (text: string, encoding: "base64" | "base64url"): Buffer | null => {
  const bytes = Buffer.from(text, encoding);
  return bytes.toString(encoding) === text ? bytes : null;
};

export const encryptionKey = (): Buffer => {
  const value = process.env.PLUGGY_ENCRYPTION_KEY ?? "";
  const key = decode(value, "base64");
  if (key?.length !== KEY_BYTES) {
    throw new Error("PLUGGY_ENCRYPTION_KEY must be the base64 of exactly 32 bytes");
  }
  if (process.env.NODE_ENV === "production" && value === DEVELOPMENT_KEY) {
    throw new Error("PLUGGY_ENCRYPTION_KEY must not be the committed development key in production");
  }
  return key;
};

export const encryptSecret = (secret: string, ownerId: string): string => {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, encryptionKey(), iv, { authTagLength: TAG_BYTES });
  cipher.setAAD(Buffer.from(ownerId));
  const ciphertext = Buffer.concat([cipher.update(secret, "utf8"), cipher.final()]);
  return [VERSION, ...[iv, cipher.getAuthTag(), ciphertext].map((part) => part.toString("base64url"))].join(".");
};

export const decryptSecret = (stored: string, ownerId: string): string | null => {
  const [version, ...parts] = stored.split(".");
  const [iv, tag, ciphertext] = parts.map((part) => decode(part, "base64url"));
  if (version !== VERSION || parts.length !== 3 || !iv || !tag || !ciphertext) {
    return null;
  }
  try {
    const decipher = createDecipheriv(ALGORITHM, encryptionKey(), iv, { authTagLength: TAG_BYTES });
    decipher.setAAD(Buffer.from(ownerId));
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ciphertext), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
};

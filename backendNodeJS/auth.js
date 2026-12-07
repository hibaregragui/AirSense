// Password checking. The `mot_de_passe` column can hold any of these:
//   1. plain text                      (what you type in phpMyAdmin)
//   2. SHA-256 / SHA-512 hex           (phpMyAdmin function SHA2, or SQL: SHA2('password', 256))
//   3. "salt:hash" made by scrypt      (what create-user.js writes, the strongest)
import crypto from "crypto";
import { promisify } from "util";

const scrypt = promisify(crypto.scrypt);
const KEYLEN = 64;
const sha = (alg, text) => crypto.createHash(alg).update(text).digest("hex");

// compares two strings in constant time (both are hashed first so the lengths match)
const safeEqual = (a, b) =>
  crypto.timingSafeEqual(crypto.createHash("sha256").update(a).digest(), crypto.createHash("sha256").update(b).digest());

export async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const hash = await scrypt(password, salt, KEYLEN);
  return `${salt.toString("hex")}:${hash.toString("hex")}`;
}

export async function verifyPassword(password, stored) {
  stored = String(stored || "");
  if (!stored) return false;

  if (/^[0-9a-f]{32}:[0-9a-f]{128}$/i.test(stored)) {                 // 3. scrypt
    const [saltHex, hashHex] = stored.split(":");
    const expected = Buffer.from(hashHex, "hex");
    const actual = await scrypt(password, Buffer.from(saltHex, "hex"), expected.length);
    return crypto.timingSafeEqual(actual, expected);
  }
  if (/^[0-9a-f]{64}$/i.test(stored)) return safeEqual(sha("sha256", password), stored.toLowerCase());   // 2. SHA-256
  if (/^[0-9a-f]{128}$/i.test(stored)) return safeEqual(sha("sha512", password), stored.toLowerCase());  // 2. SHA-512
  return safeEqual(password, stored);                                                                    // 1. plain text
}

// settings 에 넣는 비밀값(API 키) 암호화. AES-256-GCM, 키는 APP_SECRET 에서 만든다.
// 저장 형식: v1.<iv>.<tag>.<암호문> (각 base64url)
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

const MIN_SECRET_LENGTH = 32;

function keyFrom(secret: string | undefined): Buffer {
  if (!secret || secret.length < MIN_SECRET_LENGTH) {
    throw new Error(
      `APP_SECRET 이 없거나 ${MIN_SECRET_LENGTH}자보다 짧습니다. openssl rand -base64 32 로 만들어 넣으세요.`,
    );
  }
  return createHash("sha256").update(secret, "utf8").digest();
}

export function encrypt(plain: string, secret = process.env.APP_SECRET): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", keyFrom(secret), iv);
  const body = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv, cipher.getAuthTag(), body].map((p) => (typeof p === "string" ? p : p.toString("base64url"))).join(".");
}

export function decrypt(stored: string, secret = process.env.APP_SECRET): string {
  const [version, iv, tag, body] = stored.split(".");
  if (version !== "v1" || !iv || !tag || body === undefined) throw new Error("암호화된 설정값 형식이 아닙니다.");
  const decipher = createDecipheriv("aes-256-gcm", keyFrom(secret), Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  try {
    return Buffer.concat([decipher.update(Buffer.from(body, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    // 값 자체는 로그에 남기지 않는다.
    throw new Error("설정값을 복호화하지 못했습니다. APP_SECRET 이 저장할 때와 같은지 확인하세요.");
  }
}

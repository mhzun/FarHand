// 管理面登录（总纲安全红线落地）：PBKDF2-HMAC-SHA256 ≥600000 迭代 + 盐 + pepper；
// 不存在账号也跑假哈希防枚举；比较用恒时（timingSafeEqual 等价实现，Workers 无 Node crypto）。
// 真实部署时 /admin 路径整体由 Cloudflare Access 边缘圈定（A-17；此实现为其后的登录页兜底）。
import { audit } from "./audit";

export const PBKDF2_ITERATIONS = 600000;
const SALT_BYTES = 16;
const DK_LEN = 32;

// 占位测试凭据（仅测试进程内存使用；真实值一律 wrangler secret put，不写代码/git）
export const TEST_ONLY = { iterations: PBKDF2_ITERATIONS };

async function pbkdf2(password: string, salt: Uint8Array, pepper: string, iterations: number): Promise<Uint8Array> {
  const enc = new TextEncoder();
  const baseKey = await crypto.subtle.importKey(
    "raw", enc.encode(password + pepper), "PBKDF2", false, ["deriveBits"],
  );
  const bits = await crypto.subtle.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as BufferSource, iterations }, baseKey, DK_LEN * 8,
  );
  return new Uint8Array(bits);
}

function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) {
    // 长度不等仍做全程比较（恒时），再返回 false
    let d = 1;
    for (let i = 0; i < b.length; i++) d |= (b[i] ?? 0) ^ 0;
    return false;
  }
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a[i]! ^ b[i]!;
  return diff === 0;
}

export interface AdminAuthEnv {
  PBKDF2_PEPPER?: string;
  ADMIN_PASSWORD_HASH?: string; // "iterations$base64salt$base64hash"（真实部署经 secret 注入）
}

function packHash(iterations: number, salt: Uint8Array, hash: Uint8Array): string {
  const b64 = (u: Uint8Array) => btoa(String.fromCharCode(...u));
  return `${iterations}$${b64(salt)}$${b64(hash)}`;
}

function unpackHash(stored: string): { iterations: number; salt: Uint8Array; hash: Uint8Array } | null {
  const parts = stored.split("$");
  if (parts.length !== 3) return null;
  const [it, s, h] = parts;
  const salt = Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
  const hash = Uint8Array.from(atob(h), (c) => c.charCodeAt(0));
  return { iterations: parseInt(it, 10), salt, hash };
}

/** 校验登录；无论账号是否存在都执行同量级 PBKDF2（防枚举）。恒时比较。 */
export async function verifyAdminLogin(
  password: string,
  env: AdminAuthEnv,
): Promise<{ ok: boolean; iterationsUsed: number }> {
  const pepper = env.PBKDF2_PEPPER ?? "";
  const stored = env.ADMIN_PASSWORD_HASH;
  if (stored) {
    const unpacked = unpackHash(stored);
    if (unpacked && unpacked.iterations >= PBKDF2_ITERATIONS) {
      const attempt = await pbkdf2(password, unpacked.salt, pepper, unpacked.iterations);
      const ok = timingSafeEqual(attempt, unpacked.hash);
      audit("login", ok ? "allow" : "deny", { kind: "admin" });
      return { ok, iterationsUsed: unpacked.iterations };
    }
  }
  // 防枚举：无有效存储哈希时对随机盐跑同迭代数假哈希，返回 deny（耗时与真实校验相近）
  const fakeSalt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  await pbkdf2(password, fakeSalt, pepper, PBKDF2_ITERATIONS);
  audit("login", "deny", { kind: "admin", reason: "no_account" });
  return { ok: false, iterationsUsed: PBKDF2_ITERATIONS };
}

/** 生成存储串（首次设置管理员密码用；测试用占位值，真实值走 secret）。 */
export async function makeAdminPasswordHash(password: string, pepper: string): Promise<string> {
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const hash = await pbkdf2(password, salt, pepper, PBKDF2_ITERATIONS);
  return packHash(PBKDF2_ITERATIONS, salt, hash);
}

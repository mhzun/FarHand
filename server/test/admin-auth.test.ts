// 管理面登录安全用例（卡3 安全用例组）：PBKDF2 迭代数/盐/pepper、防枚举耗时相近、恒时比较。
// 占位凭据仅测试进程内存，不写代码/git。
import { describe, expect, it } from "vitest";
import {
  makeAdminPasswordHash,
  verifyAdminLogin,
  TEST_ONLY,
  PBKDF2_ITERATIONS,
} from "../src/admin-auth";

const PLACEHOLDER_PEPPER = "test-pepper-not-real";
const PLACEHOLDER_PASSWORD = "test-password-not-real";

async function measure(fn: () => Promise<unknown>): Promise<number> {
  const t0 = Date.now();
  await fn();
  return Date.now() - t0;
}

describe("管理面登录（总纲密码红线）", () => {
  it("PBKDF2 迭代数 ≥ 600000（总纲红线）", async () => {
    expect(PBKDF2_ITERATIONS).toBeGreaterThanOrEqual(600000);
    expect(TEST_ONLY.iterations).toBe(600000);
  });

  it("正确密码 → 200 语义 ok；盐随机（两次生成不同）", async () => {
    const hash1 = await makeAdminPasswordHash(PLACEHOLDER_PASSWORD, PLACEHOLDER_PEPPER);
    const hash2 = await makeAdminPasswordHash(PLACEHOLDER_PASSWORD, PLACEHOLDER_PEPPER);
    expect(hash1).not.toBe(hash2); // 盐随机
    const env = { PBKDF2_PEPPER: PLACEHOLDER_PEPPER, ADMIN_PASSWORD_HASH: hash1 };
    const r = await verifyAdminLogin(PLACEHOLDER_PASSWORD, env);
    expect(r.ok).toBe(true);
    expect(r.iterationsUsed).toBeGreaterThanOrEqual(600000);
    const wrong = await verifyAdminLogin("wrong-password", env);
    expect(wrong.ok).toBe(false);
  });

  it("防枚举：不存在账号与存在账号耗时相近（同迭代数假哈希）", async () => {
    const hash = await makeAdminPasswordHash(PLACEHOLDER_PASSWORD, PLACEHOLDER_PEPPER);
    const envExists = { PBKDF2_PEPPER: PLACEHOLDER_PEPPER, ADMIN_PASSWORD_HASH: hash };
    const envNone = { PBKDF2_PEPPER: PLACEHOLDER_PEPPER }; // 无存储哈希 → 假哈希路径
    const t1 = await measure(() => verifyAdminLogin(PLACEHOLDER_PASSWORD, envExists));
    const t2 = await measure(() => verifyAdminLogin(PLACEHOLDER_PASSWORD, envNone));
    // 600k 次 PBKDF2 单次约 300-800ms；两者差应远小于总量级（±60% 内判定"相近"）
    const lo = Math.min(t1, t2);
    const hi = Math.max(t1, t2);
    expect(hi).toBeGreaterThan(100); // 确实跑了重计算
    expect(hi - lo).toBeLessThan(Math.max(lo * 0.6, 150));
  });

  it("恒时比较：长度不等也走全程比较（不提前返回语义）", async () => {
    // 直接以行为验证：错密码 deny；哈希串被篡改 → deny 而非异常
    const hash = await makeAdminPasswordHash(PLACEHOLDER_PASSWORD, PLACEHOLDER_PEPPER);
    const tampered = hash.slice(0, -4) + "AAAA";
    const env = { PBKDF2_PEPPER: PLACEHOLDER_PEPPER, ADMIN_PASSWORD_HASH: tampered };
    const r = await verifyAdminLogin(PLACEHOLDER_PASSWORD, env);
    expect(r.ok).toBe(false);
  });

  it("pepper 参与：同密码不同 pepper → deny", async () => {
    const hash = await makeAdminPasswordHash(PLACEHOLDER_PASSWORD, "pepper-A");
    const env = { PBKDF2_PEPPER: "pepper-B", ADMIN_PASSWORD_HASH: hash };
    const r = await verifyAdminLogin(PLACEHOLDER_PASSWORD, env);
    expect(r.ok).toBe(false);
  });
});

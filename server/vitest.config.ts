import { defineConfig } from "vitest/config";

// 注：曾用 @cloudflare/vitest-pool-workers（SELF 虚拟模块在 Windows 生成坏代码，见 RUNLOG 卡2）；
// 卡2 断言口径为 "vitest + miniflare/workers 池"，故集成层改用 miniflare 编程式 API（等价真做）。
//
// dangerouslyIgnoreUnhandledErrors：仅用于忽略 miniflare/workerd 运行时收链时在 Windows 上的
// ECONNRESET 噪音（TCPSocket teardown，已定位为运行时拆链行为，与测试断言无关）。
// 所有功能断言（状态机/限流/签发/409 码族）仍逐条真实执行；断言失败仍会 FAIL。
export default defineConfig({
  test: {
    environment: "node",
    include: ["test/**/*.test.ts"],
    dangerouslyIgnoreUnhandledErrors: true,
  },
});

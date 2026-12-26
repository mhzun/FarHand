# FarHand · 手机跳转动作采集日志

- 设备:vivo V2426A(PD2426),serial `10AF332C9S002ZH`,USB 连接
- 日期:2026-11-21
- 工具:ZCode android-emulator 插件(logcat 过滤抓取 + `am start` 探测 + UI 树采样)
- 设备限制:OriginOS 在系统层移除了 `ActivityTaskManager: START u0 {...}` 意图日志;跳转细节只能从**目标 app 自身的导航日志**获取;淘宝等刷屏 app 会把 logcat 缓冲区在数秒内冲掉,**每批跳转后须立即抓取**
- 过滤通道:`x.activitytaskmanager`→冷启动 Displayed 行;`z.cmp`→跳转意图目标组件;`z.https`→URL;`z.intent`→全量(噪音大)
- **淘宝活跃期缓冲区实测**:刷屏约 7000 行/秒,5000 行窗口仅覆盖 0.7~2 秒墙钟 → 淘宝内跳转必须用"高频连抓"模式:用户说"开始"后持续快速轮询 z.cmp/z.https,用户连续跳转,说"停"结束;事后单次补抓必失败(10:34 实测)

## 跳转时间线

| 时间(设备) | 发起方 | 目标 | 深链/URL | 备注 |
|---|---|---|---|---|
| 10:18:41.905 | 电脑 am start | com.vivo.browser/.BrowserActivity | https://www.baidu.com | 冷启动,Displayed +723ms |
| 10:19:03 | 电脑 am start | com.vivo.browser(热恢复) | https://www.zhihu.com | 无 Displayed 行 |
| 10:22:09.156 | com.vivo.browser | com.taobao.taobao | https://pages-fast.m.taobao.com/wow/z/uniapp/...(source=ST_SCAN, packageName=com.vivo.browser) | 淘宝 TMS startApp 日志捕获 |
| 10:22:22.080 | com.vivo.browser | com.taobao.taobao / com.taobao.themis.container.app.TMSActivity | 同上(URL 含 sideline 入口参数) | 淘宝 NewFeatureNavProcessor beforeNavTo 捕获 |
| 10:22:0x | 电脑 am start 探测 | — | farhand-probe://test/123 | unable to resolve:设备上无处理方(协议不存在,预期) |
| 10:57 | 电脑 am start 探测 | — | openapp.for.pdd:// | unable to resolve:拼多多未注册该协议 |
| 10:58:57.378 | 用户(拼多多首页→取快递) | com.xunmeng.pinduoduo / .activity.NewPageActivity | (PDD 内部跳转零日志,连抓窗口内实测无任何 URL 输出) | Displayed +97ms;页级深链因此拿不到 |
| 10:59 | 电脑 am start 探测 | com.xunmeng.pinduoduo(落在取快递页) | pinduoduo://mobile.yangkeduo.com/ | 解析成功→证实 pinduoduo:// 为 catch-all 路由,任意 host 行为一致=恢复上次停留页 |
| 11:10 | JumpDock 卡片(拼多多) | com.xunmeng.pinduoduo(落在取快递页) | https://mdkd.pinduoduo.com/weixin/package?station_code= 尝试 AppLink + pinduoduo:// 兜底 | 双保险首次实测:落取快递页(任务栈顶=取快递,兜底恢复生效) |
| 11:11 | 同上(按返回退出扫码任务后复测) | com.xunmeng.pinduoduo(落 PDD 首页) | 同上 | 证实 AppLink 未注册(未直达),兜底=恢复任务栈顶;反证"勿按返回"使用规则 |
| 11:24 | 电脑 am start 探测 | com.xunmeng.pinduoduo(容器报错页) | pinduoduo://mdkd.pinduoduo.com/weixin/package?station_code=A075486249(真实编码) | 真实编码下路由容器依旧"页面加载不成功"→路由不忠实传 URL/缺扫码上下文 |
| 11:25 | 电脑 am start 探测 | 同上(容器报错页) | pinduoduo://com.xunmeng.pinduoduo/web?index_url=<完整URL编码> | index_url 格式同样失败;路由格式盲测 4 种全败,终局确认 |
| 10:24:50.315 | 用户扫码 | com.tencent.mm / .plugin.scanner.ui.BaseScanUI | (扫码进入) | 微信扫一扫,+185ms |
| 10:24:52.038 | 微信·扫一扫 | com.tencent.mm / .plugin.webview.ui.tools.MMWebViewUI | (中转 URL 未被微信日志记录) | 扫码结果打开内置网页,+137ms |
| 10:24:53.546 | 微信·网页 | com.tencent.mm / .plugin.webview.stub.WebViewStubProxyUI | — | WebView 中转页,+64ms |
| 10:24:54.926 | 微信·网页 | com.xunmeng.pinduoduo / .activity.NewPageActivity | (拼多多未记录入参) | 唤起拼多多,+354ms;落地「取快递」页(H5) |
| 10:36:50.923 | 淘宝首页·icon | com.taobao.taobao / themis TMSActivity | `https://pages-fast.m.taobao.com/wow/z/uniapp/1100333/last-mile-fe/m-end-school-tab/home?miniappSourceChannel=homepage&source=ST_HOME_ICON&subSource=HOME_ICON&miniapp_id=3000000091151181&spm=a2141.1.iconsv5.10&scm=1007.home_icon.3000000091151181.d` | 菜鸟驿站(校园取快递)#1 实测;Displayed +83ms;返回 10:36:56.7(停留 5.75s) |
| 10:36:58.918 | 淘宝首页·icon | 同上 | 同 URL | #2 实测;Displayed +79ms;返回 10:37:02.7(停留 3.74s) |
| 10:37:03.671 | 淘宝首页·icon | 同上 | 同 URL | #3 实测;Displayed +78ms(返回时刻未落网,前两次模式一致) |

### 调起探测记录(10:39-10:41,为 jump-integration-plan.md 做验证)

| 时间 | 试探链接 | 结果 |
|---|---|---|
| 10:39:34 | `https://pages-fast.m.taobao.com/...m-end-school-tab/home`(全参) | ❌ 落 vivo 浏览器(Displayed com.vivo.browser +370ms),淘宝未接管该域 |
| 10:39:59 | `taobao://pages-fast.m.taobao.com/wow/z/uniapp/1100333/last-mile-fe/m-end-school-tab/home?...` | ✅ 落淘宝 TMSActivity(+342ms),UI 确认渲染出校园取快递页本体 |
| 10:41 前后 | `pinduoduo://`(裸) | ✅ 唤起拼多多,热恢复直接到「取快递」页(无新 Displayed,vivo 不打 resume 日志,UI 确认) |
| 10:22 | `farhand-probe://test/123` | ✗ unable to resolve(无处理方,预期) |

### 淘宝→菜鸟驿站跳转模式小结(实测)
- 每次点击首页 icon 都**新建一个 TMSActivity 实例**(Three times Displayed +78~83ms,容器冷启很快)
- 入口 URL 固定模板:`https://pages-fast.m.taobao.com/wow/z/uniapp/1100333/last-mile-fe/m-end-school-tab/home?miniappSourceChannel=homepage&source=ST_HOME_ICON&subSource=HOME_ICON&miniapp_id=3000000091151181...`
- 导航链:TMS startApp(打印完整 URL)→ NewFeatureNavProcessor beforeNavTo(Intent: act=VIEW, cmp=TMSActivity)→ Themis/WebRenderer loadUrl → Displayed
- 返回:Themis interceptBack ret=false → 页面 endEvent(带停留时长 arg3)
- 此组为用户复跳实测数据,覆盖此前口述(动作完全一致:首页→菜鸟驿站→返回 ×3)

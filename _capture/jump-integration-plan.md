# FarHand · 外部跳转集成方案(实测验证版)

> 数据来源:`_capture/jumps.md` 实测采集 + 2026-11-21 本机(vivo V2426A,OriginOS)探测验证
> 目标:从 FarHand 调起 淘宝·菜鸟驿站(校园取快递) 与 拼多多·取快递 两个页面

## 一、结论速查

| 目标页面 | 方案 | 实测结果 | 置信度 |
|---|---|---|---|
| 淘宝·菜鸟驿站(校园取快递首页) | `taobao://` scheme + 页面 host/path | 直接落到 TMSActivity 容器,页面完整渲染(单号查询/代取/身份码等) | ✅ 端到端验证 |
| 淘宝·同页 | `https://` 原始 URL | ❌ 被 vivo 浏览器截胡(淘宝未验证该域 App Links),**不可作主方案** | ✅ 已排雷 |
| 拼多多·取快递页 | `pinduoduo://` 裸 scheme | ✅ 成功唤起,热恢复直接落在「取快递」页(用户上次停留页) | ✅ 验证(恢复语义) |
| 拼多多·取快递页(冷态直达) | 页面级深链 | ⚠️ 未捕获(PDD 不打印入参、H5 无地址栏)→ 获取路径见 §3 | — |

## 二、淘宝·菜鸟驿站(主方案,可直接抄)

```text
taobao://pages-fast.m.taobao.com/wow/z/uniapp/1100333/last-mile-fe/m-end-school-tab/home
        ?miniappSourceChannel=homepage&source=ST_HOME_ICON&subSource=HOME_ICON
        &miniapp_id=3000000091151181&spm=a2141.1.iconsv5.10&scm=1007.home_icon.3000000091151181.d
```

- 落地组件:`com.taobao.taobao/com.taobao.themis.container.app.TMSActivity`(Themis 小程序容器)
- 规律:**`taobao://` + 任意 m.taobao.com H5 的 host/path** 会被手淘 scheme 路由接管 → 这是一条通用规律,其它淘宝内页面只要拿到 https URL,把协议头换成 `taobao://` 即可(通用性待逐页验证)
- 参数:跟踪类参数(`asac`/`utparam`/`traceId`)已实测**可省**;`source=ST_HOME_ICON`/`subSource=HOME_ICON` 建议保留(landing 状态正确);`miniapp_id=3000000091151181` 是菜鸟校园取快递小程序 id
- 冷启动:会先过手淘闪屏再路由(正常行为);热态直达
- 若不装淘宝:`ActivityNotFoundException` → 降级

## 三、拼多多·取快递(最终形态:应用级 + 恢复语义)

**2026-11-21 补充侦查(全部实测)**:
- PDD 内部跳转(首页→取快递)**零日志**:连抓窗口内亲眼观测 NewPageActivity Displayed +97ms,无任何 URL/intent 输出——PDD 比 vivo 封得更死;
- 页面无分享/复制链接入口(仅"投诉反馈");
- `openapp.for.pdd://` 未注册(unable to resolve);
- `pinduoduo://` 是 **catch-all 路由**:任意 host/path(如 `pinduoduo://mobile.yangkeduo.com/`)都解析成功且行为一致——盲猜路径无效,探测到此为止。

**最终行为**:`pinduoduo://` = 唤起拼多多并**恢复上次停留页**(实测两次:10:41、10:59 均落在取快递页)。使用模式:**把取快递页留在 PDD 前台(在 PDD 里别退回首页),JumpDock 卡片即每次直达**;若上次停在首页,则落到首页、需再点一下快递入口。

**2026-11-21 终局验证(全部实测)**:
- 二维码里的链接就是空参模板 `https://mdkd.pinduoduo.com/weixin/package?station_code=`(无站点编码),PDD 扫码后靠登录态识别站点;
- 该 H5 是**微信 OAuth 门禁页**:curl 实测 302 → `open.weixin.qq.com/connect/oauth2/authorize`(appid wx913449bbda3b9f9a),非微信 UA 只能得到"请在微信客户端打开链接";
- `Intent(https://mdkd...) + setPackage(com.xunmeng.pinduoduo)` 实测 ActivityNotFoundException → **PDD 未注册该域 AppLink**;
- JumpDock 拼多多卡片最终采用**双保险**:`tryStart(https+setPackage)`(若未来 PDD 注册 AppLink 自动升级为直达)→ 失败退回 `pinduoduo://`(恢复上次停留页)。

**用户使用规则(实测成立)**:扫码进入取快递页后**用 Home/多任务键离开(勿按返回)**——返回会结束整个扫码任务;只要该页面存活,PDD 卡片每次直达(11:10 实测);若按过返回(11:11 实测)则落首页,需重新扫码。

**"借道微信"方案终局(11:22 实测证伪)**:`Intent(VIEW, oauth_url).setPackage(com.tencent.mm)` 与 `Intent(VIEW, mdkd_url).setPackage(com.tencent.mm)` 均 ActivityNotFoundException——**微信 manifest 未注册任何 https intent-filter**(连自家 open.weixin.qq.com 都不对外),`weixin://dl/scan` 也已被封(11:14 实测拦截页)。结论:**外部 app 无法把 URL 注入微信内置浏览器**,微信只能作为人工环节存在(用户在微信里点聊天链接或扫码)。

**拼多多卡最终调用链(已上线)**:OAuth@微信 → mdkd@微信 → pinduoduo://(前两级当前必失败,但若微信/PDD 未来注册 filter 会自动升级;失败耗时微秒级,无感)。

**推荐日常形态(最终)**:把 `https://mdkd.pinduoduo.com/weixin/package?station_code=A075486249`(用户驿站完整链接,站点钉死)发到微信「文件传输助手」→ 以后每天:微信 → 文件传输助手 → 点链接 → 静默 OAuth → 自动唤起拼多多取快递页(3 步、免实体码、不依赖拼多多任务栈状态)。微优化:长按文件传输助手聊天 → 添加到桌面,再省一步。

## 四、FarHand 集成代码(Android 侧,Kotlin)

```kotlin
object DeepLinker {
    /** 返回 true=已唤起;false=目标未安装(由调用方决定降级动作) */
    fun open(context: Context, uri: String, targetPackage: String?): Boolean {
        val intent = Intent(Intent.ACTION_VIEW, Uri.parse(uri)).apply {
            addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
            targetPackage?.let { setPackage(it) }   // 限定包名:防选择框、防被浏览器截胡
        }
        return try { context.startActivity(intent); true }
        catch (e: ActivityNotFoundException) { false }
    }

    fun openTaobaoCainiao(context: Context): Boolean {
        val ok = open(context,
            "taobao://pages-fast.m.taobao.com/wow/z/uniapp/1100333/last-mile-fe/m-end-school-tab/home" +
            "?miniappSourceChannel=homepage&source=ST_HOME_ICON&subSource=HOME_ICON" +
            "&miniapp_id=3000000091151181",
            "com.taobao.taobao")
        if (!ok) open(context, "market://details?id=com.taobao.taobao", null)  // 降级:商店
        return ok
    }

    fun openPdd(context: Context): Boolean =
        open(context, "pinduoduo://", "com.xunmeng.pinduoduo")
        // false 时降级: market://details?id=com.xunmeng.pinduoduo
}
```

注意:
- **`taobao://`/`pinduoduo://` 带 setPackage**;`https://` 降级链接**不要** setPackage(否则淘宝没接管的域会直接抛异常,而浏览器本可打开)。
- Flutter 侧:建议 MethodChannel 包一层(能拿到 true/false 做降级 UI);用 `android_intent_plus` 也可(`AndroidIntent(action: ACTION_VIEW, data: uri, package: 'com.taobao.taobao')`),但它拿不到同步结果。

## 五、风险与兼容性

1. **OriginOS 跳转确认框(实测)**:第三方 app 首次发起深链,vivo 会弹系统确认(AppJumpPrompt:始终打开/仅打开一次/取消);用户选"始终打开"后同一 调用方→目标 组合不再弹。FarHand 集成后首次跳转要引导用户选"始终打开";
2. scheme 路由是目标 app 私有行为,**版本更新可能变化** → FarHand 首次运行建议做一次探活(调起后 2s 内无前台切换即提示用户),失败自动降级;
2. App Links/浏览器截胡因 ROM 而异(本机 vivo 实测 https 被截),**方案一律以 scheme 为主、https 仅作 web 兜底**;
3. 菜鸟驿站页为登录态相关内容(包裹列表),未登录用户落地到登录引导,属正常;
4. 本方案仅在本机(vivo V2426A/OriginOS)验证过,上架前建议在小米/华为/三星各验一轮(方法:同一批链接用 `adb shell am start -a android.intent.action.VIEW -d <uri>` 跑一遍即可)。

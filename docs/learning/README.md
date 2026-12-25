# docs/learning — Venera 漫画源学习产物

本目录是 2026-12-25 学习 Venera 漫画源开发时产生的全部文件，主笔记在上一级：[`../Venera漫画源开发学习笔记.md`](../Venera漫画源开发学习笔记.md)。

| 文件 | 说明 |
|---|---|
| `hello_source_skeleton.js` | 按 `_template_.js` 与 VeneraX 解析器整理的最小源骨架（类名 `HelloSource`，key `hello_example`）。以 `_` 开头以外的文件名不会被 CI 当成待发布源，但它在 `docs/` 下、不在 `index.json` 中，不会被应用加载。 |
| `source_lint.mjs` | Node 结构自检器：在 `vm` 沙箱里加载仓库根的 `_venera_.js`，实例化源并检查元数据、explore/category/categoryComics/search/favorites/comic/settings/translation 的结构。不访问网络。 |
| `mynos_selftest.mjs` | 实战源的离线向量 + 真接口自测：用 Node 的 `https`/`zlib`/`node:crypto` 复刻 `_venera_.js` 的 `Network`/`Convert` 垫片（**严格桥接**：`Convert` 字节入参只接受 `ArrayBuffer`，字节返回值也是 `ArrayBuffer`，与真实 flutter_qjs 一致），加载根目录 `mynos.js`，先验证 native 样本向量（sign1/sign2/nativeGetSign/JCT），再走真接口测搜索、单一发现页「推荐」（1.0.5 起使用共享五组筛选：排序、分类、地区、状态、标签；`options` 位置、`filters[label]`、显示名、白名单与旧 `update` 兜底）、分类页「喵诺斯漫画」全部栏目与 `categoryComics` 筛选（固定前置排序、分类、地区、状态、标签；隐藏已由栏目固定的维度；`showWhen` 可见性矩阵、每类预设/叠加筛选的真实请求路径与分页、结果非空）、**16 个排行榜**（真实调用、`relationId` 映射、首位详情/章节）、**实时返回的新漫画**的章节列表、封面与章节图片 AES 解密。 |
| `evidence/rankings_0104/` | 1.0.4 官方筛选与排行榜学习证据归档：官方 APK 逐题材排序探测脚本、输出文本，以及 16 个榜的接口解密返回快照（只用于对照结构及回归，不作为源运行时依赖）。 |
| `mynos_image_probe.mjs`、`mynos_windows_http_probe.dart`、`clash_node_image_probe.ps1`、`mynos_reader_vector_check.mjs` | Windows 章节图 403 诊断产物：正确签名头的 Node/Dart 取图探针、经 Clash API 临时切节点的取证脚本、用真实手机日志向量核验源签名与 JCT。学习结论与实装截图见 `evidence/rankings_0104/windows/` 和主笔记 12.9。 |

## 用法

```powershell
cd G:\code\venera\venera-configs

# 单个文件
node docs\learning\source_lint.mjs docs\learning\hello_source_skeleton.js

# 多个文件（PowerShell 下 *.js 会展开为路径）
node docs\learning\source_lint.mjs .\komiic.js .\picacomic.js .\vomicmh.js

# 扫全部根目录已发布源
node docs\learning\source_lint.mjs (Get-ChildItem . -Filter *.js | Where-Object Name -notmatch '^_' | ForEach-Object FullName)
```

输出规则：每个文件一段 `=== PASS/FAIL <文件名> ===`；`E` 为错误（退出码 1），`W` 为警告（引擎容忍或仓库规范提示）。

## 2026-12-25 实测

- 根目录 12 个已发布源（含 `mynos.js`）：全部 PASS，0 error。
- `venera_comic_source/` 是含 `mynos.js` 的完整镜像（共 65 个源；其余上游源仍保留原有警告，不因实战源加入而变化）。
- `hello_source_skeleton.js`：PASS（1 条 url 为空警告）。

## 实战自测（mynos.js）

```powershell
cd G:\code\venera\venera-configs
$env:NODE_USE_ENV_PROXY='1'   # 经桌面的正常代理环境；绕过代理直连 CDN 会 403
node docs\learning\mynos_selftest.mjs
```

当前 1.0.5 共 76 项断言（75 项通过，另 1 项是下列 Node 直连图片边界），运行记录见 `evidence/diagnostics_2125/selftest_filters_0105.log`。1.0.4 在代理与 CDN 路由同时可用时曾取得 **PASS 75 / FAIL 0**；该结果只代表当时那次运行，不代表当前上游状态。2026-12-25 21:59 左右复测时，同一代理出口的榜单接口仍能解密返回，但新章节接口/CDN 图片再次 403，开放网络下的官方 App 漫库也报“网络不太稳定”。详细边界见主笔记 12.11。覆盖范围：

- 离线：MD5、native 签名、JCT 往返、ArrayBuffer 严格桥接。
- 发现页：只有一个「推荐」explore，提供五组筛选：排序（`上线日期` 默认、`评分最高`；不接受官方 UI 没有的旧 `最近更新`）、分类（全部 + 19 题材）、地区、状态、标签（全部 + 44 标签）。位置传 `options`、按标签传 `filters[label]`、显示名、非法值均经过白名单归一化并走真实书库接口，断言实际路径及非空结果。
- 分类页：`category.title="喵诺斯漫画"`，`parts` 7 栏（书库分类、书库地区、连载状态、更新列表、综合排行榜、女生排行榜、男生排行榜）。书库筛选顺序是 **排序 → 分类 → 地区 → 状态 → 标签**；各组合只显示未由栏目固定的维度。可见组的顺序和有效 key 决定请求的排序/分类/地区/状态/标签；权威选项来自官方 APK 实点，不是按后台可能接受的参数推测。
- 排行榜：16 个榜全部真实请求；断言每榜返回顺序、`relationId` 映射、标题/封面/标签、`maxPage:1`、无可见书库筛选；每个榜第一位实时漫画的详情与章节请求非空。三组题头 5/5/6。
- 实时详情、章节列表、封面签名下载与解密、章节图下载与 AES 解密通过。章节图实际解出 JFIF/JPEG（下载 273328 → 解密 273326 字节，`ffd8…ffd9`），虽然 URL 扩展名是 `.webp`；自测已按真实文件魔数接受 JPEG/WEBP/PNG，并验证 JPEG SOI+EOI。

早期测得的 `HTTP 403 x-error-info=auth_remote`：Clash `rule` 模式当时把 CDN 国内解析导向 DIRECT；给 `iconfont.cdn.bcebos.com` 指定可用代理组后，Node/Dart 探针、自动自测与 Windows VeneraX 阅读器曾同时成功并缓存。完整历史证据链、探针假象、配置备份与临时日志恢复见主笔记 12.9 和 `evidence/rankings_0104/windows/`。这是历史实装验收，不能外推为长期可用；vivo 新机端上 UI 验收未进行，不能用旧 root 手机或桌面结果代替。

**网络边界（2026-12-25 多次对照实测）**：完全退出 Clash 后，桌面无代理直连 API 与图片均失败，不只是图片加载失败；开启 Clash 后一段时间内 API、图片与 VeneraX 阅读器恢复。它证明代理分流是一项必要条件，不证明代理可长期稳定。21:56 后手机与桌面确认连接同一个 `666_5G`/同一 BSSID，手机官方 App 的漫库也报“网络好像不太稳定”；21:59 左右 Clash 仍能拿到部分签名 API 响应，但新章节接口/CDN 再次 403。上游同时影响官方与自写源，当前不存在已验收的“只需常开 Clash 就稳定”的保证；能否关 Clash 待官方在同一网络恢复后重新直连验证 API 与图片。详见主笔记 12.10、12.11。

## 注意

- 本工具只是静态结构校验；筛选参数、分页 `maxPage`、图片可下载性仍需真接口探针验证。
- 修改本目录文件不会影响应用加载的源；发布新源仍按主笔记第 8、10 节执行。
- 真接口自测会产生实时 HTTP 请求；`mynos_selftest.mjs` 里的 Node 垫片只用于自动验证，App 内运行走 `_venera_.js` 自己的 `Network`/`Convert`。桌面运行自测须保留正常代理环境；绕过代理直连 CDN 可能再次得到 403，那是桌面分流边界，不代表源算法失败。
- 如果你自己改 `mynos.js` 或别的源：传给 `Convert.*` 的字节必须是 `ArrayBuffer`，`onResponse` 也必须返回 `ArrayBuffer`；传/返回 `Uint8Array` 在 Node 下能过，在真实 VeneraX 里会变成普通对象（详见主笔记 12.4）。
- 端上提醒：1.0.2/1.0.3 阶段旧 root 手机确已通过 `dart:io` 图片分支读到解密漫画页，历史证据保留在主笔记 12.6、12.7。当前新机是未 root 的 vivo，安装/运行的是官方 APK；不要把旧 Redmi 的部署路径、版本或成功截图套到新机，也不要认为桌面 Node 垫片的全部测试结果等于端上已验收。

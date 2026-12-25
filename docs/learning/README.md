# docs/learning — Venera 漫画源学习产物

本目录是 2026-12-25 学习 Venera 漫画源开发时产生的全部文件，主笔记在上一级：[`../Venera漫画源开发学习笔记.md`](../Venera漫画源开发学习笔记.md)。

| 文件 | 说明 |
|---|---|
| `hello_source_skeleton.js` | 按 `_template_.js` 与 VeneraX 解析器整理的最小源骨架（类名 `HelloSource`，key `hello_example`）。以 `_` 开头以外的文件名不会被 CI 当成待发布源，但它在 `docs/` 下、不在 `index.json` 中，不会被应用加载。 |
| `source_lint.mjs` | Node 结构自检器：在 `vm` 沙箱里加载仓库根的 `_venera_.js`，实例化源并检查元数据、explore/category/categoryComics/search/favorites/comic/settings/translation 的结构。不访问网络。 |
| `mynos_selftest.mjs` | 实战源的离线向量 + 真接口自测：用 Node 的 `https`/`zlib`/`node:crypto` 复刻 `_venera_.js` 的 `Network`/`Convert` 垫片（**严格桥接**：`Convert` 字节入参只接受 `ArrayBuffer`，字节返回值也是 `ArrayBuffer`，与真实 flutter_qjs 一致），加载根目录 `mynos.js`，先验证 native 样本向量（sign1/sign2/nativeGetSign/JCT），再走真接口测搜索、三页发现筛选、详情、章节列表、封面和章节图片 AES 解密。 |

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

- 根目录 11 个已发布源：全部 PASS，0 error。
- `venera_comic_source/` 64 个上游源：全部 PASS，0 error（警告：35 条缺 label、13 条 url 为空、1 条没有 categoryComics）。
- `hello_source_skeleton.js`：PASS（1 条 url 为空警告）。

## 实战自测（mynos.js）

```powershell
cd G:\code\venera\venera-configs
$env:NODE_USE_ENV_PROXY='0'   # 直连被测接口
node docs\learning\mynos_selftest.mjs
```

输出共 25 项断言（离线 9 项 + 真接口 16 项），全部 PASS；覆盖：

- 离线：`md5('abc')`；`sign1`/`sign2` 与独立实现 `G:\code\cola\rea-work\mynos_crypto.mjs` 一致；`nativeGetSign` 4 组 native 运行样本；`encryptJct → decryptJct` 往返。
- 真接口：搜索「一人之下」(2 条)；推荐 3 个频道；书库默认/分类/标签/地区+状态组合/第 2 页；更新两页；详情 `fcd4…`（章节分组、推荐、标签）；`loadEp` 194 张图；章节图 `onImageLoad → 下载 → AES 解密 → RIFF/WEBP`（`onResponse` 返回 `ArrayBuffer`）；封面 JPEG；封面 URL 走 `onImageLoad` 也带签名头。

## 注意

- 本工具只是静态结构校验；筛选参数、分页 `maxPage`、图片可下载性仍需真接口探针验证。
- 修改本目录文件不会影响应用加载的源；发布新源仍按主笔记第 8、10 节执行。
- 真接口自测会产生实时 HTTP 请求；`mynos_selftest.mjs` 里的 Node 垫片只用于离线验证，App 内运行走 `_venera_.js` 自己的 `Network`/`Convert`。
- 如果你自己改 `mynos.js` 或别的源：传给 `Convert.*` 的字节必须是 `ArrayBuffer`，`onResponse` 也必须返回 `ArrayBuffer`；传/返回 `Uint8Array` 在 Node 下能过，在真实 VeneraX 里会变成普通对象（详见主笔记 12.4）。

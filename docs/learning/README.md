# docs/learning — Venera 漫画源学习产物

本目录是 2026-12-25 学习 Venera 漫画源开发时产生的全部文件，主笔记在上一级：[`../Venera漫画源开发学习笔记.md`](../Venera漫画源开发学习笔记.md)。

| 文件 | 说明 |
|---|---|
| `hello_source_skeleton.js` | 按 `_template_.js` 与 VeneraX 解析器整理的最小源骨架（类名 `HelloSource`，key `hello_example`）。以 `_` 开头以外的文件名不会被 CI 当成待发布源，但它在 `docs/` 下、不在 `index.json` 中，不会被应用加载。 |
| `source_lint.mjs` | Node 结构自检器：在 `vm` 沙箱里加载仓库根的 `_venera_.js`，实例化源并检查元数据、explore/category/categoryComics/search/favorites/comic/settings/translation 的结构。不访问网络。 |
| `mynos_selftest.mjs` | 实战源的离线向量 + 真接口自测：用 Node 的 `https`/`zlib`/`node:crypto` 复刻 `_venera_.js` 的 `Network`/`Convert` 垫片（**严格桥接**：`Convert` 字节入参只接受 `ArrayBuffer`，字节返回值也是 `ArrayBuffer`，与真实 flutter_qjs 一致），加载根目录 `mynos.js`，先验证 native 样本向量（sign1/sign2/nativeGetSign/JCT），再走真接口测搜索、单一发现页（「推荐」页内频道筛选：`filters` / `options` / 显示名兜底三条取值路径）、分类页「喵诺斯漫画」全部栏目与 `categoryComics` 筛选（`optionList` 结构、`showWhen` 可见性矩阵、每类预设/叠加筛选的真实请求路径与分页、结果非空）、详情、章节列表、封面和章节图片 AES 解密。 |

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
- `venera_comic_source/` 64 个上游源：全部 PASS，0 error（警告：35 条缺 label、13 条 url 为空、1 条没有 categoryComics）。
- `hello_source_skeleton.js`：PASS（1 条 url 为空警告）。

## 实战自测（mynos.js）

```powershell
cd G:\code\venera\venera-configs
$env:NODE_USE_ENV_PROXY='0'   # 直连被测接口
node docs\learning\mynos_selftest.mjs
```

输出共 64 项断言（离线向量 + 真接口），全部 PASS（2026-12-25 手机实测后按 1.0.1 架构重跑：`PASS=64 FAIL=0`）；覆盖：

- 离线：`md5('abc')`；`sign1`/`sign2` 与独立实现 `G:\code\cola\rea-work\mynos_crypto.mjs` 一致；`nativeGetSign` 4 组 native 运行样本；`encryptJct → decryptJct` 往返。
- 真接口（共 56 个网络用例，全部走真实 `inst.explore[0].load` / `inst.categoryComics.load` / `inst.search.load` / 漫画 `loadInfo/loadEp/onImageLoad`）：
  - 搜索「一人之下」(2 条)；
  - 发现页只有 1 个 `explore`，标题沿用「推荐」；`filters["频道"]`、位置 `options[0]`、显示名「韩漫」兜底三条取值路径各测一个频道，均返回 9~15 条且 `maxPage` 正确；
  - 分类页 `category.title="喵诺斯漫画"`、5 个 `parts`（推荐频道 6 / 书库分类 20 / 书库地区 4 / 连载状态 3 / 更新列表 2），`categories` 与 `categoryParams` 等长、label 全局唯一；
  - `categoryComics.optionList` 5 组、选项数 20/45/4/3/3、key 均为接口参数格式且唯一、显示值不含 `-`、`showWhen` 引用的 label 全部存在；地区/状态/排序选项串逐字断言；排序组首项是 `update-最近更新`（不是 `all-`）；
  - `showWhen` 可见性矩阵：18 个代表标签（6 频道 + 全部漫画 + 恋爱/科幻两个题材示例 + 4 地区 + 3 状态 + 2 更新列表）逐项断言应显示的选项组；默认选中 key = `all,all,all,all,update`；
  - 分类页真实调用：6 个推荐频道预设、19 个题材预设（`lib:{code}`）、国漫/日漫/韩漫（`region:cn|jp|kr`）、全部地区、连载中/已完结（`state:serialize|finished`）、全部状态、最近更新（`feed:update`）、最新上架（`feed:new`）、全部漫画（`lib:all`），逐个断言请求路径、返回非空、条数与 `maxPage`；用代理捕获 `inst.apiGet(path)` 校验实际请求 URL 的 5 个参数段与预设一致；预设对应下拉（分类/地区/状态）确实被 hide；
  - 叠加筛选：全部漫画默认路径 + 第 2 页与第 1 页首条不同；全部漫画 `分类=热血(33137433)/标签=奇幻(9edeacbe)/地区=jp/状态=serialize/排序=score`；`标签=恋爱(e0b74897)/地区=cn/状态=finished/排序=score`；热血预设 + 标签all/地区jp/状态serialize/排序score；恋爱预设 + 标签奇幻/排序debut；国漫预设 + 分类都市(2e80c8b3)/状态连载中/排序debut；已完结预设 + 地区jp/标签恋爱/排序score；每项都断言实际请求路径与结果非空；
  - 更新列表：最近更新 p1/p2、最新上架 p1，条数 15、p2 首条与 p1 不同；
  - 详情 `fcd4…`（章节 2 卷、评分 3.6、推荐 10、标签/分类/地区/状态/作者）；`loadEp` 194 张图；章节图 `onImageLoad → 下载 → AES 解密 → RIFF/WEBP`（`onResponse` 返回 `ArrayBuffer`，整轮 Convert 167 次均 ArrayBuffer）；封面 JPEG；封面 URL 走 `onImageLoad` 也带签名头。

## 注意

- 本工具只是静态结构校验；筛选参数、分页 `maxPage`、图片可下载性仍需真接口探针验证。
- 修改本目录文件不会影响应用加载的源；发布新源仍按主笔记第 8、10 节执行。
- 真接口自测会产生实时 HTTP 请求；`mynos_selftest.mjs` 里的 Node 垫片只用于离线验证，App 内运行走 `_venera_.js` 自己的 `Network`/`Convert`。
- 如果你自己改 `mynos.js` 或别的源：传给 `Convert.*` 的字节必须是 `ArrayBuffer`，`onResponse` 也必须返回 `ArrayBuffer`；传/返回 `Uint8Array` 在 Node 下能过，在真实 VeneraX 里会变成普通对象（详见主笔记 12.4）。
- 真机限制提醒：VeneraX 4.40.38 的页面图片固定走 `rhttp`，`iconfont.cdn.bcebos.com` 对它的 TLS 传输回 403 `X-Error-Info: auth_remote`；同一请求改走 `Network.fetchBytes` + `http_client: "dart:io"` 在手机上实测 200。上面的 64 项全 PASS 证明源码/签名/解密/真接口逻辑成立，但阅读器能否出图还取决于 VeneraX 图片加载路径是否接上 `dart:io`（详见主笔记 12.6）。

# Venera 漫画源开发学习笔记

> 学习日期：2026-12-25
> 学习产物全部放在 `G:\code\venera\venera-configs\docs\` 下：本笔记、`learning/hello_source_skeleton.js`（最小骨架）、`learning/source_lint.mjs`（结构自检器）。
> 依据：**VeneraX 引擎源码**（`G:\code\venera\VeneraX\lib\foundation\comic_source\parser.dart`、`comic_source.dart`、`models.dart`、`types.dart`、`lib\pages\search_page.dart`、`lib\pages\explore_page.dart`）、`_venera_.js` 运行时、`_template_.js`、仓库 `scripts/validate-pr-versions.js` 与 `.github/workflows`、真实源 `komiic.js` 等，以及嵌套仓库 `venera_comic_source` 的 `README.md` 与开发日志目录。凡是标注「实测」的结论都来自本次用 Node 跑 `source_lint.mjs` 的结果。

---

## 0. 一页速览

- **一个源 = 一个 JS 文件**，在 QuickJS 引擎里执行；没有 `import`/`require`/npm，运行时能力全部由 `_venera_.js` 注入的全局对象提供（`Network`、`Convert`、`HtmlDocument`、`Comic`、`ComicDetails`、`Image`、`UI`、`APP`、`Cookie` 等）。
- **入口**：`class Xxx extends ComicSource { ... }`，元数据字段 `name`、`key`、`version`、`minAppVersion`、`url`。
- **核心必需**：`comic.loadInfo(id)` 返回 `ComicDetails`；`comic.loadEp(comicId, epId)` 返回 `{images: string[]}`。其余（explore、category、categoryComics、search、favorites、account、settings、translation、comments…）都是可选块。
- **筛选**：发现页用 `explore[i].optionList` + `multiPageComicList`，`load(page, options, filters)`；分类页用 `categoryComics.optionList`，`load(category, param, options, page)`。详见第 6 节。
- **版本**：`version = "x.y.z"` 必须与 `index.json` 一致且高于上一版；`minAppVersion` 目前通用 `"1.6.0"`。
- **发布**：源文件放仓库根（或 `venera_comic_source/`），同步 `index.json`；CI 用 `venera_cli source validate` 校验。**不主动 commit/push**。
- **动手前**：先读 `G:\code\BUILD_DEPENDENCIES.md`；先搜 GitHub 有没有现成实现；对目标站先取证（真请求 + 页面证据），再写解析。

---

## 1. 仓库地图

| 路径 | 作用 |
|---|---|
| 根目录 `*.js`（非 `_` 开头） | 已发布的源：`komiic.js`、`picacomic.js`、`copy_manga.js`、`jm.js`、`manga_dex.js`、`zaimanhua.js`、`wnacg.js`、`vomicmh.js`、`lizimh.js`、`zerobyw33.js`、`copy_manga_hot.js` 等 |
| `_template_.js`（823 行） | 官方模板：所有可选块的字段、注释与示例都在里面 |
| `_venera_.js`（1441 行） | 运行时垫片 + IDE 补全用的 JSDoc 类型；源文件第一行写 `/** @type {import('./_venera_.js')} */` |
| `index.json` | 根仓库的源索引（应用据此拉取/更新源） |
| `verified/` + `verified/index.json` | 「无代理直连实测可用」的已验证源副本 |
| `venera_comic_source/` | 嵌套的独立 git 仓库（64 个源 + 自己的 `index.json`、`README.md`、开发日志、`test/handahao/` 探针），版本体系与根仓库独立 |
| `scripts/validate-pr-versions.js` | PR 版本校验 |
| `.github/workflows/` | `pr-source-validate.yml`、`pr-version-check.yml`、`pr-enable-auto-merge.yml`、`purge_cdn.yml` |
| `docs/learning/` | 本次学习产物 |

**索引条目字段**（根 `index.json`）：`name`、`fileName`、`url`（经 `gh-proxy` 包装的 `raw.githubusercontent.com/saber1008611/venera-configs/main/<file>`）、`key`、`version`、`description`。`venera_comic_source/index.json` 只有 `name`、`fileName`、`key`、`version`（且它的 komiic 条目 `fileName:"komiic_dual.js"`、`key:"Komiic"`，与根目录 `komiic.js` 不同）。

**CI 规则**（`scripts/validate-pr-versions.js`）：
1. 改动或索引新增的 `.js`（basename 不以 `_` 开头）必须在 `index.json` 有条目、文件存在；
2. 源码顶层 `version = "..."` 必须等于 `index.json` 的 `version`，否则报 `version mismatch, file has X but index.json has Y`；
3. 必须严格大于 base 版本（`parseVersion` 要求 `^\d+(\.\d+)*$`），否则 `version must be increased in PR`；
4. `pr-source-validate.yml`：Node 20 + Dart SDK，clone 并构建 `venera_cli`，对改动的 `.js` 跑 `venera source validate "$file"`。

> 所以：**新增/修改源 = 改源文件 + 提升 `version` + 同步 `index.json`**。`_` 开头的文件（模板、垫片、学习骨架）被忽略。

---

## 2. 源文件基本结构

```js
/** @type {import('./_venera_.js')} */
class MySource extends ComicSource {
    name = "我的源"
    key = "my_source"          // 全局唯一 id
    version = "1.0.0"          // 与 index.json 同步，PR 必须递增
    minAppVersion = "1.6.0"
    url = "https://.../my_source.js"   // 更新地址

    init() {}                  // 可选：类实例化后调用
    // 可选块：account / explore / category / categoryComics / search / favorites / comic / settings / translation
}
```

完整骨架见 [`learning/hello_source_skeleton.js`](learning/hello_source_skeleton.js)（本次新写，可被自检器识别为 `HelloSource`）。字段语义以 `_template_.js` 的注释为准。

**最容易忽略的点**：类字段初始化阶段不要访问运行时（网络、`sendMessage` 等）；需要请求的东西放 `init()` 或各 `load` 回调里。上游 `cxc.js` 在类字段里调用 `randomInt()`，自检器为此给 `sendMessage` 桩补了 `random/uuid/getLocale/getPlatform/delay` 的良性返回值。

---

## 3. 数据模型（来自 `_venera_.js`）

### `new Comic({...})`
`id, title, subtitle, subTitle, cover, tags(string[]), description, maxPage?, language?, favoriteId?(仅收藏页), stars?(0-5 double)`

### `new ComicDetails({...})`
`title, subtitle/subTitle, cover, description?, tags(Map<string,string[]>|{}|null), chapters, isFavorite?, subId?, thumbnails?(string[]?；多页缩略图时置 null 并用 comic.loadThumbnails), recommend?(Comic[]), commentCount?, likesCount?, isLiked?, uploader?, updateTime?, uploadTime?, url?, stars?, maxPage?, comments?(Comment[])`

**`chapters`** 的真实写法（见 `komiic.js`）：`{ 分组名: new Map([[章节id, 章节名], ...]), ... }`——即「分组名 → (id → 标题)」的映射。

### `new Comment({...})`
`userName, avatar?, content, time?, replyCount?, id?, isLiked?, score?, voteStatus?(1 赞 / -1 踩 / 0 无)`
评论支持富文本（app 1.0.6+）：`a b i u s br span img`；`span` 仅支持 `font-weight/font-style/text-decoration` 的 style；图片统一放末尾；自动识别 http/https 链接。

### `new ImageLoadingConfig({...})`
`url?, method?(大写), data?, headers?, onResponse?((ArrayBuffer)=>ArrayBuffer), modifyImage?(字符串脚本，在独立 Isolate 执行，需定义 `function modifyImage(image)` 返回 `Image`), onLoadFailed?(() => ImageLoadingConfig)`
> 为兼容旧版，建议直接返回字面量对象而不是 `new ImageLoadingConfig(...)`。`modifyImage` 与 `onLoadFailed` 对缩略图无效。

### `class Image`
`copyRange, copyAndRotate90, fillImageAt, fillImageRangeAt, width, height, Image.empty(w,h)`

### `class Cookie`
`new Cookie({name, value, domain})`（`Network.setCookies` 的参数）

---

## 4. 运行时 API 速查（`_venera_.js` 全局）

| 类别 | API |
|---|---|
| 网络 | `Network.get/post/put/patch/delete(url, headers?, data?)` → `{status, headers, body(string)}`；`Network.sendRequest(method,url,headers,data)`；`Network.fetchBytes(...)` → `{status, headers, body:ArrayBuffer}`；`Network.setCookies(url, cookies)`、`getCookies(url)`、`deleteCookies(url)`；全局 `fetch(url,{method,headers,body})` → `{ok,status,statusText,headers,arrayBuffer(),text(),json()}` |
| 编解码/加密 | `Convert.encodeUtf8/decodeUtf8/encodeGbk/decodeGbk/encodeBase64/decodeBase64/md5/sha1/sha256/sha512`（ArrayBuffer 入出）、`hmac(key,value,hash)`→ArrayBuffer、`hmacString(...)`→hex、`decryptAesEcb(value,key)`、`decryptAesCbc(value,key,iv)`、`decryptAesCfb(value,key,blockSize)`、`decryptAesOfb(value,key,blockSize)`、`decryptRsa(value,key)`、`hexEncode(bytes)` |
| HTML | `new HtmlDocument(html)`：`querySelector/querySelectorAll/getElementById/dispose`（**用完必须 `dispose()`**）；`HtmlElement`：`text, attributes, innerHTML, children, nodes, parent, classNames, id, localName, previousElementSibling, nextElementSibling, querySelector(All)`；`HtmlNode`：`text, type, toElement()` |
| 异步/随机 | `setTimeout(cb, delay)`、`setInterval`、`randomInt(min,max)`、`randomDouble(min,max)`、`createUuid()` |
| 日志 | `log(level, title, content)`、`console.log/warn/error` |
| 界面 | `UI.showMessage`、`UI.showDialog(title, content, actions)`、`UI.showInputDialog(title, validator, image)`、`UI.showSelectDialog(title, options, initialIndex)`、`UI.launchUrl`、`UI.showLoading(onCancel)`、`UI.cancelLoading(id)` |
| 应用/杂项 | `APP.version/locale/platform`、`setClipboard/getClipboard`、`compute(funcString, ...args)` |

**源实例方法**：`this.loadData(key)`、`this.saveData(key, value)`、`this.deleteData(key)`、`this.loadSetting(key)`、`this.isLogged`（getter）、`this.translate(key)`。

---

## 5. 各功能块契约（`_template_.js`）

### 5.1 `account`
- `login(account, pwd)`：返回任意值表示成功；账号密码登录成功后由应用保存；失败 `throw`。
- `loginWithWebview = { url, checkStatus(url, title) => boolean, onLoginSuccess() }`：WebView 登录，成功后 cookie 自动保存，localStorage 用 `this.loadData("_localStorage")` 取。
- `loginWithCookies = { fields: string[], validate(values) => Promise<boolean> }`（若实现了 `login` 则被忽略）。
- `logout()`：清账号数据，如 `this.deleteData('token'); Network.deleteCookies('https://example.com')`。
- `registerWebsite: string | null`。

### 5.2 `explore`（发现页）
数组，每项 `{ title, type, load, loadNext?, optionList? }`：

| type | `load` 入参 | 返回 |
|---|---|---|
| `multiPartPage` / `singlePageWithMultiPart` | `load()` 无参 | `{ 分组标题: Comic[] }`（对象） |
| `multiPageComicList` | `load(page)` 或 `loadNext(next)` | `{comics: Comic[], maxPage: number}` / `{comics, next}` |
| `mixed` | `load(index)`（0-based） | `{data: (Comic[] \| {title, comics, viewMore})[], maxPage?}` |
| 未知 type | — | 解析抛 `Unknown explore page type ...` |

> `multiPageComicList` 若同时写了 `load` 与 `loadNext`，只认 `load`。声明了 `optionList` 后，`load` 变为 `load(page, options, filters)`，`loadNext` 变为 `loadNext(next, options, filters)`（见 6.1）。`singlePageWithMultiPart` 与 `mixed` 不接筛选。

### 5.3 `category`（分类导航页）
```js
category = {
  title: "",
  parts: [
    { name: "题材", type: "fixed", categories: [{ label: "热血", target: { page: "category", attributes: { category: "catKey", param: null } } }] },
    // type: "random" 需 randomNumber；type: "dynamic" 需 loader: async () => [...]
  ],
  enableRankingPage: false,
}
```
旧式写法（`komiic.js`）：`parts: [{ name, type:"fixed", itemType:"category", categories:[label...], categoryParams:[...] }]`。

### 5.4 `categoryComics`（分类漫画列表）
- `load(category, param, options, page)` → `{comics, maxPage}`。
- `optionList`：**VeneraX 解析器按旧式格式读取**（`parser.dart` `_loadCategoryComicsData`）：
  ```js
  optionList: [
    { label: "排序", options: ["hot-最热", "new-最新"], showWhen: null, notShowWhen: null },
  ]
  ```
  每项 `options` 是 `"key-显示文本"` 字符串；`key` 会按顺序进入 `load` 的 `options` 数组（字符串数组）。`showWhen: string[]` 只在当前 `category` 命中列表时显示，`notShowWhen` 反之；默认值取该组第一个 key。**每个分组必须有明确 `label`**（仓库规范，见 AGENTS.md）。
- `optionLoader(category, param)` → `Promise<{options: string[], label?}[]>`：动态选项，存在 `optionList` 时被忽略。
- `ranking = { options: ["day-日榜", ...], load(option, page) }` 或 `loadWithNext(option, next)`。

> ⚠️ 解析器里 `_parseOptionList`（支持 `type/default/checkbox/tristate/sort` 等富格式）用于 `explore.optionList` 与 `search.optionList`；`categoryComics.optionList` 走的是上面这套旧格式，**两套不要混写**。

### 5.5 `search`
- `load(keyword, options, page, filters?)` → `{comics, maxPage}`；或 `loadNext(keyword, options, next, filters?)`（写了 `load` 就忽略 `loadNext`）。
- `optionList`：富格式，见 6.1。
- `enableTagsSuggestions: false`。

### 5.6 `favorites`
- `multiFolder: bool`；`addOrDelFavorite(comicId, folderId, isAdding, favoriteId)`；`loadFolders(comicId?)` → `{folders: {id: name}, favorited: string[]}`；`addFolder(name)`；`deleteFolder(folderId)`；`loadComics(page, folder)` → `{comics, maxPage}` 或 `loadNext(next, folder)`；`singleFolderForSingleComic: bool`。
- 登录过期统一 `throw "Login expired"`，应用会自动重登并重试。

### 5.7 `comic`
- `loadInfo(id)` → `ComicDetails`；`loadEp(comicId, epId)` → `{images: string[]}`（无图时直接 `throw`）。
- `loadThumbnails(id, next)` → `{thumbnails: string[], next}`；缩略图裁切写法 `${url}@x=${start}-${end}&y=${start}-${end}`。
- `onImageLoad(url, comicId, epId)` → `ImageLoadingConfig`（可 async）；`onThumbnailLoad(url)` → 同前（`modifyImage/onLoadFailed` 被忽略）。常见用法是补 `headers: { referer, ... }`。
- `starRating(id, rating)`（0-10，应用 5 星，1 分 = 半星）；`likeComic(id, isLike)`。
- `loadComments(comicId, subId, page, replyTo)` → `{comments: Comment[], maxPage?}`；`sendComment(comicId, subId, content, replyTo)`；`likeComment(comicId, subId, commentId, isLike)`；`voteComment(id, subId, commentId, isUp, isCancel)` → 新分数。
- `idMatch: string | null`（正则，从用户输入识别漫画 id）；`link = { domains: string[], linkToId(url) => id|null }`；`onClickTag(namespace, tag)` → `PageJumpTarget`（如 `{action:"search", keyword: tag}` 或 `{page:"search", attributes:{keyword}}`）；`enableTagsTranslate: bool`。

### 5.8 `settings`
```js
settings = {
  base_url: { title: "API 地址", type: "input", validator: "^https?://.+$", default: "https://..." },
  quality:  { title: "画质", type: "select", options: [{ value: "hq", text: "高清" }], default: "hq" },
  proxy:    { title: "代理", type: "switch", default: false },
  checkin:  { title: "签到", type: "callback", buttonText: "立即签到", callback: async () => { /* ... */ } },
}
```
`type`: `input`（`validator` 正则或 null）、`select`（`options:[{value,text}]`）、`switch`（bool）、`callback`（`buttonText`、`callback()`，返回 Promise 时按钮显示 loading）。读取用 `this.loadSetting("base_url")`（可带默认值参数，见 `komiic.js`）。

### 5.9 `translation`
```js
translation = { 'zh_CN': { 'Setting1': '设置1' }, 'zh_TW': {}, 'en': {} }
```
用于翻译设置项标题等字符串；`this.translate(key)` 取 `translation[APP.locale]?.[key] ?? key`。

---

## 6. 筛选 / 选项系统（重点，仓库硬性要求）

> AGENTS.md：「以后所有新加进去的漫画源都要做好筛选」；交付前用真接口或 Node 探针验证筛选参数和返回列表，再同步 `verified/` 与 `venera_comic_source/` 的源文件和 `index.json` 版本。

### 6.1 富格式 `optionList`（`explore`、`search`）
每项是一个对象：

| 字段 | 说明 |
|---|---|
| `type` | 缺省 `select`；可用 `select`、`dropdown`、`multi-select`、`checkbox`、`tristate`、`text`、`sort`、`header`、`separator`、`group` |
| `label` | 分组标题（也是 `filters` 对象的 key）；`header/separator` 仅作展示、不产生值 |
| `options` | 字符串数组 `"value-显示文本"`（第一个 `-` 前是 value，可含 `-`；空 value 如 `"-全部"` 合法，表示默认「全部」）；或对象数组 `{value/key, label/text}`；`sort` 的字符串是纯显示名，value 是声明序号 `"0","1",...`；`group` 用 `children`（或 `options`）嵌套子项，子项被拍平 |
| `default` | 见下表；`null`/缺省等价于用默认值 |
| `defaultAsc` | 仅 `sort`：默认升序 true |

**引擎编码后的值（JS 侧收到的字符串）**：

| type | 值形态 | 缺省 |
|---|---|---|
| `select` / `dropdown` | 选中的 value 字符串 | 第一个选项的 key |
| `multi-select` | JSON 数组字符串，如 `'["a","b"]'`（用 `JSON.parse` 取） | 空（`null`，`load` 里按 `"[]"` 处理） |
| `checkbox` | `'true'` / `'false'` | `'false'` |
| `tristate` | `'1'` 包含 / `'0'` 忽略 / `'-1'` 排除 | `'0'` |
| `text` | 原始字符串 | `''` |
| `sort` | `'<序号>:asc'` 或 `'<序号>:desc'` | `'0:asc'` |
| `header` / `separator` | 无值，不进入 `filters`，也不占 `options` 下标 | — |

**回调签名与双份参数**（`parser.dart` `_filterArguments`）：
```js
explore: [{ title, type: "multiPageComicList", optionList: [...],
  load: async (page, options, filters) => {
    // options: string[]  —— 按 optionList 声明顺序（跳过 header/separator）的选中值，位置式
    // filters: { [label]: string } —— 同名映射，新源建议用这个，避免数下标
    return { comics, maxPage };
  } }]
search: { load: async (keyword, options, page, filters) => {...}, optionList: [...] }
```
`filters["排序"]` 的值就是上表编码后的字符串（不额外 JSON 包裹，multi-select 除外）。`komiic.js` 的 `readFilters(filters, options)` 同时兼容 `filters[label]` 与 `options` 下标，可作参考。

**`maxPage` 必须按接口实际 `limit` 计算**：`Math.ceil(total / limit)`，至少 1；没有总数时用 `list.length >= limit ? page + 1 : page` 这类保守写法。不要写死大数。

### 6.2 旧格式 `optionList`（`categoryComics`）
见 5.4。要点：每个分组有明确 `label`；`options` 的 key 必须就是接口实际参数值（如排序 `hot/new`、状态 `ongoing/completed`）；按分类用 `showWhen`/`notShowWhen` 精确控制显示；默认取首项，所以把最常用的放第一位。

### 6.3 发现页带筛选的写法模板
```js
explore = [{
  title: "最新",
  type: "multiPageComicList",
  optionList: [
    { type: "header", label: "排序" },
    { type: "sort", label: "排序", options: ["最新", "最热", "评分"], default: 0, defaultAsc: false },
    { type: "select", label: "状态", options: ["-全部", "ongoing-连载中", "completed-已完结"], default: "" },
    { type: "multi-select", label: "题材", options: ["action-动作", "romance-恋爱"], default: [] },
  ],
  load: async (page, options, filters) => {
    const sort = filters["排序"].split(":");        // ["0","desc"]
    const status = filters["状态"];                 // "" | "ongoing" | "completed"
    const tags = JSON.parse(filters["题材"] ?? "[]");
    const res = await Network.get(`https://api.example.com/list?page=${page}&sort=${sort[0]}&order=${sort[1]}&status=${status}&tags=${tags.join(",")}`);
    const data = JSON.parse(res.body);
    return { comics: data.items.map(toComic), maxPage: Math.max(1, Math.ceil(data.total / data.limit)) };
  },
}];
```

### 6.4 验证筛选
- 写 Node 探针直接请求真实接口，打印每组分页参数与返回条数/总数，确认 `maxPage` 与 key 映射正确（开发日志附录 D 的 G1-G8 阶段闸门、C1-C14 编译后检验、回归矩阵可作清单）。
- `source_lint.mjs` 只能做静态结构校验（选项类型、default 合法性、`maxPage` 返回值形状等），**不代替真接口验证**。

---

## 7. 图片加载与加密（经验摘要）

- `onImageLoad(url, comicId, epId)` 返回 `{headers: {referer, ...}, ...}` 是最常见的需求（防盗链 Referer / 自定义 UA / Cookie）。
- 开发日志的跨案例规则：**签名 URL ≠ 加密**；判定加密要凑齐四类证据；注意站点对 `Referer`、`Accept-Encoding` 的校验；空结果先排除 IP/地区限制；必要时用无头浏览器复核；部分站点是双层 AES-CBC + Base64 外层密钥（MOJOIN 案例），可用 `Convert.decryptAesCbc` 等实现；`onResponse` 可对响应字节做后处理，`modifyImage` 在独立 Isolate 里用 `Image` 做裁切/旋转/拼接。
- 缩略图加载走 `onThumbnailLoad(url)`，只支持 `url/method/data/headers/onResponse`。

---

## 8. 版本、发布与协作规则（本机 AGENTS.md 摘要）

1. **版本只增不减**：`version = "x.y.z"` 每次改动递增，并同步 `index.json`；新源 `minAppVersion` 用 `"1.6.0"`。
2. **不主动 commit / push**，等用户明确要求。
3. **新增源要同步** `verified/` 与 `venera_comic_source/` 的源文件和 `index.json` 版本（交付要求）。
4. 构建/下载依赖前先读 `G:\code\BUILD_DEPENDENCIES.md`；依赖实体不落 C 盘；临时目录避开 C 盘。
5. 动手前先搜 GitHub 有无现成/近似实现；读真正的源码而不是只看 README。
6. 收尾检查 `Get-PSDrive C`，可用空间低于 30 GB 要报告。

---

## 9. 本地自检工具：`learning/source_lint.mjs`

本次新写的 Node 结构自检器（无第三方依赖）：

```powershell
cd G:\code\venera\venera-configs
node docs\learning\source_lint.mjs docs\learning\hello_source_skeleton.js
node docs\learning\source_lint.mjs .\komiic.js .\picacomic.js
node docs\learning\source_lint.mjs (Get-ChildItem . -Filter *.js | Where-Object Name -notmatch '^_' | ForEach-Object FullName)
```

**检查项**：类声明 `class X extends ComicSource`（行首匹配，避免 JSDoc 示例误命中）→ 在 Node `vm` 沙箱中加载 `_venera_.js` 垫片（`sendMessage` 为轻量桩，不发网络）→ 实例化源 → 校验元数据字段、`explore` 各页 type 与 optionList（类型、default、sort 序号、multi-select 默认数组、label 提示）、`categoryComics.optionList`（label、`key-text` 格式）、`search.optionList`、`settings` 各类型（input/select/switch/callback 的必填项与 default 是否在 options 中）、`translation` 结构、`comic.loadInfo/loadEp` 是否为函数等。输出 `PASS/FAIL` 与 `E`（错误）/`W`（警告），有错误时退出码 1。

**本次实测结果**：
- 仓库根 11 个已发布源：全部 PASS；
- `venera_comic_source/` 64 个上游源：全部 PASS（另有 35 条「缺 label」、13 条「url 为空」、1 条「没有 categoryComics」警告，均为旧式写法/引擎容忍项）；
- `hello_source_skeleton.js`：PASS（1 条「url 为空」警告，本地学习文件无更新地址）。

**调试中修掉的误判（也是引擎真实行为）**：
1. 不能用正则粗暴剥离 `/* ... */` 块注释——请求头字符串里的 `*/*` 会被当成注释开头，导致 `noymanga.js`、`webtoons_zh_hant.js` 的类声明被吞掉；改为只匹配行首类声明。
2. `categoryComics.optionList` 里 `"-全部"`（空 value）合法，`komiic.js` 就靠它表示默认「全部」。
3. `default: null` 与缺省等价（parser 回退首个选项/默认值），不是错误。
4. `dropdown` 是 `search_page.dart` 里真实渲染的下拉单选类型，应列入合法 type。
5. 缺 `label` 引擎容忍（默认空串不显示标题），但仓库规范要求新源补齐——所以只报 warning。
6. 类字段初始化调用 `randomInt()` 是合法的（`cxc.js`），桩要返回良性值而不是抛错。

**局限**：不访问网络、不验证真实接口字段与筛选参数、不执行图片解密；只保证「结构上能被 VeneraX 解析器读懂」。真正的可用性仍需真接口探针与在应用里加载验证。

---

## 10. 从零写一个源的推荐流程

1. **取证**：用浏览器/HTTP 客户端抓目标站的列表、搜索、筛选、详情、章节、图片请求；记录 URL、参数、分页字段（`total/limit`）、必需请求头、图片 Referer/加密情况。
2. **定数据模型**：决定 `id` 用什么（slug/数字 id）、分类 `category`/`param` 映射、章节分组结构。
3. **起骨架**：复制 `_template_.js` 或 `docs/learning/hello_source_skeleton.js`，填 `name/key/version/minAppVersion/url`。
4. **实现 `comic.loadInfo` + `comic.loadEp`**（先跑通读漫画这条主链路），再补 `explore`、`search`、`categoryComics`（带筛选）、`onImageLoad`（Referer 等）。
5. **静态自检**：`node docs\learning\source_lint.mjs <file>` 到 0 error。
6. **真接口验证**：Node 探针验证筛选参数/分页/返回条数，以及图片 URL 可直接下载（必要时带 headers）。
7. **发布同步**：递增 `version`，更新对应 `index.json`；按 AGENTS.md 同步 `verified/` 与 `venera_comic_source/`；在应用里加载实测。不主动 commit/push。

---

## 11. 参考索引

- 引擎：`G:\code\venera\VeneraX\lib\foundation\comic_source\parser.dart`（解析全部字段）、`comic_source.dart`（数据类型）、`models.dart`（`Comic/ComicDetails/ComicChapters/...`）、`types.dart`（typedef）、`lib\pages\search_page.dart`（选项渲染）、`lib\pages\explore_page.dart`（筛选值与持久化）。
- 运行时：`G:\code\venera\venera-configs\_venera_.js`；模板：`_template_.js`。
- 实例：`komiic.js`（最小 GraphQL 源 + 筛选 + 设置）、`picacomic.js`、`vomicmh.js`、`jm.js`、`copy_manga.js`（含账号/收藏）。
- 开发方法论：`venera_comic_source\docs\Venera漫画源开发日志.md`（附录 D「面向 AI 的全流程规范」：阶段闸门 G1-G8、强制检验 C1-C14、回归矩阵、排查矩阵）。
- 仓库规范：根 `README.md`、`scripts\validate-pr-versions.js`、`.github\workflows\pr-source-validate.yml`、`G:\code\venera\AGENTS.md`。

---

## 12. 实战案例：喵诺斯漫画源 `mynos.js`

第 11 节之后，用学到的流程完成了一个真实可用的源 `mynos.js`（`name = "喵诺斯漫画"`，`key = "mynos"`，`version = "1.0.0"`，`url` 指向仓库 main 分支）。这一步把「读模板/看 parser」推进到了「取证一个线上 App 的私有接口，再用纯 JS 在源里还原它」。取证与逆向产物都在 `G:\code\cola\rea-work\`（APK 解包、Frida 抓包、native 汇编、参考实现），不属于本仓库；本仓库只保留最终可运行的源与自测。

### 12.1 为什么不能用浏览器 F12 那套

目标站没有公开网页，只有官方 Android App（`com.xtykj.app`）。发现路径是：

1. **抓流量入场**：设备上的 App 走 HTTPS；用 Frida 挂 OkHttp 的 `Interceptor`，直接打印 `Request.url / headers / body` 与响应体，比装证书抓包省事。
2. **确认签名在 native**：App 用 `java.lang.reflect` 动态调用 `NativeEncipher.getSign`，Java 层只是壳；Frida 的 `Method.handle` 能拿到 `ArtMethod` 再读出 `data_` 指针，随后对照 `libumengpart.so` 的运行时内存 dump（搬移到独立基址）反汇编。`getSign` 实际上就是「把 `encodeURIComponent(path) + tid + ts` 反转、交换相邻两字符后做 HMAC-MD5」，key 是二进制里的字符串常量。
3. **确认请求分层**：请求头 `ts/tid/sig/v/vc/referer` 签名之后，搜索等 POST 表单还有一层 **HPS1 v9** 加密信封：`{v:1, sm:"v9", data: base64(R||tag||ct)}`，明文必须是 JSON 对象；内部是 ChaCha20 + Poly1305（AEAD），密钥由 `random R`、`sha256` 与 `hmac-sha256` 的 HKDF 链推导，AAD 和派生输入都是带 4 字节大端长度的 TLV。逐层对照 native 汇编重写并用真接口闭环验证。
4. **图片是另一组头 + 内容加密**：章节图片 `onImageLoad` 返回的 `headers` 要带 `jct/js/sig`（JCT 是自研的类 ChaCha 流加密 + 签名），图片字节再用 AES-256-ECB(PKCS7) 解密；封面 CDN 则是普通 JPEG，但缺签名头会 403。`onResponse` 在解码前把解密后的明文还给引擎——注意必须返回 `ArrayBuffer`（见 12.4）。
5. **响应外层**：网络响应是 `{s, e, t, els, sy, syd}`；`sy.sk[0]` 是 base64 的 AES 密钥，`syd` 是 base64 密文，AES-ECB/PKCS7 解出后才是 `data`。`Convert.decryptAesEcb` 不做去填充，需要自己在源里 unpad。

### 12.2 接口与筛选（已实测）

- 主接口 `https://api.pttdak.com`，备用 `https://api.hotedge.org`；GET 失败或非 200 时在 `request()` 里轮换 host。请求头固定 `User-Agent: okhttp/4.10.0`，`Cache-Control: public,max-age=600`。
- **页面结构（1.0.1 起；先按模板写了 3 个 explore，真机验证后按 VeneraX 的真实 UI 规则重做）**：
  - `explore` 只保留 **1 页**「推荐」，页内用 `optionList` 的「频道」下拉筛 6 个频道 → `GET /api/content/item/home/{channel}/{page}.bc`，channel ∈ `nansheng/nvsheng/maoxian/danmei/hanman/riman`。
  - 其余栏目全部放进 `category`（标题「喵诺斯漫画」）+ `categoryComics` 的分类页。`category.parts` 共 5 个 `fixed` 栏目：推荐频道（6 个，参数 `home:<channel>`）、书库分类（全部漫画 `lib:all` + 19 个题材 `lib:<code>`）、书库地区（全部地区 `region:all`、国漫 `region:cn`、日漫 `region:jp`、韩漫 `region:kr`）、连载状态（全部状态 `state:all`、连载中 `state:serialize`、已完结 `state:finished`）、更新列表（最近更新 `feed:update`、最新上架 `feed:new`）。每个栏目对象形如 `{name, type:"fixed", itemType:"category", categories:[label...], categoryParams:[param...]}`。
  - `categoryComics.load(category, param, options, page)`：`param` 前缀 `home:` → 走推荐频道接口；`feed:` → `update` 走 `/api/content/update/page/{p}.bc`、`new` 走 `/api/content/new/{p}.bc`；`lib:/region:/state:` 走书库接口 `GET /api/library/list/comic/{cat}/{tag}/{region}/{serialize}/{sort}/{p}.bc`。先按 `param` 给 `lib/tag/region/state` 设预设（`lib:all` 即分类=all；具体题材 `lib:<code>` 即 cat=code；`region:cn` 即 region=cn；`state:serialize` 即 serialize；其它位默认 `all/all/all`，`sort` 默认 `update`），再用可见筛选组覆盖（`分类` 非 all 覆盖 cat、`标签` 非 all 覆盖 tag、`地区` 非 all 覆盖 region、`状态` 非 all 覆盖 serialize、`排序` 始终覆盖 sort），最后拼路径。分页 `maxPage`：响应 `n` 为真 → `page+1`；空结果且 `page>1` → `page-1`；否则 `page`（实测：全部漫画默认 15 条/页、`maxPage` 2→3 跨页；最新上架 15 条/页）。
  - `categoryComics.optionList` 固定 5 组、顺序 `分类, 标签, 地区, 状态, 排序`；选项字符串 `key-显示值`，parser 按**第一个** `-` 拆（key 一律 `[a-z0-9]+`，显示值不能含 `-`）：分类 20 项（`all-全部分类` + 19 个题材 code-label）、标签 45 项（`all-全部标签` + 44 个标签）、地区 `all-全部/cn-国漫/jp-日漫/kr-韩漫`（4）、状态 `all-全部/serialize-连载中/finished-已完结`（3）、排序 `update-最近更新/debut-最新上架/score-评分最高`（3，**没有 all 项**，首项即 update）。
  - `showWhen` 语义（VeneraX `CategoryComicsPage.findData`）：某组只有 `showWhen` 包含当前 `category` 标签时才显示；`notShowWhen` 包含则隐藏；未写 `showWhen` 视为始终显示。本源的矩阵：**全部漫画 / 全部地区 / 全部状态** → 5 组全显示（先选维度预设，再在页面里叠加改其它维度）；**具体题材**（恋爱、热血…）→ `标签, 地区, 状态, 排序`（隐藏分类）；**具体地区**（国漫/日漫/韩漫）→ `分类, 标签, 状态, 排序`（隐藏地区）；**具体状态**（连载中/已完结）→ `分类, 标签, 地区, 排序`（隐藏状态）；**推荐频道 / 更新列表** → 0 组。`showWhen` 很容易写反成「隐藏」，记牢是「只在」。
  - 所有分类标签全局唯一：频道显示名带「频道」后缀（男生频道…日漫频道），题材如「恋爱」、地区「国漫」、状态「全部状态」、更新「最近更新」互不重名；optionList 的组 `label` 也与别处不冲突，才能让 VeneraX 按 label 找到筛选值。
  - `load` 同时兼容新式 `filters[label]` 与旧式位置参数：发现页 `load(page, options, filters)`（`filters["频道"]` 优先 → 否则 `options[0]` → 否则按显示名反查 code → 默认 `nansheng`）；分类页 `load(category, param, options, page)` 的 `options` 是**可见组**选中 key 的数组，按 `inst.categoryComics.optionList.filter(g => (!g.notShowWhen || !g.notShowWhen.includes(category)) && (g.showWhen == null || g.showWhen.includes(category)))` 的顺序取，缺省取该组第一个 key；`page` 从 1 起。搜索仍为 `POST /api/search/keywords`（HPS1 v9 信封，不分页，`maxPage: 1`）。
- 搜索 `POST /api/search/keywords`（HPS1 v9 信封）不分页：`maxPage: 1`；关键词为空直接返回空列表。
- 详情调用 `/api/comic/details/{id}.bc`、`/api/comic/chapters/{id}.bc`、`/api/recommend/comic/{id}.bc` 三个接口合并；`loadEp` 调 `/api/comic/chapters/image/{epId}.bc`，`images` 按 `sort` 排序，用 `imageBaseUrl + accessUrl` 拼图链并把每张图的 `secretKey` 按 URL 记到 `_imgKeys`，供 `onImageLoad` 解密。
- 分页规则：响应里 `n` 为真表示还有下一页，`maxPage = page + 1`；末页或空页返回 `maxPage = page`。

### 12.3 本节新增的经验

- **先证明签名/加密真的被服务端校验**：改一个字节看服务端是否拒绝，再谈复刻是否正确；本次用 Frida + OkHttp 抓到的真请求、真响应逐一核对 `sig`、`jct/js/sig` 和图片密文。
- **`minAppVersion = "1.6.0"`** 是本仓库带筛选新源统一使用的值；类里所有静态成员都应是 primitive 或方法（数组/对象放方法体内），避免个别引擎对静态字段初始化的兼容问题（本次 `HOSTS` 数组保留为静态字段，需真机验证；如有问题改为方法返回）。
- **纯 JS 也可以跑得动这些算法**：BLAKE2s、ChaCha20、Poly1305、MD5/HMAC、AES 全部走 JS（AES 用引擎 `Convert.decryptAesEcb`），只依赖 `BigInt`、`Uint8Array` 与标准源 API，不依赖设备或额外安装。
- **大文件或复杂逻辑用 Node 垫片先做真接口自测**：`docs/learning/mynos_selftest.mjs` 用 Node `https`/`zlib`/`node:crypto` 复刻 `_venera_.js` 的 `Network`/`Convert`，加载同一份 `mynos.js` 直接打真接口。本次最终 64 项断言全 PASS（离线向量 + 真接口，2026-12-25 手机实测后按 1.0.1 架构重跑），修复了开发中的三处真实问题：`sealBody` 误用了 JCT 的 4 参 `chachaXor`（应为 HPS 专用 `hpsXor`，导致 `Cannot read properties of undefined (reading 'length')`）；自测断言把封面误当 WEBP（实际是 JPEG）；以及下面的 `Uint8Array` 桥接问题。
- **发布同步**：`index.json`、`verified/index.json`、`venera_comic_source/index.json` 三处索引已加入 `mynos`/`mynos.js`；重做页面结构后版本升到 **1.0.1**，三处索引版本与描述同步更新，`mynos.js` 同时复制到 `verified/` 与 `venera_comic_source/`（三份 sha256 相同）。

### 12.4 真机前必须知道的桥接规则：给引擎的字节必须是 `ArrayBuffer`

自测虽然 25 项全绿，但那是 Node 垫片同时接受 `Uint8Array` 和 `ArrayBuffer` 的结果。逐行核对真实 VeneraX 的 `flutter_qjs`（`G:\code\venera\_deps_plus\flutter_qjs`，`VeneraX/pubspec` 通过 path 依赖）后发现：

- `lib/src/wrapper.dart` 的 `_dartToJs`：Dart 的 `Uint8List` → JS 的 **`ArrayBuffer`**（`jsNewArrayBufferCopy`）。
- 同一个文件的 `_jsToDart`：先用 `JS_GetArrayBuffer` 判断，只有 `ArrayBuffer` / `SharedArrayBuffer` 会变回 Dart `Uint8List`（即 `List<int>`）；而 `quickjs-ng/quickjs.c` 的 `js_get_array_buffer` 只认这两类，**遇到 `Uint8Array` 返回 NULL**，随后走 `JS_GetOwnPropertyNames` 枚举成普通对象 `{"0":..,"1":..}`。

这影响三处：

| 位置 | 错误写法（Node 垫片能过、真机挂） | 正确写法 |
|---|---|---|
| `Convert.sha256 / hmac / encodeBase64 / decodeUtf8 / decryptAesEcb` 的字节入参 | 传 `new Uint8Array(...)` | 传 `ArrayBuffer`（本源的 `MyNows.toAB(u8)`：满视图直接取 `.buffer`，子视图 `slice().buffer`） |
| `comic.onImageLoad(...).onResponse` 的返回值 | 返回 `Uint8Array` | 返回 `ArrayBuffer`（`VeneraX/lib/network/images.dart` 检查 `result is List<int>`，否则抛 `Invalid onResponse result.`） |
| `Convert` 的字节返回值 | —— | Dart 返回的 `Uint8List` 在 JS 里本来就是 `ArrayBuffer`，用 `new Uint8Array(res)` 包一层即可，源码两套环境都兼容 |

核对过的源码位置：`VeneraX/lib/foundation/js_engine.dart` `_http`（228-286）与 `_convert`（426-526）；`VeneraX/lib/network/images.dart` 缩略图路径 274-286、漫画图路径 541-553；`flutter_qjs/lib/src/object.dart` `_JSFunction.invoke`（157-168）同样走 `_jsToDart`。

同时修正了 `search.load` 的形式参数：VeneraX 实际调用是 `load(keyword, searchOption, page, filters)`（`parser.dart`），之前写作 `(keyword, page, options, filters)` 只是碰巧因接口只返回一页而不出错；现在只取 `keyword`，不再依赖参数位置。

自测垫片已改成「严格桥接」：每个 `Convert.*` 字节入参必须是 `ArrayBuffer`，字节返回值统一为 `ArrayBuffer`，`onResponse` 收到 `ArrayBuffer` 时断言其返回值也是 `ArrayBuffer`（本次章节图用例 `enc=117072 dec=117062 head=RIFF/WEBP onResponse=ArrayBuffer`，整轮 `Convert` 被调用 56 次全部为 `ArrayBuffer` 入参），25 项仍全 PASS。

### 12.5 真机验证后的重大修正（1.0.1，2026-12-25）

第一版 1.0.0 发布后在 VeneraX Windows 4.40.38 与本机 Redmi K30 Pro（Android 12，arm64，已 root）实装，暴露出两个只在真机 UI/真实时序里才会出现的问题，随后彻底重做了页面结构与请求时间戳。

#### (1) 「三页发现都叫喵诺斯漫画」的真相：多 explore 同源会被合并显示

- 现象：手机「发现」页顶部出现 3 个都叫「喵诺斯漫画」的标签页，每页内容不同（分别是推荐/书库/更新），下方是漫画网格。
- 源码原因（`VeneraX/lib/pages/explore_page.dart`）：一个源的多个 explore 页在顶部共用 tab；tab 文字取 `source.categoryData?.title`，没有 category 就回退到源名。旧版 `mynos.js` 没有 `category`，所以 3 个 tab 全叫「喵诺斯漫画」。另外旧的 app 设置里已经登记了 `settings.explore_pages = ["推荐","书库","更新"]`（`appdata.json`），`filterExplorePages` 会按这些历史标题过滤。
- 正确做法：**一个源只保留一个 explore 页**（保留标题「推荐」以兼容已安装用户的旧设置，避免升级后消失），其它内容交给 `category` + `categoryComics`。有 category 的源顶部只出现 1 个 tab，文字取 `category.title`（「喵诺斯漫画」）；旧的 category 设置里已有该项，新增后无需用户在设置里重新勾选。
- VeneraX 还有 `_registerMissingSourcePages`：当源既没有已登记的 explore 标题也没有已登记的 category 标题时，自动补登记 `explore titles` 和 `categoryData.key`。所以「保留旧 explore 标题」和「category.title 用源名」这两点对已有用户零迁移成本。

#### (2) 章节加载 403 的根因：请求头 `ts` 被服务端防重放

- 现象：真机「章节加载失败：Error: 喵诺斯接口请求失败: HTTP 403」，但同一会话里详情能加载、章节图片 URL 也能拿到；Node 单请求测试全部 200。
- 定位：真机 UI 加载一章时会同时发出多次请求（详情、章节、推荐、封面……），旧实现每个请求的 `ts` 都取 `Date.now()`；同一毫秒内的两个请求得到相同 `ts`，第二个就被服务端判为重放而 403。Node 侧用 `Promise.all` 或紧挨着发两次 `loadInfo` 能稳定复现「先 200 后 403」；把同一个 `ts`/签名重放也立即 403。
- 修复：`MyNows` 类里维护静态单调时钟 `_lastTs`，每次取 `ts = Math.max(Date.now(), _lastTs + 1)` 并写回。请求头 `ts`/`sig`、搜索信封 `clientTime`、章节图请求头 `readerHeaders()`、封面 CDN 头 `coverHeaders()` 全部改走单调 `nowTs()`，保证同一毫秒内并发的每个请求都拿到严格递增且唯一的 `ts`。签名按各请求自己的 `ts` 重新计算，没有共享可被重放的缓存头。
- 回归验证：Node 用 `Promise.all` 并发两个真实 `loadInfo` 均 200；真机接口侧（详情、章节列表、章节图地址列表、翻页）未再出现时间戳重放 403。阅读器取图仍有另一类 403，见 12.6。

#### (3) 「分类」页与筛选在 VeneraX 里的真实运行方式（对着 Dart 源码核对）

- 入口：设置了 category 的源会在底部/分类入口出现「喵诺斯漫画」分类页；`category.parts` 中每个 `type: "fixed", itemType: "category"` 的条目都是一个可点的分类项，点击后进入 `CategoryComicsPage`，把该项的 `label` 作为 `widget.category`、`categoryParams[i]` 作为 `widget.param`、`categoryComics.optionList` 按 `showWhen` 过滤后的组作为筛选控件。
- 选项值规则：每个选项字符串 `key-显示值` 由 `_venera_.js` 解析；VeneraX 里 `options` 是按 key 索引的 map，默认每组取第一个 key（`resetOptionsValue`）；`≤8` 项的组渲染成横向 chips，`>8` 项的组渲染成下拉 `Select`（分类 20、标签 45 是下拉；地区 4、状态 3、排序 3 是 chips）。用户选中显示值如「恋爱」时，传给 `categoryComics.load` 的 `options` 数组里是对应的 key `e0b74897`，不是显示文字。本源自测的 `pickOptions()` 完全按此规则构造 `options`，并额外校验每个默认 key 都能在该组里找到。
- `categoryComics.load(category, param, options, page)`：`category` 是用户点的分类标签（如「全部漫画」「恋爱」「国漫」「已完结」），`param` 是该分类项的 `categoryParams`（如 `lib:all` / `lib:e0b74897` / `region:cn` / `state:finished`），`options` 按 `optionList` 过滤后的**可见组顺序**（如「恋爱」下只有 标签/地区/状态/排序 四组，没有分类组），`page` 从 1 开始。`showWhen` / `notShowWhen` 与 `filterOptions` 的代码见 `lib/foundation/comic_source/comic_source.dart`、`lib/pages/category_comics_page.dart`。
- 筛选验证：`docs/learning/mynos_selftest.mjs` 直接加载真实 `mynos.js`，用与 VeneraX 相同的筛选可见性规则模拟 `CategoryComicsPage`，对下列内容逐一请求真实接口：optionList 结构（5 组 20/45/4/3/3、key 格式、显示值不含 `-`、showWhen 引用合法）；18 个代表标签的可见组矩阵；默认选中 `all,all,all,all,update`；6 个推荐频道预设、19 个题材预设、全部漫画、全部地区/国漫/日漫/韩漫、全部状态/连载中/已完结、最近更新/最新上架共 32 个分类项（通过临时包装 `apiGet` 捕获实际请求 URL，校验 5 个参数段与预设一致、结果非空、`maxPage` 合理）；并单独验证多组叠加筛选（全部分类+标签+地区+状态+排序、恋爱+标签奇幻+排序最新上架、国漫+分类都市+状态连载中、已完结+地区日漫+标签恋爱等）实际发出的路径和返回非空。全部 64 项断言通过（`PASS=64 FAIL=0`）。
- 实机 UI 验证：手机安装 1.0.1 后，发现页只显示 1 个「喵诺斯漫画」标签；在发现页筛选下拉切换频道可得到不同内容；底部/分类入口进入「喵诺斯漫画」分类页可见「推荐频道 / 书库分类 / 书库地区 / 连载状态 / 更新列表」五栏；点「全部漫画」「恋爱」「国漫」「已完结」等进入分类列表页并出现对应筛选控件（具体题材不显示「分类」下拉、具体地区不显示「地区」下拉、具体状态不显示「状态」下拉；「全部漫画/全部地区/全部状态」五个筛选全显示）；选择标签/地区/状态/排序后列表刷新，上拉翻页可加载第 2 页；章节加载不再 403（详细截图与操作记录见本次任务交接）。

#### (4) 给后续维护者的检查清单

1. 新增/修改筛选时，先在 Node 里跑 `node docs\learning\mynos_selftest.mjs`（`$env:NODE_USE_ENV_PROXY='0'` 直连），再 `adb push` 到手机 `/data/data/io.github.kyosee.venera/files/comic_source/mynos.js` 重启 VeneraX 在 UI 里点一遍。VeneraX 的源码在 `G:\code\venera\VeneraX`，手机装的 APK 是 4.40.38；本地工作区可能有未提交改动，不要为了调试去改它的源码或提交。
2. 保持「一个 explore 页 + 一个 category」；不要把新栏目再塞回 `explore` 数组。新增栏目时加到 `MYNOS_CATEGORY_PARTS` 并同步更新 `categoryComics.load` 的 `param` 分支、`showWhen` 与自测矩阵。
3. 不要使用「所有组共用同一批 label」的写法；`optionList` 的 `label` 与分类标签都需唯一。
4. 请求时间戳只能通过 `nowTs()` 获取；禁止在请求代码里直接 `Date.now()` 作为 `ts`/`clientTime`。
5. 发布前同步三处：`mynos.js`（根）→ `verified/mynos.js`、`venera_comic_source/mynos.js`；三处 `index.json` 的 `version` 与 `description` 同步更新；版本号已发布后按规则递增（本次 1.0.0 → 1.0.1）。`verified/` 与 `venera_comic_source/` 里的副本与根文件字节完全一致（sha256 `e42a0bd56dad88f15125772c93e020eb7670de6480de76ab93ac0de167711e82`）。

### 12.6 真机仍未闭环的一环：VeneraX 的 rhttp 取章节图被 CDN 拦截（2026-12-25 晚实测，1.0.1 源码不能单独解决）

这一条必须和 12.5 分开看：**接口侧（发现/分类/筛选/搜索/详情/章节列表/章节图地址列表）在手机 VeneraX 4.40.38 上已经跑通；阅读器真正下载 `iconfont.cdn.bcebos.com` 上的章节图时仍会 403。** 根因不在 `mynos.js` 的签名或解密，而在 VeneraX 页面图片固定走 `rhttp`（Rust/rustls），该 CDN 对这条 TLS 传输返回 `X-Error-Info: auth_remote`。

- 实测矩阵（同一手机、同一时刻、同一 URL `https://iconfont.cdn.bcebos.com/img11/9677303f80323f09c8a7b50ee60c4c30.webp`、同一套由 `mynos.js` 生成的 `jct/js/referer/ts/tid/v/vc/sig` 请求头）：
  - VeneraX 默认 `rhttp`：403，响应头 `x-error-info: auth_remote`；
  - `rhttp` + 显式 `Host` 强制 HTTP/1.1：403 `auth_remote`；
  - `rhttp` + 去掉 `Accept-Encoding`/`Connection` 且 `extra:{disableHttp3Fallback:true}`：403 `auth_remote`；
  - curl（手机 BoringSSL / 桌面 Windows Schannel）：403（`auth_remote` / `ua_acl.access`）；
  - 桌面 Node（OpenSSL，直连，`NODE_USE_ENV_PROXY=0`）：200，417952 字节密文，AES-256-ECB 解密后 `RIFF…WEBP`；
  - **手机 VeneraX 的 `Network.fetchBytes` 且请求头加 `"http_client": "dart:io"`：200**，417952 / 100624 / 505840 字节三个 URL 全部成功，字节为可解的密文。
- 代码定位（`G:\code\venera\VeneraX`，只读核对）：脚本 `Network.fetchBytes` 的实现在 `lib/foundation/js_engine.dart` 的 `_http`，它识别 `headers['http_client'] == "dart:io"` 并改用 `IOHttpClientAdapter(createHttpClient: () => createIOHttpClient(proxy: await getProxy()))`。而阅读器 `lib/network/images.dart` 的 `_loadComicImage` 只支持 `configs['loadBytes']`（Dart 侧 `ComicImageBytesLoader` 闭包，JS 无法提供）或自建 `AppDio` + `requestImageWithHeaderTimeout`；`AppDio` 在 `lib/network/app_dio.dart` 固定 `createAppHttpClientAdapter()`（`RHttpAdapter`），**不读取 `http_client` 头**。因此 `onImageLoad` 返回的 `headers` 再正确也会走 rhttp。JS 侧也没有把字节注入阅读器的合法通道。
- 结论：**这是 VeneraX 阅读器图片加载路径的能力缺口，纯 JS 源在该版本上绕不过去。** 可行的上游修法：让 `_loadComicImage`（封面缩略图同理）在 `configs['headers']['http_client'] == 'dart:io'` 时改用 `IOHttpClientAdapter` + `createIOHttpClient(proxy: await getProxy())`，随后 `onResponse` 的 AES 解密链路不变；或者为图片路径开放 JS `loadBytes`。修好后 `mynos.js` 的 `onImageLoad` 只需在返回的 `headers` 里加一行 `http_client: "dart:io"`。本次**没有改动** VeneraX 工作区（它本身有 44 项未提交改动），也没有提交/推送任何 VeneraX 代码。
- 交接状态：`mynos.js` 1.0.1（sha256 `e42a0bd5…`）已装回手机（`/data/data/io.github.kyosee.venera/files/comic_source/mynos.js`），`appdata.json` 已用调试前备份恢复（`verboseNetworkLog=false`），临时探针文件已删除；手机装的是 VeneraX 4.40.38（`io.github.kyosee.venera`），未更改其 APK。桌面 `docs/learning/mynos_selftest.mjs` 的 64 项断言只验证 Node 环境下的真实 HTTP + 解密，不代表真机 rhttp 取图可通过。

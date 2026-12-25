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

第 11 节之后，用学到的流程完成了一个真实可用的源 `mynos.js`（`name = "喵诺斯漫画"`，`key = "mynos"`，当前 `version = "1.0.4"`，`url` 指向仓库 main 分支；版本经历 1.0.0 → 1.0.1 → 1.0.2 → 1.0.3 → 1.0.4）。这一步把「读模板/看 parser」推进到了「取证一个线上 App 的私有接口，再用纯 JS 在源里还原它」。取证与逆向产物都在 `G:\code\cola\rea-work\`（APK 解包、Frida 抓包、native 汇编、参考实现），不属于本仓库；本仓库只保留最终可运行的源与自测。当前版本的变化与验证边界见 12.8。

### 12.1 为什么不能用浏览器 F12 那套

目标站没有公开网页，只有官方 Android App（`com.xtykj.app`）。发现路径是：

1. **抓流量入场**：设备上的 App 走 HTTPS；用 Frida 挂 OkHttp 的 `Interceptor`，直接打印 `Request.url / headers / body` 与响应体，比装证书抓包省事。
2. **确认签名在 native**：App 用 `java.lang.reflect` 动态调用 `NativeEncipher.getSign`，Java 层只是壳；Frida 的 `Method.handle` 能拿到 `ArtMethod` 再读出 `data_` 指针，随后对照 `libumengpart.so` 的运行时内存 dump（搬移到独立基址）反汇编。`getSign` 实际上就是「把 `encodeURIComponent(path) + tid + ts` 反转、交换相邻两字符后做 HMAC-MD5」，key 是二进制里的字符串常量。
3. **确认请求分层**：请求头 `ts/tid/sig/v/vc/referer` 签名之后，搜索等 POST 表单还有一层 **HPS1 v9** 加密信封：`{v:1, sm:"v9", data: base64(R||tag||ct)}`，明文必须是 JSON 对象；内部是 ChaCha20 + Poly1305（AEAD），密钥由 `random R`、`sha256` 与 `hmac-sha256` 的 HKDF 链推导，AAD 和派生输入都是带 4 字节大端长度的 TLV。逐层对照 native 汇编重写并用真接口闭环验证。
4. **图片是另一组头 + 内容加密**：章节图片 `onImageLoad` 返回的 `headers` 要带 `jct/js/sig`（JCT 是自研的类 ChaCha 流加密 + 签名），图片字节再用 AES-256-ECB(PKCS7) 解密；封面 CDN 则是普通 JPEG，但缺签名头会 403。`onResponse` 在解码前把解密后的明文还给引擎——注意必须返回 `ArrayBuffer`（见 12.4）。
5. **响应外层**：网络响应是 `{s, e, t, els, sy, syd}`；`sy.sk[0]` 是 base64 的 AES 密钥，`syd` 是 base64 密文，AES-ECB/PKCS7 解出后才是 `data`。`Convert.decryptAesEcb` 不做去填充，需要自己在源里 unpad。

### 12.2 接口与筛选（已实测）

- 主接口 `https://api.pttdak.com`，备用 `https://api.hotedge.org`；GET 失败或非 200 时在 `request()` 里轮换 host。请求头固定 `User-Agent: okhttp/4.10.0`，`Cache-Control: public,max-age=600`。
- **页面结构（当前 1.0.4；1.0.0 曾用 3 个 explore，1.0.1 按 VeneraX 真实 UI 重做，1.0.3 按线上数据新鲜度重做，1.0.4 对齐官方筛选并加入排行榜）**：
  - `explore` 只保留 **1 页**「推荐」，页内用 `optionList` 的「排序」下拉（`type:"select"`，`default:"debut"`，只提供 `debut-上线日期 / score-评分最高`）→ 统一走书库 `GET /api/library/list/comic/all/all/all/all/{sort}/{page}.bc`。`load(page, options, filters)` 兼容 `filters["排序"]`、位置 `options[0]`、显示名；只认这两种官方选项，非法值及旧的 `update` 回退 `debut`。**不再使用 `/api/content/item/home/{channel}/{page}.bc`**：首页推荐流返回下架旧 ID，详情 `s=0`、章节 403，即便签名全对也没有可读内容。
  - 其余栏目放在 `category`（标题「喵诺斯漫画」）+ `categoryComics`。`category.parts` 共 **7** 个 `fixed` 栏目：书库分类（全部漫画 `lib:all` + 19 个题材 `lib:<code>`）、书库地区（`region:all/cn/jp/kr`）、连载状态（`state:all/serialize/finished`）、更新列表（最近更新 `feed:update`、最新上架 `feed:new`）、综合排行榜（5 榜）、女生排行榜（5 榜）、男生排行榜（6 榜）。每个栏目对象形如 `{name, type:"fixed", itemType:"category", categories:[label...], categoryParams:[param...]}`。
  - `categoryComics.load(category, param, options, page)`：`rank:<rankId>` 直接请求 `/api/rank/items/{rankId}.bc`，由 `rankResult` 把条目的 `relationId`（不是榜单记录 `id`）映射成漫画，返回 `maxPage: 1`，不带书库筛选；`feed:` → `update` 走 `/api/content/update/page/{p}.bc`、`new` 走 `/api/content/new/{p}.bc`；`lib:/region:/state:` 走书库接口 `GET /api/library/list/comic/{cat}/{tag}/{region}/{serialize}/{sort}/{p}.bc`。先按 `param` 设预设（其余位默认 `all/all/all`，`sort` 默认 `debut`），再用可见筛选覆盖（`分类` 非 all 覆盖 cat、`标签` 非 all 覆盖 tag、`地区` 非 all 覆盖 region、`状态` 非 all 覆盖 serialize、`排序` 始终覆盖 sort），最后拼路径。分页 `maxPage`：响应 `n` 为真 → `page+1`；空结果且 `page>1` → `page-1`；否则 `page`（实测：书库各排序 15 条/页；`maxPage` 按真实 `n` 计算）。
  - `categoryComics.optionList` 固定 5 组、顺序 `分类, 标签, 地区, 状态, 排序`；选项字符串 `key-显示值`，parser 按**第一个** `-` 拆：分类 20 项（`all-全部分类` + 19 个题材 code-label）、标签 45 项（`all-全部标签` + 44 个标签）、地区 `all-全部/cn-国漫/jp-日漫/kr-韩漫`（4）、状态 `all-全部/serialize-连载中/finished-已完结`（3）、排序 `debut-上线日期/score-评分最高`（2，**没有 all 项**，首项即 debut）。
  - `showWhen` 语义（VeneraX `CategoryComicsPage.findData`）：某组只有 `showWhen` 包含当前 `category` 标签时才显示；`notShowWhen` 包含则隐藏；未写 `showWhen` 视为始终显示。本源的矩阵：**全部漫画 / 全部地区 / 全部状态** → 5 组全显示；**具体题材** → `标签, 地区, 状态, 排序`；**具体地区** → `分类, 标签, 状态, 排序`；**具体状态** → `分类, 标签, 地区, 排序`；**更新列表、排行榜** → 0 组。`showWhen` 很容易写反成「隐藏」，记牢是「只在」。
  - 所有分类标签全局唯一：题材如「恋爱」、地区「国漫」、状态「全部状态」、更新「最近更新」以及排行榜「综合·人气榜」等互不重名；optionList 的组 `label` 也不与分类标签冲突，才能让 VeneraX 按 label 找到筛选值。
  - `load` 同时兼容新式 `filters[label]` 与旧式位置参数：发现页 `load(page, options, filters)`（`filters["排序"]` 优先 → 否则 `options[0]` → 显示名/key 归一化 → 默认 `debut`）；分类页 `load(category, param, options, page)` 的 `options` 是**可见组**选中 key 的数组，按 `inst.categoryComics.optionList.filter(g => (!g.notShowWhen || !g.notShowWhen.includes(category)) && (g.showWhen == null || g.showWhen.includes(category)))` 的顺序取，缺省取该组第一个 key；`page` 从 1 起。搜索仍为 `POST /api/search/keywords`（HPS1 v9 信封，不分页，`maxPage: 1`）。
- 搜索 `POST /api/search/keywords`（HPS1 v9 信封）不分页：`maxPage: 1`；关键词为空直接返回空列表。
- 详情调用 `/api/comic/details/{id}.bc`、`/api/comic/chapters/{id}.bc`、`/api/recommend/comic/{id}.bc` 三个接口合并；`loadEp` 调 `/api/comic/chapters/image/{epId}.bc`，`images` 按 `sort` 排序，用 `imageBaseUrl + accessUrl` 拼图链并把每张图的 `secretKey` 按 URL 记到 `_imgKeys`，供 `onImageLoad` 解密。
- 分页规则：响应里 `n` 为真表示还有下一页，`maxPage = page + 1`；末页或空页返回 `maxPage = page`。

### 12.3 本节新增的经验

- **先证明签名/加密真的被服务端校验**：改一个字节看服务端是否拒绝，再谈复刻是否正确；本次用 Frida + OkHttp 抓到的真请求、真响应逐一核对 `sig`、`jct/js/sig` 和图片密文。
- **`minAppVersion = "1.6.0"`** 是本仓库带筛选新源统一使用的值；类里所有静态成员都应是 primitive 或方法（数组/对象放方法体内），避免个别引擎对静态字段初始化的兼容问题（本次 `HOSTS` 数组保留为静态字段，需真机验证；如有问题改为方法返回）。
- **纯 JS 也可以跑得动这些算法**：BLAKE2s、ChaCha20、Poly1305、MD5/HMAC、AES 全部走 JS（AES 用引擎 `Convert.decryptAesEcb`），只依赖 `BigInt`、`Uint8Array` 与标准源 API，不依赖设备或额外安装。
- **大文件或复杂逻辑用 Node 垫片先做真接口自测**：`docs/learning/mynos_selftest.mjs` 用 Node `https`/`zlib`/`node:crypto` 复刻 `_venera_.js` 的 `Network`/`Convert`，加载同一份 `mynos.js` 直接打真接口。1.0.1 当时 64 项、1.0.3 移除推荐频道后 58 项断言全部 PASS；当前 1.0.4 共 75 项，最终走正常代理环境全部 PASS（75 PASS / 0 FAIL）。离线、书库筛选、16 个排行榜、实时详情/章节、图片下载与 AES 解密均已覆盖。此前初次记录的桌面 403 是 Clash 将图片 CDN 判为国内直连所致；路由修正后的定位、真机截图和回归见 12.9。Node 垫片仍只是自动验证之一，本轮另有 Windows 真机阅读器验收。
- **发布同步**：`index.json`、`verified/index.json`、`venera_comic_source/index.json` 三处索引已加入 `mynos`/`mynos.js`；每次改源同时更新三处 `version` 与 `description`，`mynos.js` 复制到 `verified/` 与 `venera_comic_source/` 并核对三份 sha256 相同。1.0.4 的三份哈希是 `4bfc3e3bd002331cf6042d7bfac20b0cd49b39ae55e900d201fa64f7eb0db768`。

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
- 选项值规则：每个选项字符串 `key-显示值` 由 `_venera_.js` 解析；VeneraX 里 `options` 是按 key 索引的 map，默认每组取第一个 key（`resetOptionsValue`）；`≤8` 项的组渲染成横向 chips，`>8` 项的组渲染成下拉 `Select`（当前：分类 20、标签 45 是下拉；地区 4、状态 3、排序 2 是 chips）。用户选中显示值如「恋爱」时，传给 `categoryComics.load` 的 `options` 数组里是对应的 key `e0b74897`，不是显示文字。本源自测的 `pickOptions()` 完全按此规则构造 `options`，并额外校验每个默认 key 都能在该组里找到。
- `categoryComics.load(category, param, options, page)`：`category` 是用户点的分类标签（如「全部漫画」「恋爱」「国漫」「已完结」），`param` 是该分类项的 `categoryParams`（如 `lib:all` / `lib:e0b74897` / `region:cn` / `state:finished`），`options` 按 `optionList` 过滤后的**可见组顺序**（如「恋爱」下只有 标签/地区/状态/排序 四组，没有分类组），`page` 从 1 开始。`showWhen` / `notShowWhen` 与 `filterOptions` 的代码见 `lib/foundation/comic_source/comic_source.dart`、`lib/pages/category_comics_page.dart`。
- 筛选验证：`docs/learning/mynos_selftest.mjs` 直接加载真实 `mynos.js`，用与 VeneraX 相同的筛选可见性规则模拟 `CategoryComicsPage`。1.0.4 的自动验证包括 optionList 结构（5 组 20/45/4/3/2）、18 个代表书库标签的可见组矩阵、默认选中 `all,all,all,all,debut`、全部书库预设与叠加筛选的真实请求和返回、发现页两种排序与旧值兼容，以及 16 个排行榜的真实请求、`relationId` 映射、首位漫画详情/章节可用性。最终走修正后的代理环境 75 项全过，详见 12.8、12.9。以上为自动/真接口验证；Windows 桌面 VeneraX 阅读器已真装截图验收，新版源的 vivo 新机 UI 实点验证仍未进行。
- 实机 UI 验证：手机安装 1.0.1 后，发现页只显示 1 个「喵诺斯漫画」标签；在发现页筛选下拉切换频道可得到不同内容；底部/分类入口进入「喵诺斯漫画」分类页可见「推荐频道 / 书库分类 / 书库地区 / 连载状态 / 更新列表」五栏；点「全部漫画」「恋爱」「国漫」「已完结」等进入分类列表页并出现对应筛选控件（具体题材不显示「分类」下拉、具体地区不显示「地区」下拉、具体状态不显示「状态」下拉；「全部漫画/全部地区/全部状态」五个筛选全显示）；选择标签/地区/状态/排序后列表刷新，上拉翻页可加载第 2 页；章节加载不再 403（详细截图与操作记录见本次任务交接）。

#### (4) 给后续维护者的检查清单

1. 新增/修改筛选时，先在 Node 里跑 `node docs\learning\mynos_selftest.mjs`，再在 VeneraX 的 UI 里点一遍。旧 Redmi 已 root，曾用 `adb push` 到 `/data/data/io.github.kyosee.venera/files/comic_source/mynos.js`；当前是对接官方 APK 的 vivo 新机（序列号 `10AF9X0ASE005DF`，未 root），不要照搬该推送路径。
2. 保持「一个 explore 页 + 一个 category」；不要把新栏目再塞回 `explore` 数组。新增栏目时加到 `MYNOS_CATEGORY_PARTS` 并同步更新 `categoryComics.load` 的 `param` 分支、`showWhen` 与自测矩阵。
3. 不要使用「所有组共用同一批 label」的写法；`optionList` 的 `label` 与分类标签都需唯一。
4. 请求时间戳只能通过 `nowTs()` 获取；禁止在请求代码里直接 `Date.now()` 作为 `ts`/`clientTime`。
5. 发布前同步三处：`mynos.js`（根）→ `verified/mynos.js`、`venera_comic_source/mynos.js`；三处 `index.json` 的 `version` 与 `description` 同步更新；版本号已发布后按规则递增（本次 1.0.0 → 1.0.1）。`verified/` 与 `venera_comic_source/` 里的副本与根文件字节完全一致（sha256 `e42a0bd56dad88f15125772c93e020eb7670de6480de76ab93ac0de167711e82`）。

### 12.6 历史记录（1.0.1 阶段）：VeneraX 的 rhttp 取章节图被 CDN 拦截（最终已由 1.0.2/1.0.3 与 12.7 闭环）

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
- 交接状态（以上均为 1.0.1 历史）：`mynos.js` 1.0.1（sha256 `e42a0bd5…`）已装回手机（`/data/data/io.github.kyosee.venera/files/comic_source/mynos.js`），`appdata.json` 已用调试前备份恢复（`verboseNetworkLog=false`），临时探针文件已删除；手机装的是 VeneraX 4.40.38（`io.github.kyosee.venera`），未更改其 APK。桌面 `docs/learning/mynos_selftest.mjs` 的 64 项断言只验证 Node 环境下的真实 HTTP + 解密，不代表真机 rhttp 取图可通过。

### 12.7 历史闭环（1.0.2 → 1.0.3，2026-12-25 晚；由 12.8 接续）

这一节记录 1.0.3 的历史状态与当时的 VeneraX 部署；排序/筛选与当前源码状态以 12.8 为准。

#### (1) 图片 403：手机先恢复出图，桌面再暴露 API 403

- **传输层**：VeneraX 4.40.38 的 `images.dart` 只认 `configs['loadBytes']` 或默认 `AppDio`（rhttp）；1.0.2 让 `mynos.js` 的封面/章节图加载在 `headers` 里额外带 `http_client: "dart:io"`，并在 `VeneraX/lib/network/images.dart` 选中该标记时改走 `DioForNative + IOHttpClientAdapter(createHttpClient: () => createIOHttpClient(proxy: await getProxy()))`；`onResponse` 的 AES-256-ECB 解密不变。ASN 侧 CDN 对 `dart:io` 返回 200、对 rhttp TLS 指纹返回 403 `auth_remote`。手机沿用 4.40.38 APK 的既有分支已经能看到章节图；桌面只有打补丁并重新构建的 4.40.39+80052 才带上该能力。
- **数据层（关键根因）**：图片通了之后仍会出现「详情卡住/章节 403」。逐条对照发现 `/api/content/item/home/{channel}/{p}.bc` 首页推荐流返回的是**已下架的旧漫画 ID**：`/api/comic/details/{id}.bc` HTTP 200 但业务体 `{"s":0,"e":0}`（无解密数据），`/api/comic/chapters/{id}.bc` HTTP 403；旧章节即使曾被缓存读过，过一阵也会失效。这不是签名失效、不是时钟重放、不是全局封禁。1.0.2 旧自测写死了 `fcd4…` 等旧 ID，故会随线上缓存过期而变红。
- **有效数据源**：`/api/library/list/comic/all/all/all/all/{update|debut|score}/{p}.bc`（书库三种排序）、`/api/content/update/page/{p}.bc`（最近更新）、`/api/content/new/{p}.bc`（最新上架）、`/api/search/keywords` 返回的新 ID，其详情/章节/章节图地址均正常。1.0.3 删除全部推荐频道栏目与 `home:` 分支，发现页「推荐」改为书库排序，分类页只保留书库分类/书库地区/连载状态/更新列表四栏；旧用户设置中已登记的「推荐」explore 标题保留，因此可直接升级。

#### (2) 最终验证证据

- **源自测**：`NODE_USE_ENV_PROXY=0 node docs/learning/mynos_selftest.mjs` → `PASS=58 FAIL=0`。实时样本《以为完结的剧本竟然变了调》`b064d2b2e9d8d25e8cd7f72b0dee12b3`：详情完整、23 话、第 1 话 252 图，图片密文下载→AES 解密→`RIFF…WEBP` 成功。
- **手机真机**（Redmi K30 Pro，Android 12，已装本机构建的 VeneraX **4.40.39，versionCode 800520**，含 `images.dart` 的 `http_client: "dart:io"` 分支）：把 1.0.3 `mynos.js` 推入 `/data/data/io.github.kyosee.venera/files/comic_source/mynos.js` 后重启；发现页显示新书封面，点开实时漫画详情信息完整，点第 1 话阅读器显示 `1/252` 并真正渲染出漫画页。截图在 `G:\code\VeneraX-build\tmp\mynos-verify\phone_v103_*.png`。`dumpsys package io.github.kyosee.venera` 核对 versionName=4.40.39、versionCode=800520。
- **桌面**（`G:\code\venera\VeneraX-win-smooth\venera.exe`，自构建 **4.40.39+80052**）：桌面 1920×1080、200% 缩放，窗口最小约 1500×1200 物理像素，正常最大化会超出屏幕底边；验证时用 DPI-aware `MoveWindow` 临时移出屏幕上部才能点到顶/底栏。实际在桌面看到喵诺斯详情（来源标注喵诺斯漫画、封面/背景图已加载、章节列表出现）；逐条核对 `%APPDATA%\io.github.kyosee\venera\logs.txt` 的该轮请求：`api.pttdak.com` **13/13 全为 HTTP 200、0 非 200、0 条源码异常**（书库 update p1/p2/p3、3 本实时漫画的 details/chapters/recommend、1 次 chapters/image）；`iconfont.cdn.bcebos.com` **30/30 全为 200、0 非 200**（封面与 `img13/*.webp` 解密链路）。日志截图证据在 `desktop_mynos_detail_ok.png`、`desktop_mynos_*.png`；调试结束后已恢复 `verboseNetworkLog=false` 并以原部署路径重启（截图里的粉色骨架是加载中状态，最终日志与后续画面已加载完成）。

#### (3) VeneraX 工作区改动与边界

- 开始前用户让另一 agent 把 VeneraX 回退到 `ecea2048` / `4.40.38+80051`；当时 `git status --porcelain` 为 0 项，另有回退者留下的 `stash@{0}`（别人备份，保留不动）。
- 之后仅为本任务做了两处有意修改：`G:\code\venera\VeneraX\pubspec.yaml` 版本升到 `4.40.39+80052`；`G:\code\venera\VeneraX\lib\network\images.dart` 的 `_loadComicImage` 增加 HTTP 客户端选择分支（`httpClient == 'dart:io'` → `DioForNative` + `createIOHttpClient(proxy: await getProxy())`；否则维持原 `AppDio`）。未改其他源、其他页面或共享依赖；未 `flutter clean`；未提交/推送 VeneraX 改动。
- 构建：`flutter analyze` 通过；Android arm64-only release 构建成功（产物在 VeneraX 的 `build/app/outputs/flutter-apk/app-release.apk`；已覆盖安装到手机，最终手机运行 4.40.39 / versionCode 800520）；Windows release 构建成功，产物 76 个文件已覆盖到桌面快捷方式实际目标 `G:\code\venera\VeneraX-win-smooth\`，dist 包 `G:\code\venera\dist\VeneraX-4.40.39-win64.zip` 已校验。桌面运行时版本用 `(Get-Process venera).FileVersion` 核对为 `4.40.39+80052`。
- 源仓库 `G:\code\venera\venera-configs`：1.0.3 的 `mynos.js`、`verified/mynos.js`、`venera_comic_source/mynos.js` 三份 SHA256 相同 `2b80459b…f2440e`；根/verified/镜像三份 `index.json` 的 `mynos.version` 均为 `1.0.3`（描述已去除推荐频道）。`venera_comic_source/` 是此前就未跟踪的完整镜像，仍保持未跟踪；本版本尚未 commit/push，等用户明确要求再推送。学习/诊断脚本、截图、构建日志都在 `G:\code\venera\venera-configs\docs\learning\` 或 `G:\code\VeneraX-build\tmp\mynos-verify\` / `G:\code\cola\rea-work\`，不进入订阅索引。
- 收尾：手机与桌面 `appdata.json` 的 `settings.verboseNetworkLog` 均恢复为 `false`（仅改这一项，保留测试期间产生的历史/书签）；手机 `/data/local/tmp` 中本任务创建的 mynos 探针、抓包脚本、appdata 调试副本与临时 frida-server 已删除，桌面 `%TEMP%` 中本任务探针已清理，`adb forward` 已移除；C 盘可用 42.7 GB（>30 GB）；未主动 commit/push。

### 12.8 对齐官方筛选并接入排行榜（1.0.4，2026-12-25 晚）

#### (1) 先实测官方 App，再改源的选项

- 在已安装官方喵诺斯 APK 的 vivo 新机（ADB 序列号 `10AF9X0ASE005DF`）用 ADB 输入和 UIAutomator XML 实测「漫库」筛选。关键教训：不要先上滑列表再读控件；上滑后筛选头会折叠，XML 里只剩已选摘要，容易误以为排序项缺失。保持面板展开、逐题点选，记录每项真实选中状态和可用排序。
- 逐个检查全部 20 个题材（全部 + 19 类）：官方 UI 的排序始终只有「上线日期」「评分最高」，没有「最近更新」。因此源从原来的三种排序收敛到 `debut` / `score`，默认改为 `debut`；旧设置中的 `update` 或旧显示名由 `explore.load` 兜底为 `debut`。书库后端本身仍可能有 `update` 路径，但官方 UI 没把它作为可选项，在线源也不应额外给用户提供。
- 复现脚本和实测输出归档在 `docs/learning/evidence/rankings_0104/probe_official_sorts.py` 与 `official_sorts_v2.txt`。脚本是当时设备的 adb 坐标操作，仅用于复现取证，不是源运行依赖。

#### (2) 排行榜接口结构

- 榜单元数据：`GET /api/rank/pages.bc` → 综合 / 女生 / 男生三组；`GET /api/rank/page/{groupId}.bc` → 每组的榜名与榜单 id。全部 16 个榜单的原始返回已放在 `docs/learning/evidence/rankings_0104/`，文件名是榜 id。
- 榜单内容：`GET /api/rank/items/{rankId}.bc` → 解信封后 `data` 直接是条目数组。注意它**不是**书库列表的 `its`，条目的 `id` 也不是漫画详情 id。映射封面、作者、简介等时，漫画 id 必须取 `relationId`；`title` 字段是介绍语，漫画名用 `name`。
- 接入：`MYNOS_RANK_GROUPS` 存分组和 16 个榜；三个 part 的 category label 形如 `综合·人气榜`，param 为 `rank:<rankId>`，保证全局唯一。`categoryComics.load` 先识别 `rank:` 分支；`rankResult` 映射 `relationId`，返回 `maxPage: 1`；这些榜页不显示书库筛选控件。
- 榜单没有分页参数，一次返回整榜；源没有伪造分页，也没有把失败的旧首页推荐 id 当榜单数据。

#### (3) 验证证据与边界

- `source_lint.mjs mynos.js` PASS，0 error、0 warning；版本 1.0.4。
- 升级收尾前初次全量自测失败边界：`章节图片 onImageLoad → 下载 → AES 解密`，桌面走默认分流直连当前图片 URL 返回 `HTTP 403 x-error-info=auth_remote`。当时 74 PASS / 1 FAIL；封面签名下载与解密正常，榜单改动未受影响。真正的网络根因及桌面修复见 12.9。修复路由后再次自测，CDN 返回 200；解密得到 `ffd8ffe0…` 的 JFIF/JPEG（扩展名仍是 `.webp`），原测试只接受 RIFF/WEBP 而误报。已改为验收 JPEG（SOI+EOI）、WEBP、PNG 真实文件魔数，最终 **75 PASS / 0 FAIL**，并留存解码 273326 字节的日志。不要将断言修正说成源算法改动：源没变，Windows 阅读器也已显示真实图片。
- 三个源副本字节一致（根、`verified/`、`venera_comic_source/`），大小 46813 字节，SHA-256 `4bfc3e3bd002331cf6042d7bfac20b0cd49b39ae55e900d201fa64f7eb0db768`；三份 `index.json` 的 `mynos.version` 都是 1.0.4。自动验证 75/75 通过，并完成 Windows 桌面 VeneraX 阅读器截图验收；新版源的 vivo 新机 UI 实点验证未进行。未提交、未推送；根 raw URL 仍是 main，线上要拿到 1.0.4 需要后续用户明确同意推送。

### 12.9 Windows 桌面 MyNows 章节图 403：从探针假象到真实取图闭环（2026-12-25 夜）

#### (1) 现象与最初误判

- 用户指示后续以 Windows 桌面版为主，不再折腾未 root 手机。桌面 `G:\code\venera\VeneraX-win-smooth\venera.exe` 能打开源详情、章节列表，却反复在加载漫画页时失败；旧日志与自测均见图片 CDN `iconfont.cdn.bcebos.com` 返回 403。
- 第一轮把问题归到 Node/Windows 传输层并不可靠。修正比较基准后，同一真实 URL、同一分钟、同一份正确请求头，Node 默认直连仍 403，经 `http://127.0.0.1:7897` 则 200（417952 字节）。`mynos_image_probe.mjs` 之前硬编码浏览器 UA，导致临时选其他节点也全报 403；改成源实际使用的 `ps="319878e4fd6c1871ac48d08f419b2a5d"` 后，经多个 Clash 节点都返回 200。**先给探针已知正例，再相信它的全零/全败。**
- 用手机成功请求日志的 `jct/js/sig/ts` 做固定向量：手机 `jct` 解出的 `ps` 与 Node 相同；Native 签名、`sign2(encodedPath+js+TID+APP_ID+ts)` 与真实 `sig` 逐字节吻合。没有证据表明源签名错误；不要通过关闭证书校验或换随机用户身份掩盖传输分流问题。

#### (2) 根因：规则模式下 CDN 被 GeoIP 分到 DIRECT

- 桌面 VeneraX 系统代理指向 Clash；Clash 运行模式是 `rule`。`iconfont.cdn.bcebos.com` 的国内解析命中下游 `GeoIP,CN,DIRECT`，于是连接绕过可用出口直连 CDN；CDN 对该直连链路返回 `auth_remote` 403。移动 5G 出口与桌面所选非直连出口都能 200。
- 用 Clash Verge 的本地 API named pipe 读取规则、临时切换测试，最后恢复原 `mode=rule` 与 `GLOBAL=DIRECT`；复现脚本 `docs/learning/clash_node_image_probe.ps1`。中文节点名与 Unicode 请求须注意 JSON 编码，API 请求体为无 BOM UTF-8。
- 持久修复写进用户的 Clash 配置：在规则增强 `...\profiles\rqK9aKl6rNVZ.yaml` 的 `prepend` 与活动 runtime `...\clash-verge.yaml` 的 `rules` 顶部加入 `DOMAIN-SUFFIX,iconfont.cdn.bcebos.com,nanoPort`，让该 CDN 子域走已验证可用的 `nanoPort` 代理组，其他网站保持原规则。修改前各留了带时间戳 `.mynos-before-20261225-2135.bak` 备份；通过本地 API `PUT /configs?force=true` 重载生效。不要把订阅 token、节点 URI、节点密码写进学习文档或仓库。

#### (3) 实装闭环与可复现证据

- 路由生效后，正常 `rule` 模式 Node 真实探测：HTTP 200、417952 字节、无错误；`dart:io` 复现同样 200。正常代理环境下运行全量 `mynos_selftest.mjs`：75 PASS / 0 FAIL；章节图下载 273328 字节 → AES 解密 273326 字节，JPEG 以 `ffd8…ffd9` 完整收发。日志归档 `docs/learning/evidence/rankings_0104/windows/selftest_after_proxy_rule.log`。
- 不只测探针：在已部署、带 `dart:io` 图片分支的 Windows VeneraX 打开 MyNows《Somebody Stop the Pope》第 1 章，真实阅读器成功显示并缓存 AES 解密后的漫画页。截图为 `docs/learning/evidence/rankings_0104/windows/desktop_reader_check3.png`。捕获窗口真画面的辅助脚本是同目录 `capture_venera.ps1`；CUA 的 `getScreenshot` 多次报 `WINDOW_CHANGED`，但 AX 操作有效，用 PrintWindow 独立取证。
- 为减少日志重复打印，诊断时临时将 `appdata.json` 的 `verboseNetworkLog` 设 true；实测期间该段日志 CDN GET 16、200 16、非 200 0、失败关键词 0。验收后停止该调试进程，恢复 `verboseNetworkLog=false`、`proxy=system`，重启 PID 24348；重启后首页正常，历史进度仍在（`windows/desktop_after_fix_restart.png`），未删除源、缓存、历史或配置。临时调试项没有成为正式行为。
- 重启后的非调试日志可能另有 GitHub Release 自动检查的 `403 API rate limit exceeded`；它属于 GitHub 未认证请求限流，不是 MyNows 图片 CDN 请求，也不是本次修复回归。判断修复应以 CDN URL、响应时间、解码字节与阅读器画面交叉验证，不能简单对整份日志搜 `403`。
- 学习资料与探针都在本仓库 `docs/learning/`，仓库外只改了用户自己的 Clash 路由和 VeneraX 的临时日志状态；Clash 备份保留在原配置目录。此次没有修改 `mynos.js` 版本或内容，没有提交/推送。Windows 部署 exe 是此前带 `dart:io` 分支的构建；源码仓库里的未提交改动如实保留，不能把它说成上游官方版。

### 12.10 关闭 Clash 对照实测：桌面对 MyNows 的出口依赖（2026-12-25 夜）

- 用户主动完全退出 Clash 后验证。`clash-verge`、`verge-mihomo` 均消失，本地 `7897` 无监听，系统 `ProxyEnable=0`。VeneraX 重试失败；这次失败**不是图片解密或 CDN 单点问题**，而是源的数据接口先返回 403。日志明确记录 `api.pttdak.com` 与 `api.hotedge.org` 的 `/api/library/list/...` 均返回 HTTP 403，源抛 `喵诺斯接口请求失败: HTTP 403`。
- 无代理对照：`api.pttdak.com` 解析到 Cloudflare A 记录（104.21.57.238、172.67.151.211），本机直接 HTTPS 请求返回 Cloudflare 403（CF-RAY 为 LAX）；备用 `api.hotedge.org` 直连也是 403。普通直连出口到第三方测试地址也被 reset。本机默认 WLAN 网关为 192.168.101.1；这些证据只说明当前桌面网络的直达出口不可用，不推断所有网络都必然失败（此前 vivo 官方 APK 用移动 5G 可正常）。
- 恢复 Clash Verge 后，本地代理监听及系统代理自动恢复；复核运行时规则仍含 `iconfont.cdn.bcebos.com -> nanoPort`。与浏览器 UA 的普通 curl 403 不同，带源真实签名头的 `mynos_image_probe.mjs` 立即返回 HTTP 200 / 417952 字节；轻量签名 API 探针 `GET /api/rank/pages.bc` 解密成功 `s=1, groups=3, host=api.pttdak.com`，结果归档 `docs/learning/evidence/rankings_0104/windows/api_after_clash_reopen.json`。
- 重新启动的 VeneraX 打开历史中的 MyNows《Somebody Stop the Pope》，进入 Chapter 1 并显示真实漫画页；截图 `docs/learning/evidence/rankings_0104/windows/desktop_after_clash_reopen_reader.png`。注意当次页面来自磁盘缓存是合理的：ReaderIO 日志写 `source=disk ... readMs=1 bytes=237280`，这只能证明应用/缓存可读，不能单独当作新网络下载的证据；新网络证据是上一条独立签名探针。要测冷缓存仍须用未看过的章节/清单一本测试数据。
- **重要边界**：12.9 修复的是「Clash 开着时 CDN 分流错误」；它没有让 VeneraX 脱离外部出口。桌面日常使用 MyNows 需保持可用的 Clash/其他代理环境。若目标是关掉 Clash 也能运行，必须在网络层取得不返回 403 的直达出口，或在用户知情下设计独立于 Clash 的可用出口；源只负责协议和签名，不能把上游对整条网络返回的 403 变成 200。此次未修改 `mynos.js`，未提交/推送。

### 12.11 同 Wi-Fi 复测：撤回“手机蜂窝/电脑宽带出口不同”的推断，代理稳定性也不成立（2026-12-25 21:59）

- 用户指出手机和电脑使用同一个 Wi-Fi。实测桌面 WLAN 与 vivo 新机均为 SSID `666_5G`、相同 BSSID，地址分别 `192.168.101.4/24`、`192.168.101.36/24`；手机 `dumpsys connectivity` 的活跃默认网络是 `WIFI CONNECTED ... VALIDATED`。虽然移动数据开关开着，不能据此把先前官方 App 可用归为「手机走蜂窝」。此前把两设备归入不同出口的判断撤回。
- 随后用户报告手机喵诺斯也不可用；重新前台启动官方包后，首页可能展示预取/缓存，但点「漫库」并执行 `uiautomator dump` 得到「漫库没打开／网络好像不太稳定，检查一下再试试／重新加载」。所以至少该页无法证明手机出口对上游可用；不能拿缓存首页当实时成功。
- Clash 进程、7897 监听、Windows 系统代理和运行节点均存在时，21:58:38 的签名 `GET /api/rank/pages.bc` 仍取得 `s=1` 与三组；21:58:50 左右 `mynos_image_probe.mjs` 能读更新列表并选到新章，但随后新章节接口在 `api.hotedge.org` 返回 HTTP 403；VeneraX 同分钟日志记录多张 `iconfont.cdn.bcebos.com` 图片 403。用户也报告“开了 Clash 也是 403 了”。因此早先“Clash 开着稳定 200、75/75”是历史时刻的结果，不是当前保证。
- 当前事实是上游不同接口、不同出口与不同时刻表现不一致，且同网络的官方 App 也失败；没有证据把最新 403 归到 VeneraX 解密、源签名或单一 Clash 规则。保留已验证的代理配置与源版本，但最新状态应表述为“曾可用、当前仍受上游/出口限制，待恢复后复测”。官方恢复后先在同一桌面网络关闭代理测签名 API 与真实章节图片；只有两类都 200 且 VeneraX 冷章节成功，才可移除此版本对 Clash 的运行依赖。

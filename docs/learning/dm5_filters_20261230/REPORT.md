# 动漫屋 DM5 v7.1.0：筛选、排序与交付

日期：2026-12-30（Asia/Shanghai）

## 交付结果

- 正式源已从 7.0.3 升级到 **7.1.0**。发现页和分类页都改用官方 `dm5.ashx` 的多条件列表接口。
- `verified/dm5.js`、`venera_comic_source/dm5.js` 和本机 VeneraX 已安装的 `dm5.js` 内容一致。
- SHA-256：`54d176a2e9371cf9d07727ad73c6d8d68496d45cc9bb5772e36f4d39740725bd`。
- `verified/index.json`、`venera_comic_source/index.json` 的 DM5 版本均为 `7.1.0`。没有提交或推送 Git。

## 筛选项

共 7 组、75 个选项。除两个“全部”哨兵外，值直接使用接口参数。

| 分组 | 接口参数 | 选项（值=显示名） |
|---|---|---|
| 排序 | `sort` | `10`=人气最旺（默认）、`2`=最近更新、`18`=最新上架 |
| 题材 | `tagid` | `0`=全部；热血 31、恋爱 26、校园 1、冒险 2、后宫 8、科幻 25、战争 12、悬疑 17、推理 33、搞笑 37、奇幻 14、魔法 15、神鬼 20、历史 4、同人 30、运动 34、绅士 36、机甲 40 |
| 地区 | `areaid` | `0`=全部、港台 35、日韩 36、大陆 37、欧美 52 |
| 受众 | `usergroup` | `0`=全部、少年向 1、少女向 2、青年向 3 |
| 状态 | `status` | `0`=全部、连载中 1、已完结 2 |
| 付费 | `pay` | `all`=全部（提交为 `-1`）、免费 0、付费 1、VIP免费 2 |
| 首字母 | `char` | `all`=全部（提交为 `""`）、A–Z、0–9 |

发现页使用 `multiPageComicList` + `optionList`，调用 `load(page, options, filters)`；同时兼容按分组名对象、按可见组顺序的数组、旧版保存的 key。缺省或未知值回退到首项，所有组首项都是默认值。

分类页保留题材、地区、受众、状态 4 个固定入口，共 31 项（含“全部”）。`categoryComics.optionList` 每组有 `label`、`type: "select"`、`default`、`options` 和正确的 `showWhen`：进入某个固定分类时隐藏已固定的维度，其余条件继续可用；固定维度不会被后续选项覆盖。排序、付费、首字母在分类页也始终可用。

## 请求与分页

- `POST {baseUrl}/dm5.ashx?d=<timestamp>&r=<nonce>`，表单 `Content-Type: application/x-www-form-urlencoded`，带站点要求的 UA、Referer、`X-Requested-With`。
- 列表字段：`action=getclasscomics`、`pagesize=200`、`pageindex`、`tagid`、`areaid`、`status`、`usergroup`、`pay`、`char`、`sort`、`iscopyright=0`。
- 每页 200 条是接口实测上限。接口的 `Count` 在 10000 封顶，不能直接用它算全部列表的页数。
- 源内先判断 `Count < 10000` 可直接得总页数；封顶时从第 50 页起探测真实末页，再在相邻区间二分，按最后一页的非空条数还原实际总数，`maxPage = ceil(total / 200)`，至少为 1。总数按筛选条件缓存 30 分钟，排序和翻页复用缓存。
- 列表映射沿用既有逻辑：优先 `UrlKey`，封面优先 `ShowPicUrlB`，回退 `ShowConver`；其余搜索、详情、章节、图片逻辑未改。

## 真接口验证

脚本：`verify.mjs`。直接由 Node 加载真实正式源，经 `Network.post` 无代理访问线上接口，不经过模拟数据。

2026-12-30 16:32 复跑结果：**340 项检查，0 失败，143 次真实请求**。

- 结构：发现页 7 组、分类页 7 个字符串选项组，所有组首项/默认值一致；75 个选项全部用真接口跑过并返回有效列表。
- 排序：默认人气第 1 页 200 条；改成最近更新、最新上架后首项顺序确实变化，且复用同一总数。
- 组合筛选：`tagid=31&areaid=36&usergroup=1&status=1&pay=0&char=H&sort=2` 实际返回 23 条，`maxPage=1`。
- 封顶总数实测：全部 42847 条 / 215 页；日韩 35911 / 180；少年向 17809 / 90；连载中 18388 / 92；免费 41705 / 209。
- 边界：全部列表第 215 页有 47 条，与还原总数一致；第 216 页返回空列表且 `maxPage` 仍为 215。
- 分类入口：全部 7 组可见；热血隐藏题材；日韩隐藏地区；少年向隐藏受众；连载中隐藏状态。31 个入口的可见组、固定条件和实际请求均已检查。

原始证据：

- `evidence/source-verification.json`：最终逐项检查摘要。
- `evidence/source-option-matrix.json`：75 个选项的真实响应摘要。
- `evidence/source-verification.log`：本轮完整日志。

验证覆盖源代码和真实接口，不替代用户在本机 VeneraX 界面上的目视与交互验收。

## 本机测试部署

- 部署前备份旧版 7.0.3：`backup/dm5.installed-7.0.3.js`（旧 SHA-256 `7dee44268278d65e2dd42b886edf3473cfc09bbfbc713ed1348dca39e25ff5dc`）。
- 仅关闭并重新启动 `G:\code\venera\VeneraX-win-smooth\venera.exe`，未改应用数据、登录态或设置。
- 新进程 PID `24860`，窗口标题 `VeneraX`，启动于 16:32:55；启动后复核已安装文件 SHA-256 与正式源一致。
- 测试入口：重启后的 VeneraX → 动漫屋发现页/分类页，查看筛选与排序并翻页。

## 7.1.1 回归补记

- 随后发布的 **7.1.1** 在保留全部筛选、排序与分页逻辑的基础上，补充了官方下架漫画/章节的明确错误提示；详见 `../dm5_chapters_20261230/REPORT.md`。
- 2026-12-30 16:39 对 7.1.1 重新运行本目录 `verify.mjs`：**340 项检查，0 失败，143 次真实请求**；完整日志 `verification-7.1.1.log`，逐项摘要 `evidence/source-verification.json`。
- 7.1.1 正式源 SHA-256：`94BE753B694998DCDC7BDF4D0B3C55258E43D1E6C2A04422F2572BEB1D147520`。

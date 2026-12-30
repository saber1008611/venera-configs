# DM5 部分漫画没有章节：取证与 7.1.1 修复

日期：2026-12-30

## 结论

《海贼王》《一拳超人》等条目是被**动漫屋官方撤下在线阅读**，不是 7.1.0 的筛选/排序升级造成，也不是章节选择器失效。官方列表接口仍保留这些书的旧封面、旧简介和“最新章节”字段，但详情页、甚至最后一章的直链，都只返回“动漫屋已不再提供……在线阅读”，没有章节列表或图片数据。

因此 DM5 源里无法凭网页接口恢复这些章节；7.1.1 改为明确提示官方下架，不再显示成空章节或“未找到章节图片”。

## 原始取证

证据目录：`docs/learning/dm5_chapters_20261230/evidence/`

| 对象 | 结果 |
| --- | --- |
| 海贼王移动详情 `m.dm5.com/manhua-haizeiwang-onepiece` | HTTP 200，无 `.detail-list-select` 章节容器；下架提示位于 HTML 注释中 |
| 一拳超人移动详情 `m.dm5.com/manhua-yiquanchaoren` | HTTP 200，无章节容器；移动模板同样保留注释态下架提示 |
| 海贼王桌面详情 `www.dm5.com/manhua-haizeiwang-onepiece/` | 页面明确显示“动漫屋已不再提供<b>海贼王漫画</b>的在线阅读” |
| 一拳超人桌面详情 `www.dm5.com/manhua-yiquanchaoren/` | 页面明确显示“动漫屋已不再提供<b>一拳超人漫画</b>的在线阅读” |
| 海贼王列表接口条目 ID 432 | 仍在人气列表；`LastPartUrl=m1874082`、显示“第1203话 英雄们的脚步声”、更新时间为“前天 08:59更新”，是残留目录信息 |
| 一拳超人列表接口条目 ID 10684 | `LastPartUrl=m1873338`、显示“单行本第38卷 ”、“12月26号 更新”，同样不是可读章节 |
| 海贼王末章直链 `m.dm5.com/m1874082/` | HTTP 200 标题看似正常，但正文只有“不再提供在线阅读”，没有 `DM5_MID/DM5_CID` 或图片加载标记 |
| 一拳超人末卷直链 `m.dm5.com/m1873338/` | 同上，仅下架提示，无图片数据 |
| 正常对照《坂本 DAYS》移动详情 | 有 `.detail-list-select` 章节容器；可正常加载详情 |
| 正常对照《坂本 DAYS》首章 `m1102826/` | 有 `DM5_MID`、`DM5_CID` 等正常章节加载标记 |

移动站点下架提示原文（在注释里）：`动漫屋已不再提供<b>海贼王漫画</b>的在线阅读。欢迎大家继续观看其他更多精彩漫画或使用全网搜索`。

`pagerdata.ashx` 的 `t=3,mid=...` 首章探测对海贼王、一拳超人和正常对照均返回空 body，不能作为恢复依据；页面模板也没有隐藏章节接口。官方列表的旧 `LastPartUrl` 只是失效索引。

## 7.1.1 修改

文件：`verified/dm5.js`（同步 `venera_comic_source/dm5.js`），版本 `7.1.1`。

1. 新增 `isUnavailable(html)`：直接检查原始 HTML 中“动漫屋已不再提供 … 在线阅读”的提示，兼容桌面正常节点和移动版 HTML 注释。
2. `comic.loadInfo`：识别到下架提示时抛出 `动漫屋已不再提供《海贼王》的在线阅读（官方下架）` 这类明确错误。
3. `comic.loadEp`：旧缓存/旧链接直达下架章节时抛出 `动漫屋已不再提供该章节的在线阅读（官方下架）`。
4. 正常漫画路径、7.1.0 的筛选/排序/分页逻辑未改。

## 验证

- `node --check verified/dm5.js`：通过。
- 专项脚本 `docs/learning/dm5_chapters_20261230/verify.mjs`：9/9 通过，5 次真实 HTTPS 请求；结果见 `verification-7.1.1.json`。覆盖海贼王、一拳超人详情及末章报错、正常《坂本 DAYS》详情、移动注释/桌面提示检测。
- 筛选回归 `docs/learning/dm5_filters_20261230/verify.mjs`：340 项通过、0 失败，143 次真实请求；日志 `verification-7.1.1.log`，证据 `evidence/source-verification.json`。
- 两个索引均已更新为 7.1.1，两个源文件 SHA256 一致：`94BE753B694998DCDC7BDF4D0B3C55258E43D1E6C2A04422F2572BEB1D147520`。

## 部署与回滚

- 旧 7.1.0 备份：`backup/dm5.7.1.0.js`，SHA256 `54D176A2E9371CF9D07727AD73C6D8D68496D45CC9BB5772E36F4D39740725BD`。
- 安装位置：`%APPDATA%\io.github.kyosee\venera\comic_source\dm5.js`。
- 已停止旧进程、复制 7.1.1、重启 VeneraX（新 PID 10300），安装文件哈希与仓库一致。未 commit/push。

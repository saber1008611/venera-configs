/**
 * 最小可运行骨架 —— Venera 漫画源结构演示（仅学习用，不要发布）
 *
 * 说明：
 *  - 一个漫画源就是一个 .js 文件，里面声明一个继承 ComicSource 的类。
 *  - VeneraX 解析时只取第一个 `class X extends ComicSource` 的类名并实例化它。
 *  - 所有函数都是「由 Venera 调用」的回调，返回值必须是约定的普通对象。
 *  - 本文件里的数据全是占位，跑不出真实内容；真实源必须接入真实站点并实测。
 *
 * 自检：
 *  node docs/learning/source_lint.mjs docs/learning/hello_source_skeleton.js
 */
class HelloSource extends ComicSource {
    // ── 必填元数据 ────────────────────────────────────────────────
    name = "示例源"
    key = "hello_example"          // 只允许字母、数字、下划线，发布后不要改
    version = "1.0.0"              // 每次改动发布都要递增，且与 index.json 一致
    minAppVersion = "1.6.0"        // 高于用户 App 版本时该源不会被加载
    url = ""                       // 更新地址；不确定时留空

    // 构造完成后约 50ms 由 Venera 调用一次；抛错只会记日志
    init() { }

    // ── 发现页 explore ────────────────────────────────────────────
    // type 只能是：multiPageComicList / singlePageWithMultiPart / multiPartPage / mixed
    explore = [
        {
            title: "推荐",
            type: "multiPageComicList",
            // 只有 multiPageComicList 会读取 optionList
            optionList: [
                { label: "排序", type: "select", options: ["default-默认", "new-最新"], default: "default" },
                { label: "分类（可多选）", type: "multi-select", options: ["all-全部", "hot-热门"], default: ["all"] },
                { label: "只看完结", type: "checkbox", default: false },
                { label: "关键字", type: "text", default: "" },
            ],
            // options: 按声明顺序的字符串数组（含 display-only 占位）
            // filters:  { label: 值 }，值编码见学习笔记第 6 节
            load: async (page, options, filters) => {
                return { comics: [], maxPage: 1 }
            },
        },
    ]

    // ── 分类页 category ───────────────────────────────────────────
    category = {
        title: "分类",
        parts: [
            {
                name: "全部",
                type: "fixed", // fixed / random / dynamic
                categories: [{ label: "全部", target: "all" }],
            },
        ],
        enableRankingPage: false,
    }

    // ── 分类漫画列表 categoryComics ───────────────────────────────
    categoryComics = {
        // 每个分组必须有明确 label；showWhen / notShowWhen 里写的是「分类名」
        optionList: [
            { label: "排序", options: ["default-默认", "hot-最热"], default: "default", showWhen: ["全部"], notShowWhen: null },
        ],
        load: async (category, param, options, page) => {
            return { comics: [], maxPage: 1 }
        },
    }

    // ── 搜索 search ───────────────────────────────────────────────
    search = {
        // 实现 load 时 loadNext 会被忽略
        load: async (keyword, options, page) => {
            return { comics: [], maxPage: 1 }
        },
        optionList: [],
    }

    // ── 漫画详情与章节 comic ──────────────────────────────────────
    comic = {
        loadInfo: async (id) => {
            return {
                title: "",
                cover: "",
                description: "",
                tags: {},      // { 命名空间: [字符串...] }
                chapters: {},  // { 分组名: { 章节id: 章节名 } } 或 { 章节id: 章节名 }
            }
        },
        loadEp: async (comicId, epId) => {
            return { images: [] } // 必须是图片 URL 字符串数组
        },
        // 可返回 { headers, url, method, data, onResponse, modifyImage, onLoadFailed }
        onImageLoad: (imageKey, comicId, ep) => {
            return { headers: {} }
        },
        onThumbnailLoad: (imageKey, comicId) => {
            return { headers: {} }
        },
        // 返回 { page: "search", attributes: { keyword: tag } } 或 { page: "category", attributes: {...} }
        onClickTag: (namespace, tag) => {
            return { page: "search", attributes: { keyword: tag } }
        },
    }

    // ── 设置 settings（可选）──────────────────────────────────────
    // 在源里用 this.loadSetting("base_url") 读取
    settings = {
        base_url: { title: "线路", type: "input", validator: "^https?://.+$", default: "" },
        quality: {
            title: "画质",
            type: "select",
            options: [{ value: "hd", text: "高清" }, { value: "sd", text: "标清" }],
            default: "hd",
        },
        use_proxy: { title: "使用代理", type: "switch", default: false },
    }

    // ── 翻译 translation（可选）───────────────────────────────────
    translation = {
        "zh_CN": { "线路": "线路", "画质": "画质" },
        "zh_TW": {},
        "en": { "线路": "Host", "画质": "Quality" },
    }
}

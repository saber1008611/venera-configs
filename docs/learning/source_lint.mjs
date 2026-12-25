#!/usr/bin/env node
/**
 * source_lint.mjs —— Venera 漫画源「结构自检」脚本（学习用，不依赖任何第三方包）
 *
 * 它做什么：
 *   1. 用 Node 的 vm 加载仓库根目录的 _venera_.js 垫片和待检源文件（只做结构检查，
 *      不发任何网络请求；sendMessage 是桩，任何真实调用都会抛错）。
 *   2. 找到 `class X extends ComicSource`，实例化并检查元数据、explore / category /
 *      categoryComics / search / comic / settings 的形状是否与 VeneraX parser.dart 的
 *      解析规则一致，以及 optionList 的取值编码、默认值、showWhen 引用是否正确。
 *
 * 它不做什么：
 *   - 不请求真实站点，不验证接口返回、图片、分页是否真实可用（那需要真接口探针 + 实机）。
 *   - 不是 Venera 官方校验器；官方 CI 用 venera_cli `venera source validate <file>`。
 *
 * 用法：
 *   node docs/learning/source_lint.mjs <source.js> [more.js ...]
 *   全部通过退出码 0；有 E（错误）退出码 1；只有 W（警告）退出码 0。
 */

import fs from "node:fs";
import path from "node:path";
import vm from "node:vm";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(__dirname, "..", "..");
const RUNTIME_PATH = path.join(REPO_ROOT, "_venera_.js");

const isObj = (v) => typeof v === "object" && v !== null;
const isFn = (v) => typeof v === "function";
const isStr = (v) => typeof v === "string";
const isNonEmptyStr = (v) => isStr(v) && v.trim().length > 0;

const EXPLORE_TYPES = ["multiPageComicList", "singlePageWithMultiPart", "multiPartPage", "mixed"];
// 注：dropdown 是 SearchOptionWidget 支持的下拉单选样式（parser 按默认分支编码默认值，语义同 select）
const OPTION_TYPES = ["select", "dropdown", "multi-select", "checkbox", "tristate", "text", "sort", "header", "separator", "group"];
const SETTING_TYPES = ["input", "select", "switch", "callback"];

/** 校验 explore / search 的扁平 optionList（parser.dart 的 _parseOptionList） */
function checkFlatOptionList(list, where, ctx) {
    const { errors, warnings } = ctx;
    if (!Array.isArray(list)) {
        errors.push(`${where}: optionList 必须是数组`);
        return;
    }
    list.forEach((item, i) => {
        const at = `${where}[${i}]`;
        if (!isObj(item)) {
            errors.push(`${at}: 必须是对象`);
            return;
        }
        const type = item.type === undefined ? "select" : item.type;
        if (!OPTION_TYPES.includes(type)) {
            errors.push(`${at}: 未知 type "${type}"（可用：${OPTION_TYPES.join(" / ")}）`);
            return;
        }
        if (!isNonEmptyStr(item.label)) {
            warnings.push(`${at}: label 为空，筛选面板上会没有标题`);
        }
        if (type === "group") {
            const children = item.children ?? item.options;
            if (!Array.isArray(children)) {
                errors.push(`${at}: group 需要 children 或 options 数组`);
                return;
            }
            checkFlatOptionList(children, `${at}.children`, ctx);
            return;
        }
        if (type === "header" || type === "separator") return;

        if (item.showWhen !== undefined || item.notShowWhen !== undefined) {
            warnings.push(`${at}: showWhen / notShowWhen 只对 categoryComics.optionList 生效，explore/search 的 optionList 会忽略它们`);
        }

        // default: null 与缺省等价（parser 回退到第一个选项 / 默认值），不做错误处理
        if (item.default === undefined || item.default === null) return;

        const hasOptions = type === "select" || type === "dropdown" || type === "multi-select" || type === "sort";
        if (!hasOptions) {
            // checkbox / tristate / text
            if (type === "checkbox" && typeof item.default !== "boolean") {
                errors.push(`${at}: checkbox 的 default 必须是布尔值`);
            }
            if (type === "tristate" && ![-1, 0, 1].includes(item.default)) {
                errors.push(`${at}: tristate 的 default 必须是 -1 / 0 / 1`);
            }
            if (type === "text" && !isStr(item.default)) {
                errors.push(`${at}: text 的 default 必须是字符串`);
            }
            return;
        }

        const options = item.options;
        if (!Array.isArray(options) || options.length === 0) {
            errors.push(`${at}: type "${type}" 需要非空 options 数组`);
            return;
        }
        const keys = new Set();
        let indexed = 0;
        options.forEach((opt, j) => {
            const oat = `${at}.options[${j}]`;
            if (isStr(opt)) {
                if (opt.length === 0) {
                    errors.push(`${oat}: 选项字符串为空`);
                    return;
                }
                if (type === "sort" || !opt.includes("-")) {
                    keys.add(String(indexed++));
                    if (type !== "sort") {
                        warnings.push(`${oat}: "${opt}" 不含 "-"，会以声明序号 "${indexed - 1}" 作为 value，而不是 "${opt}"`);
                    }
                } else {
                    keys.add(opt.slice(0, opt.indexOf("-")));
                }
                return;
            }
            if (isObj(opt)) {
                const value = opt.value ?? opt.key;
                if (value === undefined || String(value).length === 0) {
                    errors.push(`${oat}: 对象选项缺少 value/key`);
                    return;
                }
                keys.add(String(value));
                return;
            }
            errors.push(`${oat}: 选项必须是 "value-显示文本" 字符串或 {value,text} 对象`);
        });
        if (keys.size === 0) {
            errors.push(`${at}: 没有任何有效选项值`);
            return;
        }

        if (type === "sort") {
            if (!(Number.isInteger(item.default) && item.default >= 0 && item.default < keys.size)) {
                errors.push(`${at}: sort 的 default 必须是 0..${keys.size - 1} 的整数（声明序号），实际是 ${JSON.stringify(item.default)}`);
            }
            if (item.defaultAsc !== undefined && typeof item.defaultAsc !== "boolean") {
                errors.push(`${at}: sort 的 defaultAsc 必须是布尔值`);
            }
            return;
        }

        if (type === "multi-select") {
            if (!Array.isArray(item.default)) {
                errors.push(`${at}: multi-select 的 default 必须是数组（原始值，不是 JSON 字符串）`);
                return;
            }
            for (const v of item.default) {
                if (!keys.has(String(v))) {
                    errors.push(`${at}: multi-select 的 default 元素 ${JSON.stringify(v)} 不在 options 的 value 里`);
                }
            }
            return;
        }
        // select
        if (!keys.has(String(item.default))) {
            errors.push(`${at}: select 的 default ${JSON.stringify(item.default)} 不在 options 的 value 里（可用：${[...keys].join(", ")}）`);
        }
    });
}

/** 校验 categoryComics.optionList（parser.dart 的 _loadCategoryComicsData：只认 "value-文本" 字符串） */
function checkCategoryOptionList(list, ctx, knownCategories) {
    const { errors, warnings } = ctx;
    if (!Array.isArray(list)) {
        errors.push("categoryComics.optionList: 必须是数组");
        return;
    }
    list.forEach((group, i) => {
        const at = `categoryComics.optionList[${i}]`;
        if (!isObj(group)) {
            errors.push(`${at}: 必须是对象`);
            return;
        }
        if (!isNonEmptyStr(group.label)) {
            // 引擎容忍（默认 ""，界面不显示标题），但仓库规范要求新源的每个分组有明确 label
            warnings.push(`${at}: 缺少明确 label（引擎容忍，仓库规范要求新源补齐）`);
        }
        if (!Array.isArray(group.options) || group.options.length === 0) {
            errors.push(`${at}: 需要非空 options 数组`);
        } else {
            group.options.forEach((opt, j) => {
                const oat = `${at}.options[${j}]`;
                if (!isStr(opt) || !opt.includes("-")) {
                    errors.push(`${oat}: 必须是 "value-显示文本" 形式的字符串（缺少 "-" 的会被引擎静默跳过）`);
                }
                // 注意："-全部" 这种空 value 是合法的，现有源用它表示「全部」的默认项。
            });
        }
        for (const key of ["showWhen", "notShowWhen"]) {
            if (group[key] === undefined || group[key] === null) continue;
            if (!Array.isArray(group[key])) {
                errors.push(`${at}.${key}: 必须是字符串数组（分类名）`);
                continue;
            }
            for (const name of group[key]) {
                if (!isStr(name)) {
                    errors.push(`${at}.${key}: 元素必须是字符串（分类名），实际是 ${JSON.stringify(name)}`);
                } else if (knownCategories && knownCategories.size > 0 && !knownCategories.has(name)) {
                    warnings.push(`${at}.${key}: "${name}" 不在 category.parts 的固定分类名里，可能永远不会显示/隐藏`);
                }
            }
        }
    });
}

/** 收集 category.parts 里能枚举出来的分类名（用于 showWhen 引用检查） */
function collectKnownCategories(category) {
    const names = new Set();
    if (!isObj(category) || !Array.isArray(category.parts)) return names;
    for (const part of category.parts) {
        if (!isObj(part) || !Array.isArray(part.categories)) continue;
        for (const c of part.categories) {
            if (isStr(c)) names.add(c);
            else if (isObj(c)) {
                if (isNonEmptyStr(c.label)) names.add(c.label);
                if (isNonEmptyStr(c.name)) names.add(c.name);
            }
        }
    }
    return names;
}

function lintOne(file) {
    const errors = [];
    const warnings = [];
    const info = [];
    const ctx = { errors, warnings, info };
    const abs = path.resolve(file);
    const label = path.basename(abs);

    let code;
    try {
        code = fs.readFileSync(abs, "utf8");
    } catch (e) {
        errors.push(`读取失败: ${e.message}`);
        return { label, errors, warnings, info };
    }

    // 1) 语法检查
    try {
        new vm.Script(code, { filename: abs });
    } catch (e) {
        errors.push(`语法错误: ${e.message}`);
        return { label, errors, warnings, info };
    }

    // 2) 在 vm 中加载垫片 + 源
    const sandbox = {
        // 不抛错的轻量桩：类字段初始化阶段可能用到随机数 / 区域 / 平台 / 延时（如 cxc.js）
        sendMessage: (msg) => {
            const method = msg && msg.method;
            if (method === "random") return msg.type === "int" ? msg.min : msg.min;
            if (method === "uuid") return "00000000-0000-0000-0000-000000000000";
            if (method === "getLocale") return "zh_CN";
            if (method === "getPlatform") return "windows";
            if (method === "delay") return Promise.resolve();
            if (method === "http") throw new Error("结构自检不发网络请求");
            return undefined;
        },
        appVersion: "1.6.0",
    };
    const context = vm.createContext(sandbox);
    try {
        const runtime = fs.readFileSync(RUNTIME_PATH, "utf8");
        vm.runInContext(runtime, context, { filename: "_venera_.js" });
    } catch (e) {
        errors.push(`加载 _venera_.js 失败: ${e.message}`);
        return { label, errors, warnings, info };
    }
    try {
        vm.runInContext(code, context, { filename: abs });
    } catch (e) {
        errors.push(`源文件顶层执行失败: ${e.message}`);
        return { label, errors, warnings, info };
    }

    // 只认「行首（可有缩进/export）」的类声明：JSDoc 注释里的示例（" *  - class X extends ComicSource"）不会命中。
    // 不要用正则剥块注释——请求头字符串里的 "*/*" 会被误当成注释开头（noymanga.js / webtoons_zh_hant.js 曾因此漏检）。
    const m = code.match(/^[ \t]*(?:export\s+)?class\s+([A-Za-z_$][\w$]*)\s+extends\s+ComicSource\b/m);
    if (!m) {
        errors.push("找不到 `class X extends ComicSource` 声明");
        return { label, errors, warnings, info };
    }
    const className = m[1];
    info.push(`类名: ${className}`);

    let src;
    try {
        src = vm.runInContext(`new ${className}()`, context);
    } catch (e) {
        errors.push(`实例化 ${className} 失败: ${e.message}`);
        return { label, errors, warnings, info };
    }

    // 3) 元数据
    if (!isNonEmptyStr(src.name)) errors.push("name 缺失或为空");
    if (!isNonEmptyStr(src.key)) errors.push("key 缺失或为空");
    else if (!/^[a-zA-Z0-9_]+$/.test(src.key)) errors.push(`key "${src.key}" 含非法字符（只允许字母、数字、下划线）`);
    if (!isStr(src.version) || !/^\d+\.\d+\.\d+$/.test(src.version)) {
        errors.push(`version "${src.version}" 不是 X.Y.Z 形式`);
    }
    if (!isStr(src.minAppVersion) || !/^\d+(\.\d+){1,2}$/.test(src.minAppVersion)) {
        errors.push(`minAppVersion "${src.minAppVersion}" 不是合法的版本号`);
    }
    if (src.url !== undefined && !isStr(src.url)) errors.push("url 必须是字符串");
    if (isStr(src.url) && src.url.length === 0) warnings.push("url 为空（解析器允许；发布仓库 README 把它描述为更新地址）");
    if (src.init !== undefined && !isFn(src.init)) errors.push("init 存在时必须是函数");
    info.push(`元数据: name=${JSON.stringify(src.name)} key=${JSON.stringify(src.key)} version=${JSON.stringify(src.version)} minAppVersion=${JSON.stringify(src.minAppVersion)}`);

    // 4) explore
    if (!Array.isArray(src.explore) || src.explore.length === 0) {
        warnings.push("没有 explore 发现页（引擎允许缺失，但仓库规范要求发现页可用）");
    } else {
        src.explore.forEach((page, i) => {
            const at = `explore[${i}]`;
            if (!isObj(page)) {
                errors.push(`${at}: 必须是对象`);
                return;
            }
            if (!isNonEmptyStr(page.title)) warnings.push(`${at}: 缺少 title`);
            if (!EXPLORE_TYPES.includes(page.type)) {
                errors.push(`${at}: 未知 type "${page.type}"（可用：${EXPLORE_TYPES.join(" / ")}）`);
                return;
            }
            if (page.type === "multiPageComicList") {
                if (!isFn(page.load) && !isFn(page.loadNext)) errors.push(`${at}: multiPageComicList 需要 load 或 loadNext 函数`);
                if (page.optionList !== undefined) checkFlatOptionList(page.optionList, `${at}.optionList`, ctx);
            } else if (page.type === "singlePageWithMultiPart") {
                if (!isFn(page.load)) errors.push(`${at}: singlePageWithMultiPart 需要 load 函数`);
                if (page.optionList !== undefined) warnings.push(`${at}: 只有 multiPageComicList 会读取 optionList，当前 type 的 optionList 会被忽略`);
            } else if (page.type === "multiPartPage") {
                if (!isFn(page.load)) errors.push(`${at}: multiPartPage 需要 load 函数`);
                if (page.optionList !== undefined) warnings.push(`${at}: 只有 multiPageComicList 会读取 optionList，当前 type 的 optionList 会被忽略`);
            } else if (page.type === "mixed") {
                if (!isFn(page.load)) errors.push(`${at}: mixed 需要 load 函数`);
                if (page.optionList !== undefined) warnings.push(`${at}: 只有 multiPageComicList 会读取 optionList，当前 type 的 optionList 会被忽略`);
            }
        });
    }

    // 5) category
    let knownCategories = new Set();
    if (src.category !== undefined) {
        if (!isObj(src.category)) {
            errors.push("category: 必须是对象");
        } else {
            if (!Array.isArray(src.category.parts)) {
                errors.push("category.parts: 必须是数组");
            } else {
                src.category.parts.forEach((part, i) => {
                    const at = `category.parts[${i}]`;
                    if (!isObj(part)) {
                        errors.push(`${at}: 必须是对象`);
                        return;
                    }
                    if (!isNonEmptyStr(part.name)) warnings.push(`${at}: 缺少 name`);
                    if (!["fixed", "random", "dynamic"].includes(part.type)) {
                        errors.push(`${at}: type 必须是 fixed / random / dynamic，实际是 ${JSON.stringify(part.type)}`);
                        return;
                    }
                    if (part.type === "fixed") {
                        if (!Array.isArray(part.categories) || part.categories.length === 0) {
                            errors.push(`${at}: fixed 需要非空 categories`);
                        }
                    } else if (part.type === "random") {
                        if (!isFn(part.loader) && !Array.isArray(part.categories)) {
                            errors.push(`${at}: random 需要 loader（或旧格式 categories）`);
                        }
                        if (part.randomNumber !== undefined && !(Number.isInteger(part.randomNumber) && part.randomNumber > 0)) {
                            errors.push(`${at}: randomNumber 必须是正整数`);
                        }
                    } else if (part.type === "dynamic") {
                        if (!isFn(part.loader)) errors.push(`${at}: dynamic 需要 loader 函数`);
                    }
                });
                knownCategories = collectKnownCategories(src.category);
                info.push(`分类名(${knownCategories.size}): ${[...knownCategories].slice(0, 12).join(", ")}${knownCategories.size > 12 ? " …" : ""}`);
            }
        }
    }

    // 6) categoryComics
    if (src.categoryComics !== undefined) {
        const cc = src.categoryComics;
        if (!isObj(cc)) {
            errors.push("categoryComics: 必须是对象");
        } else {
            if (!isFn(cc.load)) errors.push("categoryComics.load: 必须是函数 (category, param, options, page) => {comics, maxPage}");
            if (cc.optionList !== undefined) {
                checkCategoryOptionList(cc.optionList, ctx, knownCategories);
            } else if (cc.optionLoader !== undefined && !isFn(cc.optionLoader)) {
                errors.push("categoryComics.optionLoader: 必须是函数 (category, param) => [{label, options}]");
            }
            if (cc.ranking !== undefined) {
                if (!isObj(cc.ranking)) errors.push("categoryComics.ranking: 必须是对象");
                else {
                    if (!Array.isArray(cc.ranking.options) || cc.ranking.options.length === 0) {
                        errors.push("categoryComics.ranking.options: 需要非空 \"value-文本\" 数组");
                    }
                    if (!isFn(cc.ranking.load) && !isFn(cc.ranking.loadWithNext)) {
                        errors.push("categoryComics.ranking: 需要 load 或 loadWithNext");
                    }
                }
            }
        }
    } else {
        warnings.push("没有 categoryComics（分类漫画列表不可用）");
    }

    // 7) search
    if (src.search === undefined) {
        warnings.push("没有 search（搜索不可用）");
    } else if (!isObj(src.search)) {
        errors.push("search: 必须是对象");
    } else {
        if (!isFn(src.search.load) && !isFn(src.search.loadNext)) {
            errors.push("search: 需要 load(keyword, options, page) 或 loadNext(keyword, options, next)");
        }
        if (src.search.optionList !== undefined) checkFlatOptionList(src.search.optionList, "search.optionList", ctx);
    }

    // 8) comic
    if (src.comic === undefined) {
        warnings.push("没有 comic（详情与章节不可用）");
    } else if (!isObj(src.comic)) {
        errors.push("comic: 必须是对象");
    } else {
        if (!isFn(src.comic.loadInfo)) errors.push("comic.loadInfo: 必须是函数 (id) => ComicDetails 形状的对象");
        if (!isFn(src.comic.loadEp)) errors.push("comic.loadEp: 必须是函数 (comicId, epId) => {images: string[]}");
        for (const key of ["onImageLoad", "onThumbnailLoad", "onClickTag", "loadComments", "sendComment", "loadChapterComments", "sendChapterComment", "likeComic", "likeComment", "voteComment", "loadThumbnails", "onThumbnailLoad", "starRating", "onTagSuggestionSelected"]) {
            if (src.comic[key] !== undefined && !isFn(src.comic[key])) errors.push(`comic.${key}: 必须是函数`);
        }
    }

    // 9) settings
    if (src.settings !== undefined) {
        if (!isObj(src.settings)) {
            errors.push("settings: 必须是对象");
        } else {
            for (const [k, v] of Object.entries(src.settings)) {
                const at = `settings.${k}`;
                if (!isObj(v)) {
                    errors.push(`${at}: 必须是对象`);
                    continue;
                }
                if (!SETTING_TYPES.includes(v.type)) {
                    errors.push(`${at}: 未知 type "${v.type}"（可用：${SETTING_TYPES.join(" / ")}）`);
                    continue;
                }
                if (v.type === "select") {
                    if (!Array.isArray(v.options) || v.options.length === 0) {
                        errors.push(`${at}: select 需要非空 options`);
                    } else {
                        const vals = v.options.map((o) => (isObj(o) ? String(o.value) : String(o)));
                        if (v.default !== undefined && !vals.includes(String(v.default))) {
                            errors.push(`${at}: select 的 default ${JSON.stringify(v.default)} 不在 options 的 value 里`);
                        }
                    }
                } else if (v.type === "switch") {
                    if (v.default !== undefined && typeof v.default !== "boolean") errors.push(`${at}: switch 的 default 必须是布尔值`);
                } else if (v.type === "input") {
                    if (v.default !== undefined && !isStr(v.default)) errors.push(`${at}: input 的 default 必须是字符串`);
                } else if (v.type === "callback") {
                    if (!isFn(v.callback)) errors.push(`${at}: callback 需要 callback 函数`);
                }
            }
        }
    }

    // 10) account（如有）
    if (src.account !== undefined) {
        if (!isObj(src.account)) errors.push("account: 必须是对象");
        else {
            const hasLogin = isFn(src.account.login) || isObj(src.account.loginWithWebview) || isObj(src.account.loginWithCookies);
            if (!hasLogin) errors.push("account: 需要 login / loginWithWebview / loginWithCookies 之一");
            if (isObj(src.account.login) && !isFn(src.account.login)) errors.push("account.login: 必须是函数 (account, password)");
        }
    }

    // 11) favorites（如有）
    if (src.favorites !== undefined) {
        if (!isObj(src.favorites)) errors.push("favorites: 必须是对象");
        else if (!isFn(src.favorites.addOrDelFavorite)) errors.push("favorites.addOrDelFavorite: 必须是函数");
    }

    return { label, errors, warnings, info };
}

function main() {
    const files = process.argv.slice(2).filter((a) => !a.startsWith("--"));
    if (files.length === 0) {
        console.error("用法: node docs/learning/source_lint.mjs <source.js> [more.js ...]");
        process.exit(2);
    }
    let failed = 0;
    for (const f of files) {
        const r = lintOne(f);
        const status = r.errors.length === 0 ? "PASS" : "FAIL";
        if (r.errors.length > 0) failed++;
        console.log(`\n=== ${status} ${r.label} ===`);
        for (const line of r.info) console.log(`  · ${line}`);
        for (const w of r.warnings) console.log(`  W  ${w}`);
        for (const e of r.errors) console.log(`  E  ${e}`);
        if (r.errors.length === 0 && r.warnings.length === 0) console.log("  结构与解析器规则一致，无警告。");
    }
    console.log(`\n合计 ${files.length} 个文件，${failed} 个有错误。`);
    process.exit(failed > 0 ? 1 : 0);
}

main();

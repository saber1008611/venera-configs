/**
 * NHentai（nhentai.to 镜像静态 HTML 源）。
 * 官方 JSON API 在当前网络按域名/SNI 阻断，改用可直连镜像的搜索页、标签页与画廊内嵌元数据。
 * 不执行页面脚本，不需要账号、Cookie、API key 或代理。
 */
class NHentai extends ComicSource {
    // 单文件源：只为明确的题材标签补同义写法，交给 Venera 的标签屏蔽规则。
    static filterTags(tags) {
        const genre = /^(?:bl|ｂｌ|bl向|bl漫[画畫]|男同|男同性[恋戀]|耽美(?:花[園园])?|yaoi|boys?['’]?\s*love)$/i
        if (!tags.some(t => typeof t === "string" && genre.test(t.trim()))) return tags
        const names = ["BL", "男同", "耽美", "Yaoi", "Boys' Love", "Boys’ Love"]
        const seen = new Set(tags.map(t => String(t).toLowerCase()))
        return tags.concat(names.filter(t => !seen.has(t.toLowerCase())))
    }

    static detailTags(groups, ...keys) {
        const tags = keys.flatMap(key => groups[key] || [])
        const extra = this.filterTags(tags).slice(tags.length)
        return extra.length ? { ...groups, "同义标签": extra } : groups
    }

    // Venera 的 select 选项格式是 key-label，key 自身不能含连字符。
    // 镜像搜索页实际只接受下列四种排序，不支持今日/本周/本月热榜。
    static sorts = [
        ["popular", "最受欢迎（全部）", "most-liked"],
        ["favorites", "最受收藏", "most-favorited"],
        ["date", "最新上传", "newest"],
        ["relevance", "关键词相关度", "relevance"],
    ]

    // 对应镜像搜索表单的 lang 参数。
    static languages = [
        ["chinese", "中文"],
        ["english", "English"],
        ["japanese", "日本語"],
        ["korean", "한국어"],
    ]

    // 仅列出镜像实际可浏览的分类。
    static categories = [
        ["doujinshi", "同人志"],
        ["manga", "漫画"],
        ["misc", "其他"],
        ["non-h", "全年龄"],
    ]

    static defaultConfig = {
        imageServers: ["https://supercdn.site"],
        thumbServers: ["https://supercdn.site"],
    }

    static extensions = { w: "webp", j: "jpg", p: "png", g: "gif" }
    static perPage = 24

    name = "NHentai"
    key = "nhentai"
    version = "2.0.0"
    minAppVersion = "1.6.0"
    url = "https://gh-proxy.com/https://raw.githubusercontent.com/saber1008611/venera-configs/main/nhentai.js"
    site = "https://nhentai.to"
    cdn = "https://supercdn.site"

    requestInterval = 1200
    retryWait = 8000
    nextRequest = 0
    requestQueue = Promise.resolve()
    _galleries = new Map()
    _tagRoutes = new Map()

    // 只保存正常打开详情时已有的题材。按源隔离，列表读取不联网、不补页。
    get tagIndex() {
        if (this._tagIndex) return this._tagIndex
        const index = new Map()
        try {
            const saved = JSON.parse(this.loadData("_detailTagsV1") || "[]")
            if (Array.isArray(saved)) {
                for (const row of saved.slice(-2048)) {
                    if (!Array.isArray(row)) continue
                    const [key, tags] = row
                    if (typeof key === "string" && Array.isArray(tags) &&
                        tags.every(t => typeof t === "string")) index.set(key, tags)
                }
            }
        } catch (_) { /* 旧数据损坏时，仍可正常使用列表。 */ }
        this._tagIndex = index
        return index
    }

    rememberTags(id, tags) {
        if (id == null || !Array.isArray(tags)) return
        const key = String(id)
        const values = [...new Set(tags.filter(t => typeof t === "string" && t.trim()).map(t => t.trim()))]
        if (!key || !values.length) return
        const index = this.tagIndex
        const previous = index.get(key)
        if (previous && previous.length === values.length &&
            previous.every((t, i) => t === values[i])) return
        index.delete(key)
        index.set(key, values)
        if (index.size > 2048) index.delete(index.keys().next().value)
        try {
            this.saveData("_detailTagsV1", JSON.stringify([...index]))
        } catch (_) { /* 写入失败时仍保留本次会话的标签。 */ }
    }

    listTags(id, tags = []) {
        const known = this.tagIndex.get(String(id))
        return NHentai.filterTags(known ? [...new Set([...tags, ...known])] : tags)
    }

    static choices(rows) {
        return rows.map(([key, name]) => key + "-" + name)
    }

    static sortValue(key) {
        const row = this.sorts.find(item => item[0] === key || item[2] === key || item[1] === key)
        return row ? row[2] : "most-liked"
    }

    static optionKey(rows, raw, fallback) {
        if (Array.isArray(raw)) raw = raw[0]
        if (typeof raw === "string" && raw.startsWith("[")) {
            try { raw = JSON.parse(raw)[0] } catch (_) { /* 按普通选项值处理。 */ }
        }
        const value = raw == null ? "" : String(raw)
        const row = rows.find(([key, name, api]) => value === key || value === key + "-" + name || value === name || value === api)
        return row ? row[0] : fallback
    }

    filters() {
        return [
            { label: "排序", type: "select", options: NHentai.choices(NHentai.sorts), default: "popular" },
            { label: "语言", type: "select", options: ["all-全部", ...NHentai.choices(NHentai.languages)], default: "all" },
            { label: "最低页数（可留空）", type: "text", default: "" },
            { label: "最高页数（可留空）", type: "text", default: "" },
            { label: "排除标签（逗号分隔）", type: "text", default: "" },
        ]
    }

    readFilters(groups, options, filters) {
        const result = {}
        // 1.0.0 保存的是 10 项官方 API 筛选数组；按标签迁移排序和语言，丢弃镜像没有的旧高级字段。
        if (Array.isArray(options) && options.length === 10 && groups.length <= 5) {
            result["排序"] = NHentai.optionKey(NHentai.sorts, options[0], "popular")
            result["语言"] = NHentai.optionKey(NHentai.languages, options[1], "all")
        } else {
            groups.forEach((group, i) => {
                result[group.label] = options?.[i] ?? group.default
            })
        }
        if (filters && typeof filters === "object") {
            groups.forEach(group => {
                if (filters[group.label] != null) result[group.label] = filters[group.label]
            })
        }
        return result
    }

    explore = [{
        title: this.name,
        type: "multiPageComicList",
        optionList: this.filters(),
        load: (page, options, filters) =>
            this.list("", page, this.readFilters(this.explore[0].optionList, options, filters)),
    }]

    search = {
        optionList: this.filters(),
        load: (keyword, options, page, filters) =>
            this.list(keyword, page, this.readFilters(this.search.optionList, options, filters)),
    }

    category = {
        title: this.name,
        parts: [
            {
                name: "排行", type: "fixed", itemType: "category",
                categories: NHentai.sorts.map(row => row[1]),
                categoryParams: NHentai.sorts.map(row => "sort:" + row[0]),
            },
            {
                name: "语言", type: "fixed", itemType: "category",
                categories: NHentai.languages.map(row => row[1]),
                categoryParams: NHentai.languages.map(row => "language:" + row[0]),
            },
            {
                name: "分类", type: "fixed", itemType: "category",
                categories: NHentai.categories.map(row => row[1]),
                categoryParams: NHentai.categories.map(row => "browse:category:" + row[0]),
            },
        ],
    }

    categoryComics = {
        optionList: [
            {
                label: "排序", type: "select", options: NHentai.choices(NHentai.sorts), default: "popular",
                showWhen: NHentai.languages.map(row => row[1]),
            },
            {
                label: "语言", type: "select", options: ["all-全部", ...NHentai.choices(NHentai.languages)], default: "all",
                showWhen: NHentai.sorts.map(row => row[1]),
            },
        ],
        load: (category, param, options, page) => {
            const visible = this.categoryComics.optionList.filter(g => !g.showWhen || g.showWhen.includes(category))
            const f = this.readFilters(visible, options)
            const route = String(param || "")
            if (route.startsWith("browse:category:")) {
                const key = route.slice("browse:category:".length)
                const row = NHentai.categories.find(item => item[0] === key)
                if (!row) throw "不支持的 NHentai 分类"
                return this.browse("/category/" + encodeURIComponent(row[0]) + "/", page)
            }
            if (route.startsWith("sort:")) f["排序"] = route.slice(5)
            if (route.startsWith("language:")) f["语言"] = route.slice(9)
            return this.list("", page, f)
        },
    }

    static cleanValue(value) {
        return String(value == null ? "" : value).replace(/["\\]/g, "").trim()
    }

    static pageBound(value, label) {
        const text = String(value == null ? "" : value).replace(/[,\s]/g, "").trim()
        if (!text || text.toLowerCase() === "all") return null
        if (!/^\d+$/.test(text)) throw "NHentai " + label + "请输入非负整数"
        return Number(text)
    }

    static excludedTags(value) {
        return String(value == null ? "" : value)
            .split(/[,，]/)
            .map(tag => NHentai.cleanValue(tag).replace(/^-+/, ""))
            .filter(Boolean)
            .join(",")
    }

    searchPath(keyword, page, f) {
        const text = String(keyword == null ? "" : keyword).trim()
        const sort = NHentai.sortValue(NHentai.optionKey(NHentai.sorts, f["排序"], "popular"))
        const params = [
            "q=" + encodeURIComponent(text || "*"),
            "sort=" + encodeURIComponent(sort),
        ]
        const language = NHentai.optionKey(NHentai.languages, f["语言"], "all")
        if (language !== "all") params.push("lang=" + encodeURIComponent(language))
        const minPages = NHentai.pageBound(f["最低页数（可留空）"], "最低页数")
        const maxPages = NHentai.pageBound(f["最高页数（可留空）"], "最高页数")
        if (minPages != null && maxPages != null && minPages > maxPages) throw "NHentai 最低页数不能大于最高页数"
        if (minPages != null) params.push("min_pages=" + minPages)
        if (maxPages != null) params.push("max_pages=" + maxPages)
        const exclude = NHentai.excludedTags(f["排除标签（逗号分隔）"])
        if (exclude) params.push("exclude=" + encodeURIComponent(exclude))
        params.push("page=" + page)
        return "/search/?" + params.join("&")
    }

    request(path) {
        const task = this.requestQueue.then(() => this.fetchHtml(path))
        this.requestQueue = task.then(() => undefined, () => undefined)
        return task
    }

    async fetchHtml(path) {
        let attempts = 0
        while (true) {
            const wait = Math.max(0, Number(this.nextRequest || 0) - Date.now())
            if (wait > 0) await new Promise(resolve => setTimeout(resolve, wait))
            this.nextRequest = Date.now() + Math.max(0, Number(this.requestInterval) || 0)
            const response = await Network.sendRequest("GET", this.site + path, {
                Accept: "text/html,application/xhtml+xml",
                Referer: this.site + "/",
                "User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
                http_client: "dart:io",
            }, null)
            if (response.status === 429 || response.status === 503) {
                if (attempts >= 1) throw "NHentai 镜像请求过于频繁，请稍后重试"
                attempts++
                this.nextRequest = Date.now() + Math.max(1000, Number(this.retryWait) || 8000)
                continue
            }
            if (response.status === 404) throw "NHentai 作品不存在或已下架"
            if (response.status !== 200) throw "NHentai 镜像请求失败（HTTP " + response.status + "）"
            const body = typeof response.body === "string" ? response.body : ""
            if (!body) throw "NHentai 镜像返回空页面"
            if (/<title>\s*(?:Just a moment|Attention Required)/i.test(body)) {
                throw "NHentai 镜像暂时触发安全验证，请稍后重试"
            }
            return body
        }
    }

    async getConfig() {
        return NHentai.defaultConfig
    }

    static decodeEntities(text) {
        const named = {
            amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ",
            ndash: "–", mdash: "—", hellip: "…", lsquo: "‘", rsquo: "’",
            ldquo: "“", rdquo: "”", laquo: "«", raquo: "»", middot: "·",
            bull: "•", times: "×", hearts: "♥", copy: "©", reg: "®",
        }
        return String(text == null ? "" : text)
            .replace(/&#x([0-9a-f]+);/gi, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
            .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(Number(dec)))
            .replace(/&([a-z][a-z0-9]+);/gi, (all, name) => named[name.toLowerCase()] ?? all)
    }

    static strip(html) {
        return NHentai.decodeEntities(String(html == null ? "" : html).replace(/<[^>]*>/g, " "))
            .replace(/\s+/g, " ").trim()
    }

    static attr(tag, name) {
        if (!tag) return ""
        const match = tag.match(new RegExp("\\b" + name + "\\s*=\\s*(?:\"([^\"]*)\"|'([^']*)')", "i"))
        return match ? NHentai.decodeEntities(match[1] ?? match[2] ?? "") : ""
    }

    static pickImage(img) {
        const candidates = [NHentai.attr(img, "data-src"), NHentai.attr(img, "src"), NHentai.attr(img, "data-original")]
        for (let url of candidates) {
            url = String(url || "").trim()
            if (url.startsWith("//")) url = "https:" + url
            if (/^https?:\/\//i.test(url)) {
                // 旧卡片的缩略图偶尔指向 cdn 子域；统一到已验证可直连的主域。
                return url.replace(/^https?:\/\/cdn\.supercdn\.site\//i, "https://supercdn.site/")
            }
        }
        return ""
    }

    static parseCards(html) {
        const cards = []
        const seen = new Set()
        const anchors = /<a\b([^>]*)>([\s\S]*?)<\/a>/gi
        let match
        while ((match = anchors.exec(html))) {
            const attrs = match[1]
            const cls = NHentai.attr(attrs, "class").split(/\s+/)
            if (!cls.includes("cover")) continue
            const href = NHentai.attr(attrs, "href")
            const idMatch = href.match(/^\/g\/(\d+)\/$/)
            if (!idMatch || seen.has(idMatch[1])) continue
            const inner = match[2]
            const img = inner.match(/<img\b[^>]*>/i)?.[0] || ""
            const caption = inner.match(/<div\b[^>]*class="[^"]*\bcaption\b[^"]*"[^>]*>([\s\S]*?)<\/div>/i)?.[1] || ""
            const title = NHentai.strip(caption) || NHentai.attr(img, "alt")
            if (!title) continue
            seen.add(idMatch[1])
            cards.push({ id: idMatch[1], title, cover: NHentai.pickImage(img) })
        }
        return cards
    }

    static totalFromHtml(html) {
        const heading = html.match(/<h1\b[^>]*>([\s\S]*?)<\/h1>/i)?.[1] || ""
        const text = NHentai.strip(heading)
        const results = text.match(/([\d,]+)\s+Results/i)
        const grouped = text.match(/\(([\d,]+)\)\s*$/)
        const raw = results?.[1] || grouped?.[1]
        if (!raw) return null
        const total = Number(raw.replace(/,/g, ""))
        return Number.isFinite(total) ? total : null
    }

    static lastPageFromHtml(html) {
        for (const match of html.matchAll(/<a\b([^>]*)>/gi)) {
            const cls = NHentai.attr(match[1], "class").split(/\s+/)
            if (!cls.includes("last")) continue
            const href = NHentai.attr(match[1], "href")
            const page = href.match(/[?&]page=(\d+)/)?.[1]
            if (page) return Number(page)
        }
        return null
    }

    static pageEntries(data) {
        const raw = data?.images?.pages
        if (Array.isArray(raw)) {
            return raw.map((page, index) => ({ t: page?.t, number: index + 1 }))
                .filter(page => page.t && page.number > 0)
        }
        if (!raw || typeof raw !== "object") return []
        const keys = Object.keys(raw).filter(key => /^\d+$/.test(key)).sort((a, b) => Number(a) - Number(b))
        if (!keys.length) return []
        // 新格式对象键从 2 开始，但对应磁盘文件从 1 开始；旧格式数组下标则从 0 开始。
        const offset = Number(keys[0]) >= 2 ? 1 : 0
        return keys.map(key => ({ t: raw[key]?.t, number: Number(key) - offset }))
            .filter(page => page.t && page.number > 0)
    }

    async parseList(html, page) {
        if (!/class="search-h1"|Results for|Tag:|Category:|Language:|class="pagination"/i.test(html)) {
            throw "NHentai 镜像列表页面格式异常"
        }
        const comics = NHentai.parseCards(html).map(item => new Comic({
            id: item.id,
            title: item.title,
            cover: item.cover,
            subtitle: "",
            tags: this.listTags(item.id),
        }))
        const last = NHentai.lastPageFromHtml(html)
        const total = NHentai.totalFromHtml(html)
        let maxPage = last || (total != null ? Math.ceil(total / NHentai.perPage) : page)
        return { comics, maxPage: Math.max(1, Math.floor(Number(maxPage) || 1)) }
    }

    static browseTarget(keyword) {
        const text = String(keyword == null ? "" : keyword).trim()
        const match = text.match(/^(tag|artist|group|parody|character|category|language):(.+)$/i)
        if (!match) return null
        let value = match[2].trim().replace(/^["']|["']$/g, "")
        if (!value) return null
        if (!["category", "language"].includes(match[1].toLowerCase())) {
            value = value.toLowerCase().replace(/\s+/g, "-")
        }
        return "/" + match[1].toLowerCase() + "/" + encodeURIComponent(value) + "/"
    }

    async list(keyword, page, f) {
        page = Math.max(1, Math.floor(Number(page) || 1))
        f = f || {}
        const exact = NHentai.browseTarget(keyword)
        if (exact) return this.browse(exact, page)
        const html = await this.request(this.searchPath(keyword, page, f))
        return this.parseList(html, page)
    }

    async browse(route, page) {
        page = Math.max(1, Math.floor(Number(page) || 1))
        const sep = route.includes("?") ? "&" : "?"
        const html = await this.request(route + sep + "page=" + page)
        return this.parseList(html, page)
    }

    normalizeId(id) {
        const key = String(id == null ? "" : id).trim()
        if (!/^\d+$/.test(key)) throw "无效的 NHentai 作品 ID"
        return key
    }

    static cleanGalleryJSON(source) {
        let output = ""
        let inString = false
        let escaped = false
        for (let i = 0; i < source.length; i++) {
            const ch = source[i]
            if (inString) {
                output += ch
                if (escaped) escaped = false
                else if (ch === "\\") escaped = true
                else if (ch === '"') inString = false
                continue
            }
            if (ch === '"') {
                inString = true
                output += ch
                continue
            }
            if (ch === "/" && source[i + 1] === "/") {
                i += 2
                while (i < source.length && source[i] !== "\n" && source[i] !== "\r") i++
                output += "\n"
                continue
            }
            if (ch === "/" && source[i + 1] === "*") {
                i += 2
                while (i < source.length && !(source[i] === "*" && source[i + 1] === "/")) i++
                i++
                continue
            }
            if (ch === ",") {
                let j = i + 1
                while (j < source.length && /\s/.test(source[j])) j++
                if (source[j] === "}" || source[j] === "]") continue
            }
            output += ch
        }
        return output
    }

    static extractGallery(html) {
        const marker = /new\s+N\.gallery\(\s*\{/.exec(html)
        if (!marker) throw "NHentai 镜像作品元数据缺失"
        const start = marker.index + marker[0].lastIndexOf("{")
        let depth = 0
        let inString = false
        let escaped = false
        let end = -1
        for (let i = start; i < html.length; i++) {
            const ch = html[i]
            if (inString) {
                if (escaped) escaped = false
                else if (ch === "\\") escaped = true
                else if (ch === '"') inString = false
                continue
            }
            if (ch === '"') {
                inString = true
                continue
            }
            if (ch === "{") depth++
            else if (ch === "}") {
                depth--
                if (depth === 0) {
                    end = i + 1
                    break
                }
            }
        }
        if (end < 0) throw "NHentai 镜像作品元数据不完整"
        try {
            const data = JSON.parse(NHentai.cleanGalleryJSON(html.slice(start, end)))
            if (!data || !data.images || !Array.isArray(data.tags)) throw new Error("missing fields")
            return data
        } catch (_) {
            throw "NHentai 镜像作品元数据格式异常"
        }
    }

    async gallery(id) {
        const key = this.normalizeId(id)
        if (this._galleries.has(key)) return this._galleries.get(key)
        const html = await this.request("/g/" + key + "/")
        const data = NHentai.extractGallery(html)
        this._galleries.set(key, data)
        if (this._galleries.size > 16) this._galleries.delete(this._galleries.keys().next().value)
        return data
    }

    thumbnailUrl(data) {
        const type = data?.images?.thumbnail?.t || "w"
        const ext = NHentai.extensions[type] || "jpg"
        return this.cdn + "/galleries/" + encodeURIComponent(String(data.media_id)) + "/thumb." + ext
    }

    async detail(id) {
        const key = this.normalizeId(id)
        const data = await this.gallery(key)
        const titles = data.title || {}
        const title = titles.english || titles.japanese || titles.pretty || ("NHentai " + key)
        const altTitles = [...new Set([titles.english, titles.japanese, titles.pretty].filter(t => t && t !== title))]
        const labels = {
            tag: "标签", category: "分类", language: "语言", artist: "作者",
            group: "社团", parody: "原作", character: "角色",
        }
        const groups = {}
        for (const item of Array.isArray(data.tags) ? data.tags : []) {
            const label = item && labels[item.type]
            const name = item && typeof item.name === "string" ? item.name.trim() : ""
            if (!label || !name) continue
            if (!groups[label]) groups[label] = []
            if (!groups[label].includes(name)) groups[label].push(name)
            if (item.url && /^\/(?:tag|artist|group|parody|character|category|language)\/[^/]+\/$/.test(item.url)) {
                this._tagRoutes.set(item.type + "|" + name.toLowerCase(), item.url)
            }
        }
        this.rememberTags(key, groups["标签"] || [])
        const authors = [...new Set([...(groups["社团"] || []), ...(groups["作者"] || [])])].join("、")
        const description = []
        if (altTitles.length) description.push("别名：" + altTitles.join(" / "))
        const pageCount = Number(data.num_pages) || NHentai.pageEntries(data).length
        if (pageCount > 0) description.push("页数：" + pageCount)
        if (typeof data.scanlator === "string" && data.scanlator.trim()) description.push("汉化：" + data.scanlator.trim())
        let updateTime
        const uploaded = Number(data.upload_date)
        if (Number.isFinite(uploaded) && uploaded > 0) {
            const date = new Date(uploaded * 1000)
            const pad = n => String(n).padStart(2, "0")
            updateTime = date.getUTCFullYear() + "-" + pad(date.getUTCMonth() + 1) + "-" + pad(date.getUTCDate())
        }
        return new ComicDetails({
            title,
            subtitle: authors,
            cover: this.thumbnailUrl(data),
            description: description.join("\n"),
            tags: NHentai.detailTags(groups, "标签"),
            updateTime,
            chapters: { "单话": { [key]: "全一话" } },
        })
    }

    async pages(id, ep) {
        const key = this.normalizeId(id)
        const data = await this.gallery(key)
        const images = []
        for (const page of NHentai.pageEntries(data)) {
            const ext = NHentai.extensions[page.t]
            if (!ext) continue
            images.push(this.cdn + "/galleries/" + encodeURIComponent(String(data.media_id)) + "/" + page.number + "." + ext)
        }
        if (!images.length) throw "该作品没有可读图片"
        return { images }
    }

    comic = {
        loadInfo: id => this.detail(id),
        loadEp: (id, ep) => this.pages(id, ep),
        onImageLoad: (url, id, ep) => ({ url, headers: { Referer: this.site + "/g/" + id + "/" } }),
        onThumbnailLoad: url => ({ url, headers: { Referer: this.site + "/" } }),
        link: {
            domains: ["nhentai.to", "www.nhentai.to", "nhentai.net", "www.nhentai.net"],
            linkToId: link => {
                const match = String(link || "").match(/^https?:\/\/(?:www\.)?(?:nhentai\.to|nhentai\.net)\/g\/(\d+)\/(?:[?#].*)?$/i)
                return match ? match[1] : null
            },
        },
        onClickTag: (namespace, tag) => {
            const fields = { "标签": "tag", "同义标签": "tag", "作者": "artist", "社团": "group", "原作": "parody", "角色": "character", "分类": "category", "语言": "language" }
            if (fields[namespace]) {
                const type = fields[namespace]
                if (type === "language") {
                    const known = NHentai.languages.find(r => r[1] === tag || r[0] === String(tag).toLowerCase())
                    if (known) return { action: "category", keyword: known[1], param: "language:" + known[0] }
                }
                const remembered = this._tagRoutes.get(type + "|" + String(tag).trim().toLowerCase())
                const route = remembered && remembered.match(/^\/(?:tag|artist|group|parody|character|category|language)\/([^/]+)\/$/)
                if (route && !["category", "language"].includes(type)) {
                    return { action: "search", keyword: type + ":" + decodeURIComponent(route[1]) }
                }
                return { action: "search", keyword: type + ":" + NHentai.cleanValue(tag) }
            }
            if (namespace === "排行") {
                const row = NHentai.sorts.find(r => r[1] === tag)
                if (row) return { action: "category", keyword: tag, param: "sort:" + row[0] }
            }
            return { action: "search", keyword: tag }
        },
    }
}

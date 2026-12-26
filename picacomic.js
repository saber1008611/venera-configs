/**
 * 哔咔漫画（PicACG）
 *
 * 移植自 Mihon 扩展 zh.picacomic（Apache-2.0，作者 keiyoushi 团队）。
 * 接口：https://picaapi.picacomic.com ，所有请求都要带 api-key + time + nonce + signature
 * （signature = HMAC-SHA256(固定 key, "路径+时间戳+nonce+方法+api-key" 的小写)）。
 * 该 API 现在必须登录才能读列表，所以源里内置了账号登录（Token 存在源数据里）。
 *
 * 注意：picaapi.picacomic.com 的域名解析在本机会被污染，需要 hosts 指向直连 IP
 * （地址可从 http://68.183.234.72/init 拿到）。
 */

class Picacomic extends ComicSource {

    name = "哔咔漫画"

    key = "picacomic"

    version = "1.0.10"

    minAppVersion = "1.6.0"

    url = "https://picacomic.com"

    // 走 go2778 镜像：picaapi.picacomic.com 的 DNS 在本机被污染，
    // 而 go2778 是同一套接口的备用域名（haka_comic 默认用的就是它）。
    static apiHost = "picaapi.go2778.com"

    static apiUrl = "https://picaapi.go2778.com"

    /// 备用域名，DNS 不通时可以在设置里换
    static apiHosts = ["picaapi.go2778.com", "picaapi.picacomic.com"]

    static apiKey = "C69BAF41DA5ABD1FFEDC6D2FEA56B"

    /// 固定 nonce（与 haka_comic 一致，服务端不校验随机性）
    static nonce = "4ce7a7aa759b40f794d189a88b84aba8"

    static appBuildVersion = "45"

    // 与 Mihon 扩展里 encrypt() 的 hmac 键逐字节一致（里面有反斜杠、引号、反引号）
    static signKey = "~d}$Q7$eIni=V)9\\RK/P.RM4;9[7|@/CA}b~OW!3?EV`:<>M7pddUBL5n|0/*Cn"

    /// 排序：新到旧 / 旧到新 / 最多爱心 / 最多绅士指名
    static sortOptions = [
        ["dd", "新到旧"],
        ["da", "旧到新"],
        ["ld", "最多爱心"],
        ["vd", "最多绅士指名"],
    ]

    /// 榜单（comics/leaderboard 的 tt 参数）
    static rankOptions = [
        ["H24", "过去24小时最热门"],
        ["D7", "过去7天最热门"],
        ["D30", "过去30天最热门"],
    ]

    /// 分类（与 Mihon 的 CategoryFilter 一致，去掉「全部」）
    static categories = [
        "大家都在看", "牛牛不哭", "那年今天", "官方都在看",
        "嗶咔漢化", "全彩", "長篇", "同人", "短篇", "圓神領域",
        "碧藍幻想", "CG雜圖", "純愛", "百合花園", "後宮閃光", "單行本", "姐姐系",
        "妹妹系", "SM", "人妻", "NTR", "強暴",
        "艦隊收藏", "Love Live", "SAO 刀劍神域", "Fate",
        "東方", "禁書目錄", "Cosplay",
        "英語 ENG", "生肉", "性轉換", "足の恋", "非人類",
        "耽美花園", "偽娘哲學", "扶他樂園", "重口地帶", "歐美", "WEBTOON",
    ]

    // Route choice is changed ONLY through the explicit settings callback so the
    // shared Venera account alias always belongs to the active route.
    get apiRoute() {
        const route = this.loadData("pica_api_route")
        if (route === null || route === undefined) return "mirror"
        if (route === "mirror" || route === "official") return route
        throw "Invalid Pica API route. Select a supported route in source settings."
    }

    apiBase(route) {
        if (route === "mirror") return "https://picaapi.go2778.com"
        if (route === "official") return "https://picaapi.picacomic.com"
        throw "Invalid Pica API route."
    }

    tokenKey(route) {
        this.apiBase(route)
        // The existing mirror token is kept under its original key.
        return route === "mirror" ? "token" : "pica_token_official"
    }

    accountKey(route) {
        this.apiBase(route)
        return route === "mirror" ? "pica_account_mirror" : "pica_account_official"
    }

    validAccount(account) {
        return Array.isArray(account) && account.length === 2 &&
            typeof account[0] === "string" && typeof account[1] === "string"
    }

    routeAccount(route) {
        const scoped = this.loadData(this.accountKey(route))
        if (this.validAccount(scoped)) return scoped
        // Migrate a pre-upgrade account only while the original route is active.
        if (route === "mirror" && this.apiRoute === "mirror") {
            const legacy = this.loadData("account")
            if (this.validAccount(legacy)) {
                this.saveData(this.accountKey(route), legacy)
                return legacy
            }
        }
        return null
    }

    routeToken(route) {
        const value = this.loadData(this.tokenKey(route))
        return value ? String(value) : ""
    }

    get token() { return this.routeToken(this.apiRoute) }

    changeRoute(next) {
        this.apiBase(next)
        if (this.activeLogins > 0) throw "Pica 登录进行中，请稍后切换。"
        const previous = this.apiRoute
        if (previous === next) return
        const current = this.routeAccount(previous)
        if (current) this.saveData(this.accountKey(previous), current)
        // Clear the framework's account alias before changing routes.
        this.deleteData("account")
        this.saveData("pica_api_route", next)
        const target = this.routeAccount(next)
        if (target) this.saveData("account", target)
    }

    activeLogins = 0
    tokenRefreshes = new Map()
    tokenGenerations = new Map()

    /// 32 位随机串（nonce）
    static randomString(length) {
        const chars = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789"
        let out = ""
        for (let i = 0; i < length; i++) {
            out += chars.charAt(randomInt(0, chars.length - 1))
        }
        return out
    }

    /// 生成一次请求所需的全部头（含签名与 token）
    buildHeaders(path, method, route = this.apiRoute, includeAuth = true) {
        let time = String(Math.floor(Date.now() / 1000))
        let nonce = Picacomic.nonce
        // 签名用的是「相对路径 + query」，不带开头的斜杠（带斜杠会被判签名错误，
        // 服务端只回一个空的 success）。
        let signedPath = path.startsWith("/") ? path.substring(1) : path
        let raw = (signedPath + time + nonce + method + Picacomic.apiKey).toLowerCase()
        let signature = Convert.hmacString(
            Convert.encodeUtf8(Picacomic.signKey),
            Convert.encodeUtf8(raw),
            "sha256"
        )
        let headers = {
            "api-key": Picacomic.apiKey,
            "app-channel": "1",
            "app-version": "2.2.1.3.3.4",
            "app-uuid": "defaultUuid",
            "app-platform": "android",
            "app-build-version": Picacomic.appBuildVersion,
            "user-agent": "okhttp/3.8.1",
            "accept": "application/vnd.picacomic.com.v1+json",
            "image-quality": "original",
            "content-type": "application/json; charset=UTF-8",
            "time": time,
            "nonce": nonce,
            "signature": signature,
        }
        let token = includeAuth ? this.routeToken(route) : ""
        if (token.length > 0) {
            headers["authorization"] = token
        }
        return headers
    }

    /// 登录；成功返回 true（App 会把账号密码存进源数据，下次可自动重登）
    async login(account, password, route = this.apiRoute) {
        const base = this.apiBase(route)
        const path = "/auth/sign-in"
        this.activeLogins++
        try {
            const res = await Network.post(
                base + path,
                this.buildHeaders(path, "POST", route, false),
                JSON.stringify({ email: account, password: password })
            )
            if (res.status !== 200) {
                throw `登录失败 (HTTP ${res.status})`
            }
            const json = JSON.parse(res.body)
            const token = (json["data"] || {})["token"]
            if (!token) throw "登录失败，请核对所选线路和账号。"
            this.saveData(this.tokenKey(route), token)
            this.tokenGenerations.set(route, (this.tokenGenerations.get(route) || 0) + 1)
            this.saveData(this.accountKey(route), [account, password])
            return true
        } finally {
            this.activeLogins--
        }
    }

    async ensureToken(route) {
        if (this.routeToken(route).length > 0) return
        // Multiple pages can discover an expired session together. One normal,
        // same-route refresh is shared; never send a saved account to another host.
        if (this.tokenRefreshes.has(route)) return this.tokenRefreshes.get(route)
        const saved = this.routeAccount(route)
        if (!this.validAccount(saved)) {
            throw "所选 Pica API 线路尚未登录。请返回漫画源设置，正常登录该线路后重试。"
        }
        const login = this.login(saved[0], saved[1], route)
        this.tokenRefreshes.set(route, login)
        try { await login } finally {
            if (this.tokenRefreshes.get(route) === login) this.tokenRefreshes.delete(route)
        }
    }

    /**
     * 发一次带签名的请求。path 形如 "/comics?page=1&s=dd"。
     * 401 时用保存的账号自动重登并重试一次。
     */
    async request(path, method = "GET", body = null, route = this.apiRoute) {
        await this.ensureToken(route)
        const generation = this.tokenGenerations.get(route) || 0
        const oldToken = this.routeToken(route)
        let res = await this.send(path, method, body, route)
        if (res.status === 401) {
            // Another request may already have refreshed this route while we
            // waited. Do not invalidate its new token or start a second login.
            if ((this.tokenGenerations.get(route) || 0) === generation &&
                this.routeToken(route) === oldToken) {
                this.deleteData(this.tokenKey(route))
            }
            await this.ensureToken(route)
            res = await this.send(path, method, body, route)
        }
        if (res.status !== 200) {
            throw `Invalid status code: ${res.status}`
        }
        let json = JSON.parse(res.body)
        if (json["code"] !== undefined && json["code"] !== 200) {
            throw `哔咔接口错误（${json["code"]}）：${json["message"] || ""}`
        }
        return json["data"] || {}
    }

    async send(path, method, body, route = this.apiRoute) {
        if (typeof path !== "string" || !path.startsWith("/") || path.startsWith("//")) {
            throw "Invalid Pica API path."
        }
        let url = this.apiBase(route) + path
        let headers = this.buildHeaders(path, method, route)
        if (method === "POST") {
            return await Network.post(url, headers, body === null ? "" : body)
        }
        return await Network.get(url, headers)
    }

    /// 媒体线路（保留端口、编码路径、查询参数与其它主机）：
    /// - storage-b 老图床：直接取 301 指向的最终 CDN，省掉 go2778 的首跳；
    ///   只有不认识的路径才留在旧镜像上。
    /// - storage1 新图床（/static/m/v1/...）：go2778 不提供这些文件（404/502），
    ///   必须走官方域名，由 VeneraX 的 DNS 覆盖直连 Cloudflare。
    /// - 兼容历史/收藏里已经保存的 storage1.go2778.com 错误地址，加载时换回官方域名。
    /// 不再把所有 *.picacomic.com 一概换成 go2778：两个图床的可用线路并不相同。
    static readableMediaUrl(url) {
        let text = String(url ?? "")
        if (!/^(?:https?:)?\/\//i.test(text)) return text
        const authority = /^((?:https?:)?\/\/)([^/?#]+)/i.exec(text)
        if (!authority || authority[2].includes("@")) return text
        const hostPort = /^(\[[^\]]+\]|[^:]+)(?::(\d+))?$/.exec(authority[2])
        if (!hostPort) return text
        const host = hostPort[1].toLowerCase()
        const port = hostPort[2] ? ":" + hostPort[2] : ""
        const tail = text.slice(authority[0].length)
        if (host === "storage1.go2778.com") {
            return authority[1] + "storage1.picacomic.com" + port + tail
        }
        if (host === "storage1.picacomic.com") return text
        if (host !== "storage-b.picacomic.com" && host !== "storage-b.go2778.com") return text
        const direct = authority[1] === "https://" && !port
        if (direct) {
            const cut = tail.search(/[?#]/)
            const path = cut < 0 ? tail : tail.slice(0, cut)
            const query = cut < 0 ? "" : tail.slice(cut)
            if (path.startsWith("/static/tobeimg/")) {
                return "https://img.safedataplj.com/" + path.slice("/static/tobeimg/".length) + query
            }
            if (path.startsWith("/static/tobs/")) {
                return "https://storage-b.safedataplj.com/static/" + path.slice("/static/tobs/".length) + query
            }
        }
        // 老图床的未知路径仍由 go2778 转发（它只负责 storage-b 这一套旧资源）。
        return authority[1] + "storage-b.go2778.com" + port + tail
    }

    /// 将接口返回的媒体主机和路径规范为可读地址。
    /// 绝对地址保留自己的主机（仅映射已知的官方媒体域名）。
    static imageUrl(fileServer, path) {
        // An absolute media URL is already authoritative (including its host,
        // port, path and signed query). Only map Pica's own media hostname.
        let rest = String(path ?? "").trim()
        if (!rest) return ""
        if (/^https?:\/\/[^/?#\s]+(?:[/?#]|$)/i.test(rest)) return Picacomic.readableMediaUrl(rest)
        if (/^\/\/[^/?#\s]+(?:[/?#]|$)/.test(rest)) return Picacomic.readableMediaUrl("https:" + rest)
        if (/^[a-z][a-z\d+.-]*:/i.test(rest)) return ""
        let base = String(fileServer ?? "").trim()
        if (!base) return ""
        if (base.startsWith("//")) base = "https:" + base
        else if (!/^[a-z][a-z\d+.-]*:\/\//i.test(base)) base = "https://" + base
        if (!/^https?:\/\/[^/?#\s@]+(?:\/[^?#]*)?$/i.test(base)) return ""
        base = base.replace(/\/+$/, "")
        if (/^\/+$/.test(rest)) return ""
        rest = rest.replace(/^\/+/, "")
        const baseHasStatic = /\/static$/i.test(base)
        const pathHasStatic = /^static(?:\/|$)/i.test(rest)
        if (baseHasStatic && pathHasStatic) rest = rest.replace(/^static\/?/i, "")
        if (!rest) return ""
        return Picacomic.readableMediaUrl(
            base + (baseHasStatic || pathHasStatic ? "/" : "/static/") + rest
        )
    }

    /// 列表项 / 详情项统一转成 App 的 Comic
    static toComic(comic) {
        let thumb = comic["thumb"] || {}
        let cover = Picacomic.imageUrl(thumb["fileServer"], thumb["path"])
        let author = comic["author"]
        if (author === undefined || author === null || author === "") {
            author = comic["chineseTeam"]
        }
        let tags = []
        for (let category of comic["categories"] || []) {
            if (!tags.includes(category)) {
                tags.push(category)
            }
        }
        for (let tag of comic["tags"] || []) {
            if (!tags.includes(tag)) {
                tags.push(tag)
            }
        }
        let pagesCount = comic["pagesCount"]
        let epsCount = comic["epsCount"]
        let hasCounts = typeof pagesCount === "number" && typeof epsCount === "number"
        return {
            id: comic["_id"],
            title: comic["title"],
            subTitle: author || "",
            cover: cover,
            tags: tags,
            description: hasCounts ? `${pagesCount} 页 · ${epsCount} 话` : "",
        }
    }

    /// 分页列表（data.comics）
    static parsePagedList(data) {
        let comics = data["comics"] || {}
        let docs = comics["docs"] || []
        return {
            comics: docs.map(Picacomic.toComic),
            maxPage: comics["pages"] || 1,
        }
    }

    /// 搜索接口不返回页数/话数，逐条从详情补齐；失败时保留原条目
    // Fetch remaining metadata pages in a small bounded batch. The caller
    // snapshots the selected API route before page 1; no later UI change can
    // send the operation's subsequent requests to a different host.
    async pagedDocs(first, key, requestPage) {
        const initial = first && first[key]
        if (!initial || !Array.isArray(initial.docs)) throw "Invalid first page: " + key
        const total = initial.pages === undefined || initial.pages === null ? 1 : Number(initial.pages)
        // A new comic may legitimately report zero published chapters.
        if (key === "eps" && total === 0 && initial.docs.length === 0 &&
            (initial.page === undefined || Number(initial.page) === 0 || Number(initial.page) === 1)) return []
        if (!Number.isInteger(total) || total < 1 || total > 200) {
            throw "Invalid or excessive page count: " + key
        }
        const checked = (data, page) => {
            const block = data && data[key]
            if (!block || !Array.isArray(block.docs) ||
                (block.page !== undefined && Number(block.page) !== page) ||
                (block.pages !== undefined && Number(block.pages) !== total) ||
                (total > 1 && block.docs.length === 0)) {
                throw "Incomplete or inconsistent response page: " + key + " " + page
            }
            return block.docs
        }
        const docs = checked(first, 1).slice()
        const parallel = 2
        for (let start = 2; start <= total; start += parallel) {
            const batch = []
            for (let page = start; page <= total && page < start + parallel; page++) {
                const requested = page
                batch.push(Promise.resolve(requestPage(requested)).then(result => checked(result, requested)))
            }
            // Promise.all preserves input order even if a later page finishes
            // first. Any status failure aborts subsequent batches (no fallback).
            for (const rows of await Promise.all(batch)) docs.push(...rows)
        }
        return docs
    }

    static rankPaths = {
        "H24": "/comics/leaderboard?tt=H24&ct=VC",
        "D7": "/comics/leaderboard?tt=D7&ct=VC",
        "D30": "/comics/leaderboard?tt=D30&ct=VC",
    }

    /// 榜单接口返回的 data.comics 是数组（不分页）
    static parseRankList(data) {
        let docs = data["comics"] || []
        return {
            comics: docs.map(Picacomic.toComic),
            maxPage: 1,
        }
    }

    explore = [
        {
            title: "哔咔漫画",
            type: "multiPageComicList",
            optionList: [
                {
                    label: "排序",
                    type: "select",
                    options: Picacomic.sortOptions.map(e => `${e[0]}-${e[1]}`),
                },
                {
                    label: "类型",
                    type: "select",
                    options: ["-全部"].concat(Picacomic.categories.map(e => `${e}-${e}`)),
                },
                {
                    label: "榜单",
                    type: "select",
                    options: ["-不启用"].concat(Picacomic.rankOptions.map(e => `${e[0]}-${e[1]}`)),
                },
                {
                    label: "只看收藏",
                    type: "checkbox",
                    default: false,
                },
            ],
            load: async (page, options, filters) => {
                filters = filters || {}
                options = options || []
                let sort = filters["排序"] ?? options[0] ?? "dd"
                let category = filters["类型"] ?? options[1] ?? ""
                let rank = filters["榜单"] ?? options[2] ?? ""
                let onlyFavourite = (filters["只看收藏"] ?? options[3]) === "true"
                if (onlyFavourite) {
                    let data = await this.request(`/users/favourite?page=${page}&s=${sort}`)
                    return Picacomic.parsePagedList(data)
                }
                if (rank && Picacomic.rankPaths[rank]) {
                    let data = await this.request(Picacomic.rankPaths[rank])
                    return Picacomic.parseRankList(data)
                }
                let path = `/comics?page=${page}&s=${sort}`
                if (category && category !== "全部") {
                    path += `&c=${encodeURIComponent(category)}`
                }
                let data = await this.request(path)
                return Picacomic.parsePagedList(data)
            },
        },
    ]

    category = {
        title: "哔咔漫画",
        parts: [
            {
                name: "类型",
                type: "fixed",
                categories: Picacomic.categories,
                categoryParams: Picacomic.categories,
                itemType: "category",
            },
            {
                name: "榜单",
                type: "fixed",
                categories: Picacomic.rankOptions.map(e => e[1]),
                categoryParams: Picacomic.rankOptions.map(e => e[0]),
                itemType: "category",
            },
        ],
    }

    categoryComics = {
        load: async (category, param, options, page) => {
            options = options || []
            if (param && Picacomic.rankPaths[param]) {
                let data = await this.request(Picacomic.rankPaths[param])
                return Picacomic.parseRankList(data)
            }
            let sort = options[0] ?? "dd"
            let path = `/comics?page=${page}&s=${sort}`
            if (param) {
                path += `&c=${encodeURIComponent(param)}`
            }
            let data = await this.request(path)
            return Picacomic.parsePagedList(data)
        },
        optionList: [
            {
                label: "排序",
                type: "select",
                options: Picacomic.sortOptions.map(e => `${e[0]}-${e[1]}`),
            },
        ],
    }

    search = {
        load: async (keyword, options, page) => {
            options = options || []
            let sort = options[0] ?? "dd"
            let path = `/comics/advanced-search?page=${page}`
            let data = await this.request(
                path,
                "POST",
                JSON.stringify({ keyword: keyword, sort: sort })
            )
            return Picacomic.parsePagedList(data)
        },
        optionList: [
            {
                label: "排序",
                type: "select",
                options: Picacomic.sortOptions.map(e => `${e[0]}-${e[1]}`),
            },
        ],
    }

    comic = {
        loadInfo: async (id) => {
            const route = this.apiRoute
            const detailPath = `/comics/${id}`
            const epsPath = page => `/comics/${id}/eps?page=${page}`
            const [data, epsData] = await Promise.all([
                this.request(detailPath, "GET", null, route),
                this.request(epsPath(1), "GET", null, route),
            ])
            let comic = data["comic"] || {}
            let thumb = comic["thumb"] || {}
            let cover = ""
            cover = Picacomic.imageUrl(thumb["fileServer"], thumb["path"])

            // 章节列表（可能多页）
            const docs = await this.pagedDocs(epsData, "eps",
                page => this.request(epsPath(page), "GET", null, route))

            // 新章节在前
            docs.sort((a, b) => (b["order"] || 0) - (a["order"] || 0))
            let chapters = new Map()
            for (let ep of docs) {
                let name = ep["title"] || `第 ${ep["order"]} 话`
                chapters.set(String(ep["order"]), name)
            }
            let chapterGroups = { "每一话": new Map() }
            for (let [chapterId, chapterName] of chapters) {
                chapterGroups["每一话"].set(chapterId, chapterName)
            }

            let tags = {}
            let categories = comic["categories"] || []
            if (categories.length > 0) {
                tags["类型"] = categories
            }
            let extraTags = comic["tags"] || []
            if (extraTags.length > 0) {
                tags["標籤"] = extraTags
            }
            if (comic["author"]) {
                tags["作者"] = [comic["author"]]
            }
            if (comic["chineseTeam"]) {
                tags["漢化"] = [comic["chineseTeam"]]
            }
            tags["狀態"] = [comic["finished"] ? "已完结" : "连载中"]

            return {
                title: comic["title"],
                cover: cover,
                description: comic["description"] || "",
                tags: tags,
                chapters: chapterGroups,
            }
        },

        loadEp: async (comicId, epOrder) => {
            const route = this.apiRoute
            const path = page => `/comics/${comicId}/order/${epOrder}/pages?page=${page}`
            const first = await this.request(path(1), "GET", null, route)
            const docs = await this.pagedDocs(first, "pages",
                page => this.request(path(page), "GET", null, route))

            let images = []
            for (let item of docs) {
                let media = item["media"] || {}
                const image = Picacomic.imageUrl(media["fileServer"], media["path"])
                if (!image) throw "Invalid media URL in chapter; please retry or check source availability"
                images.push(image)
            }
            if (images.length === 0) {
                throw "这一话没有图片"
            }
            return { images: images }
        },

        /// 图片走存储域名，不需要鉴权头，只补一个 UA
        // Thumbnails use the same existing media request configuration as reader images.
        onThumbnailLoad: (imageKey, comicId) => {
            return this.comic.onImageLoad(imageKey, comicId)
        },

        onImageLoad: (imageKey, comicId, ep) => {
            const original = String(imageKey ?? "")
            const url = Picacomic.readableMediaUrl(original)
            const config = {
                headers: {
                    "user-agent": "okhttp/3.8.1",
                    "accept": "image/*,*/*",
                    // VeneraX consumes this marker (it is not sent to the CDN):
                    // use a pooled dart:io connection so this source can honor
                    // its explicit DNS overrides without rhttp's extra hops.
                    "http_client": "dart:io",
                },
            }
            // 收藏/历史里已保存的旧官方图片地址也走镜像，不只修新抓取的条目。
            if (url !== original) config.url = url
            return config
        },
    }

    settings = {
        api_route_picker: {
            title: "Pica API 线路（各自独立登录）",
            type: "callback",
            buttonText: "选择线路",
            callback: async () => {
                const current = this.apiRoute
                const picked = await UI.showSelectDialog(
                    "选择 Pica API 线路（切换不会自动登录）",
                    ["现有中转 API（原默认）", "原 API"],
                    current === "official" ? 1 : 0
                )
                if (picked !== 0 && picked !== 1) return
                const route = picked === 0 ? "mirror" : "official"
                this.changeRoute(route)
                UI.showDialog(
                    "Pica API 线路",
                    this.routeToken(route)
                        ? "已切换至所选线路。该线路有已保存会话。"
                        : "已切换。请返回漫画源设置后重新进入，并正常登录所选线路。原线路账号和会话保留。",
                    [{ text: "关闭", style: "text", callback: () => {} }]
                )
            }
        }
    }

    account = {
        login: async (account, pwd) => {
            const route = this.apiRoute
            return await this.login(account, pwd, route)
        },
        logout: () => {
            const route = this.apiRoute
            this.deleteData(this.tokenKey(route))
            this.deleteData(this.accountKey(route))
        },
        registerWebsite: null,
    }
}

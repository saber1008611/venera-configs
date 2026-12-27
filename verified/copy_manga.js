class CopyManga extends ComicSource {
    name = "拷贝漫画"
    key = "copy_manga"
    version = "1.7.8"
    minAppVersion = "1.6.0"
    url = "https://raw.githubusercontent.com/handahao666-boop/venera_comic_source/main/copy_manga.js"
    // v1.7.2 基于用户提供的 v1.6.6，仅调整发布版本和更新地址。响应回放、真网读取样本与桌面导入通过，覆盖范围及未验证项见仓库 docs 发布记录。

    //====修改====【新增自动重置设备指纹函数】
    /**
     * 重置设备指纹：删除本地持久化存储，下一次读取headers getter自动生成全新设备信息
     */
    autoResetDeviceFingerprint() {
        // 记录刚用过的指纹，下次生成时优先避开，避免放回式抽取连续撞同一设备
        const oldInfo = this.loadData("_deviceinfo");
        const oldDev = this.loadData("_device");
        this.deleteData("_deviceinfo");
        this.deleteData("_device");
        this.deleteData("_pseudoid");
        this.deleteData("_virtual_ip");
        if (oldInfo) this.saveData("_exclude_deviceinfo", oldInfo);
        if (oldDev) this.saveData("_exclude_device", oldDev);
    }
    /**
     * 记录本会话内被风控(210)的设备指纹，后续生成时优先排除，池子用尽才允许复用
     */
    loadBlockedDevices() {
        let raw = this.loadData("_blocked_deviceinfos");
        if (Array.isArray(raw)) return raw;
        try {
            return JSON.parse(raw || "[]");
        } catch (e) {
            return [];
        }
    }
    saveBlockedDevices(list) {
        this.saveData("_blocked_deviceinfos", JSON.stringify(list.slice(-30)));
    }
    markDeviceBlocked() {
        const cur = this.loadData("_deviceinfo");
        if (!cur) return;
        const list = this.loadBlockedDevices();
        if (!list.includes(cur)) {
            list.push(cur);
            this.saveBlockedDevices(list);
        }
    }
    /**
     * 从指纹池挑选新设备：排除刚用过的 + 本会话被封过的；全部被排除时降级回退
     */
    pickDeviceItem() {
        const excludeInfo = this.loadData("_exclude_deviceinfo");
        const blocked = this.loadBlockedDevices();
        let pool = CopyManga.realDevicePool;
        let candidates = pool.filter(item =>
            item.deviceinfo !== excludeInfo && !blocked.includes(item.deviceinfo)
        );
        if (candidates.length === 0) {
            candidates = pool.filter(item => item.deviceinfo !== excludeInfo);
        }
        if (candidates.length === 0) {
            candidates = pool;
        }
        return candidates[Math.floor(Math.random() * candidates.length)];
    }
    //====结束修改====

    // 高级节流与随机抖动控制（模拟真人阅读防范应用层风控）
    async throttle() {
        let lastReq = this.loadData("_last_req_time") || 0;
        let now = Date.now();
        let diff = now - parseInt(lastReq);
        // 保留随机抖动，但缩短等待时间，避免章节加载被节流拖慢
        let targetDelay = 300 + Math.floor(Math.random() * 300);
        if (diff < targetDelay) {
            let wait = targetDelay - diff;
            await new Promise((resolve) => setTimeout(resolve, wait));
        }
        this.saveData("_last_req_time", Date.now().toString());
    }
    // 获取动态广告 request_id 绕过校验
    async getReqID() {
        if (this.copyRegion === "0") {
            return "";
        }
        const reqIdUrl = "https://marketing.aiacgn.com/api/v2/adopr/query3/?format=json&ident=200100001";
        let reqId = "";
        try {
            await this.throttle();
            const response = await Network.get(reqIdUrl, this.headers);
            if (response.status === 200) {
                const data = JSON.parse(response.body);
                reqId = data.results.request_id;
            }
        } catch (e) {
        }
        return reqId;
    }
    // 严格对齐官方 3.0.9 App 的 Header 键值顺序及特征
    get headers() {
        let token = this.loadData("token");
        let secret = "M2FmMDg1OTAzMTEwMzJlZmUwNjYwNTUwYTA1NjNhNTM="
        let now = new Date(Date.now());
        let year = now.getFullYear();
        let month = (now.getMonth() + 1).toString().padStart(2, '0');
        let day = now.getDate().toString().padStart(2, '0');
        let ts = Math.floor(now.getTime() / 1000).toString()
        if (!token) {
            token = "";
        } else {
            token = " " + token;
        }
        let sig = Convert.hmacString(
            Convert.decodeBase64(secret),
            Convert.encodeUtf8(ts),
            "sha256"
        )
        // 严格按照官方 App 的 Header 字典键顺序返回，对抗 WAF/TLS 指纹关联审计
        let h = {
            "User-Agent": "COPY/3.0.9",
            "source": "copyApp",
            "deviceinfo": this.deviceinfo,
            "dt": `${year}.${month}.${day}`,
            "platform": "3",
            "referer": "com.copymanga.app-3.0.9",
            "version": "3.0.9",
            "device": this.device,
            "pseudoid": this.pseudoid,
            "Accept": "application/json",
            "region": this.copyRegion,
            "authorization": `Token${token}`,
            "umstring": "b4c89ca4104ea9a97750314d791520ac",
            "x-auth-timestamp": ts,
            "x-auth-signature": sig,
        };
        // 实验性：虚拟IP轮换（X-Forwarded-For/X-Real-IP），默认关闭
        if (this.loadSetting('enable_virtual_ip') === "1") {
            const vip = this.virtualIp;
            if (vip) {
                h["X-Forwarded-For"] = vip;
                h["X-Real-IP"] = vip;
            }
        }
        return h;
    }
    static defaultCopyRegion = "0"
    static defaultImageQuality = "1200"
    static defaultApiUrl = 'api.copy2000.online'
    static searchApi = "/api/kb/web/searchb/comics"
    // 高级真实设备指纹池（模拟主流安卓/iOS机型，避免特征单一）
    static realDevicePool = [
        { deviceinfo: "3371150V-9327", device: "EB0O.675141.548" },
        { deviceinfo: "4482161V-8412", device: "SM-S9180.827361.012" },
        { deviceinfo: "5593272V-7523", device: "23127PN0CC.918234.331" },
        { deviceinfo: "6604383V-6634", device: "V2309A.547182.194" },
        { deviceinfo: "7712265V-3218", device: "SM-S9110.332418.905" },
        { deviceinfo: "8823374V-2564", device: "2201123C.681220.114" },
        { deviceinfo: "9934483V-7412", device: "LIO-AL00.419362.207" },
        { deviceinfo: "1045592V-1856", device: "PHK110.755014.426" },
        { deviceinfo: "2156601V-6639", device: "V2183A.890227.538" },
        { deviceinfo: "3267710V-9475", device: "GX7A4.204516.772" },
        { deviceinfo: "4378829V-3027", device: "SM-A5460.135802.649" },
        { deviceinfo: "5489938V-8145", device: "PJA110.462917.381" }
    ];
    // 真实公网IP池（海外线路）：Cloudflare/Google/Quad9/OpenDNS/Yandex/Verisign 等公开DNS任播地址
    static virtualIpPoolOverseas = [
        "1.1.1.1", "1.0.0.1", "1.1.1.2",
        "8.8.8.8", "8.8.4.4", "8.26.56.26",
        "9.9.9.9", "76.76.2.0",
        "208.67.222.222", "208.67.220.220",
        "77.88.8.8", "64.6.64.6", "91.239.100.100",
        "185.228.168.9", "146.112.61.2", "84.200.69.80"
    ];
    // 真实公网IP池（大陆线路）：114DNS/AliDNS/Baidu/DNSPod/CNNIC 等国内公开DNS地址
    static virtualIpPoolMainland = [
        "114.114.114.114", "114.114.115.115",
        "223.5.5.5", "223.6.6.6",
        "180.76.76.76", "123.125.81.6",
        "119.29.29.29", "1.2.4.8", "210.2.4.8", "101.226.4.6"
    ];
    get deviceinfo() {
        let info = this.loadData("_deviceinfo");
        if (!info) {
            let item = this.pickDeviceItem();
            info = item.deviceinfo;
            this.saveData("_deviceinfo", info);
            this.saveData("_device", item.device);
        }
        return info;
    }
    get device() {
        let dev = this.loadData("_device");
        if (!dev) {
            let item = this.pickDeviceItem();
            dev = item.device;
            this.saveData("_device", dev);
            this.saveData("_deviceinfo", item.deviceinfo);
        }
        return dev;
    }
    get virtualIp() {
        if (this.loadSetting('enable_virtual_ip') !== "1") {
            return "";
        }
        let ip = this.loadData("_virtual_ip");
        if (!ip) {
            const pool = this.copyRegion === "1"
                ? CopyManga.virtualIpPoolMainland
                : CopyManga.virtualIpPoolOverseas;
            ip = pool[Math.floor(Math.random() * pool.length)];
            this.saveData("_virtual_ip", ip);
        }
        return ip;
    }
    get pseudoid() {
        let pid = this.loadData("_pseudoid");
        if (!pid) {
            const chars = "abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789";
            pid = '';
            for (let i = 0; i < 16; i++) {
                pid += chars.charAt(Math.floor(Math.random() * chars.length));
            }
            this.saveData("_pseudoid", pid);
        }
        return pid;
    }
    get apiUrl() {
        const configured = this.loadSetting('base_url')
        // Prefer the explicit user setting / built-in host. The host reported
        // by network2 is not used: on the current network it added about 3s
        // per API request compared with the built-in host. Skipping discovery
        // also avoids an extra request every time the source starts.
        let host = typeof configured === 'string' ? configured.trim() : ''
        if (!host) host = CopyManga.defaultApiUrl
        host = host.replace(/^https?:\/\//i, '').replace(/\/+$/, '')
        return `https://${host}`
    }
    get copyRegion() {
        return this.loadSetting('region') || this.defaultCopyRegion
    }
    get imageQuality() {
        return this.loadSetting('image_quality') || this.defaultImageQuality
    }
    init() {
        this.author_path_word_dict = {}
        this._searchApiRefreshAttempted = false
    }
    /// account
    account = {
        login: async (account, pwd) => {
            let salt = Math.floor(1000 + Math.random() * 9000);
            let base64 = Convert.encodeBase64(Convert.encodeUtf8(`${pwd}-${salt}`))
            await this.throttle();
            let res = await Network.post(
                `${this.apiUrl}/api/v3/login`,
                {
                    ...this.headers,
                    "Content-Type": "application/x-www-form-urlencoded;charset=utf-8"
                },
                `username=${account}&password=${base64}\n&salt=${salt}&authorization=Token+`
            );
            if (res.status === 200) {
                let data = JSON.parse(res.body)
                let token = data.results.token
                this.saveData('token', token)
                return "ok"
            } else {
                throw `Invalid Status Code ${res.status}`
            }
        },
        logout: () => {
            this.deleteData('token')
        },
        registerWebsite: null
    }
    /// explore pages
    explore = [
        {
            title: "拷贝漫画",
            type: "multiPageComicList",
            optionList: [
                {
                    label: "排序",
                    type: "select",
                    options: [
                        "*datetime_updated-时间倒序",
                        "datetime_updated-时间正序",
                        "*popular-热度倒序",
                        "popular-热度正序",
                    ],
                },
                {
                    label: "题材",
                    type: "select",
                    options: ["-全部"].concat(
                        Object.keys(CopyManga.category_param_dict)
                            .filter(k => k !== "全部")
                            .map(k => `${k}-${k}`)
                    ),
                },
                {
                    label: "类型",
                    type: "select",
                    options: [
                        "-全部",
                        "japan-日漫",
                        "korea-韩漫",
                        "west-美漫",
                        "finish-已完结",
                    ],
                },
            ],
            load: async (page, options, filters) => {
                filters = filters || {};
                options = options || [];
                let orderingRaw = filters["排序"] ?? options[0] ?? "*datetime_updated";
                let themeName = filters["题材"] ?? options[1] ?? "";
                let top = filters["类型"] ?? options[2] ?? "";
                let theme = CopyManga.category_param_dict[themeName] || "";
                let ordering = orderingRaw.replace("*", "-");
                await this.throttle();
                let res = await Network.get(
                    `${this.apiUrl}/api/v3/comics?limit=30&offset=${(page - 1) * 30}&ordering=${ordering}&theme=${theme}&top=${top}`,
                    this.headers
                );
                if (res.status === 210) {
                    throw "210：访问过于频繁，已被官方风控限制，请等待1小时、切换海外线路或尝试点击设置里的“重置设备指纹池”";
                }
                if (res.status !== 200) {
                    throw `Invalid status code: ${res.status}`;
                }
                let data = JSON.parse(res.body);
                if (!data || !data.results || !Array.isArray(data.results.list)) {
                    throw "筛选列表返回空数据(软风控)，请稍后重试";
                }
                function parseComic(comic) {
                    if (comic["comic"] !== null && comic["comic"] !== undefined) {
                        comic = comic["comic"]
                    }
                    let tags = []
                    if (comic["theme"] !== null && comic["theme"] !== undefined) {
                        tags = comic["theme"].map(t => t["name"])
                    }
                    let author = null
                    if (Array.isArray(comic["author"]) && comic["author"].length > 0) {
                        author = comic["author"][0]["name"]
                    }
                    return {
                        id: comic["path_word"],
                        title: comic["name"],
                        subTitle: author,
                        cover: comic["cover"],
                        tags: tags,
                        description: comic["datetime_updated"]
                    }
                }
                let list = data.results.list.map(parseComic);
                let total = data.results.total || list.length;
                return {
                    comics: list,
                    maxPage: Math.max(1, Math.ceil(total / 30))
                }
            }
        }
    ]
    static category_param_dict = {
        "全部": "",
        "愛情": "aiqing",
        "歡樂向": "huanlexiang",
        "冒險": "maoxian",
        "奇幻": "qihuan",
        "百合": "baihe",
        "校园": "xiaoyuan",
        "科幻": "kehuan",
        "東方": "dongfang",
        "耽美": "danmei",
        "生活": "shenghuo",
        "格鬥": "gedou",
        "轻小说": "qingxiaoshuo",
        "悬疑": "xuanyi",
        "其他": "qita",
        "神鬼": "shengui",
        "职场": "zhichang",
        "TL": "teenslove",
        "萌系": "mengxi",
        "治愈": "zhiyu",
        "長條": "changtiao",
        "四格": "sige",
        "节操": "jiecao",
        "舰娘": "jianniang",
        "竞技": "jingji",
        "搞笑": "gaoxiao",
        "伪娘": "weiniang",
        "热血": "rexue",
        "励志": "lizhi",
        "性转换": "xingzhuanhuan",
        "彩色": "COLOR",
        "後宮": "hougong",
        "美食": "meishi",
        "侦探": "zhentan",
        "AA": "aa",
        "音乐舞蹈": "yinyuewudao",
        "魔幻": "mohuan",
        "战争": "zhanzheng",
        "历史": "lishi",
        "异世界": "yishijie",
        "惊悚": "jingsong",
        "机战": "jizhan",
        "都市": "dushi",
        "穿越": "chuanyue",
        "恐怖": "kongbu",
        "C100": "comiket100",
        "重生": "chongsheng",
        "C99": "comiket99",
        "C101": "comiket101",
        "C97": "comiket97",
        "C96": "comiket96",
        "生存": "shengcun",
        "宅系": "zhaixi",
        "武侠": "wuxia",
        "C98": "C98",
        "C95": "comiket95",
        "FATE": "fate",
        "转生": "zhuansheng",
        "無修正": "Uncensored",
        "仙侠": "xianxia",
        "LoveLive": "loveLive"
    }
    category = {
        title: "拷贝漫画",
        parts: [
            {
                name: "拷贝漫画",
                type: "fixed",
                categories: ["排行"],
                categoryParams: ["ranking"],
                itemType: "category"
            },
            {
                name: "主题",
                type: "fixed",
                categories: Object.keys(CopyManga.category_param_dict),
                categoryParams: Object.values(CopyManga.category_param_dict),
                itemType: "category"
            }
        ]
    }
    categoryComics = {
        load: async (category, param, options, page) => {
            let category_url;
            if (category === "排行" || param === "ranking") {
                category_url = `${this.apiUrl}/api/v3/ranks?limit=30&offset=${(page - 1) * 30}&_update=true&type=1&audience_type=${options[0]}&date_type=${options[1]}`
            } else {
                if (category !== undefined && category !== null) {
                    param = CopyManga.category_param_dict[category] || "";
                }
                options = options.map(e => e.replace("*", "-"))
                category_url = `${this.apiUrl}/api/v3/comics?limit=30&offset=${(page - 1) * 30}&ordering=${options[0]}&theme=${param}&top=${options[1]}`
            }
            await this.throttle();
            let res = await Network.get(
                category_url,
                this.headers
            )
            if (res.status === 210) {
                throw "210：访问过于频繁，已被官方风控限制，请等待1小时、切换海外线路或尝试点击设置里的“重置设备指纹池”";
            }
            if (res.status !== 200) {
                throw `Invalid status code: ${res.status}`
            }
            let data = JSON.parse(res.body)
            if (!data || !data.results || !Array.isArray(data.results.list)) {
                throw "分类列表返回空数据(软风控)，请稍后重试";
            }
            function parseComic(comic) {
                let sort = null
                let popular = 0
                let rise_sort = 0;
                if (comic["sort"] !== null && comic["sort"] !== undefined) {
                    sort = comic["sort"]
                    rise_sort = comic["rise_sort"]
                    popular = comic["popular"]
                }
                if (comic["comic"] !== null && comic["comic"] !== undefined) {
                    comic = comic["comic"]
                }
                let tags = []
                if (comic["theme"] !== null && comic["theme"] !== undefined) {
                    tags = comic["theme"].map(t => t["name"])
                }
                let author = null
                let author_num = 0
                if (Array.isArray(comic["author"]) && comic["author"].length > 0) {
                    author = comic["author"][0]["name"]
                    author_num = comic["author"].length
                }
                if (sort !== null) {
                    return {
                        id: comic["path_word"],
                        title: comic["name"],
                        subTitle: author,
                        cover: comic["cover"],
                        tags: tags,
                        description: `${sort} ${rise_sort > 0 ? '▲' : rise_sort < 0 ? '▽' : '-'}\n` +
                            `${author_num > 1 ? `${author} 等${author_num}位` : author}\n` +
                            `🔥${(popular / 10000).toFixed(1)}W`
                    }
                } else {
                    return {
                        id: comic["path_word"],
                        title: comic["name"],
                        subTitle: author,
                        cover: comic["cover"],
                        tags: tags,
                        description: comic["datetime_updated"]
                    }
                }
            }
            return {
                comics: data["results"]["list"].map(parseComic),
                maxPage: Math.max(1, Math.ceil((data["results"]["total"] || data["results"]["list"].length) / 30))
            }
        },
        optionList: [
            {
                label: "排序",
                options: [
                    "*datetime_updated-时间倒序",
                    "datetime_updated-时间正序",
                    "*popular-热度倒序",
                    "popular-热度正序",
                ],
                notShowWhen: null,
                showWhen: Object.keys(CopyManga.category_param_dict)
            },
            {
                label: "类型",
                options: [
                    "-全部",
                    "japan-日漫",
                    "korea-韩漫",
                    "west-美漫",
                    "finish-已完结"
                ],
                notShowWhen: null,
                showWhen: Object.keys(CopyManga.category_param_dict)
            },
            {
                label: "受众",
                options: [
                    "-全部",
                    "male-男性向",
                    "female-女性向"
                ],
                notShowWhen: null,
                showWhen: ["排行"]
            },
            {
                label: "时间",
                options: [
                    "day-日榜",
                    "week-周榜",
                    "month-月榜",
                    "total-总榜"
                ],
                notShowWhen: null,
                showWhen: ["排行"]
            }
        ]
    }
    search = {
        load: async (keyword, options, page) => {
            let author;
            if (keyword.startsWith("作者:")) {
                author = keyword.substring("作者:".length).trim();
            }
            let res;
            await this.throttle();
            if (author && author in this.author_path_word_dict) {
                let path_word = encodeURIComponent(this.author_path_word_dict[author]);
                res = await Network.get(
                    `${this.apiUrl}/api/v3/comics?limit=30&offset=${(page - 1) * 30}&ordering=-datetime_updated&author=${path_word}`,
                    this.headers
                )
            } else {
                let q_type = "";
                if (options && options[0]) {
                    q_type = options[0];
                }
                keyword = encodeURIComponent(keyword)
                if (this.loadSetting('search_api') === "webAPI" && !this._searchApiRefreshAttempted) {
                    this._searchApiRefreshAttempted = true
                    await this.refreshSearchApi()
                }
                let search_url = this.loadSetting('search_api') === "webAPI"
                    ? `${this.apiUrl}${CopyManga.searchApi}`
                    : `${this.apiUrl}/api/v3/search/comic`
                res = await Network.get(
                    `${search_url}?limit=30&offset=${(page - 1) * 30}&q=${keyword}&q_type=${q_type}`,
                    this.headers
                )
            }
            if (res.status === 210) {
                throw "210：访问过于频繁，已被官方风控限制，请等待1小时、切换海外线路或尝试点击设置里的“重置设备指纹池”";
            }
            if (res.status !== 200) {
                throw `Invalid status code: ${res.status}`
            }
            let data = JSON.parse(res.body)
            if (!data || !data.results || !Array.isArray(data.results.list)) {
                throw "搜索返回空数据(软风控)，请稍后重试";
            }
            function parseComic(comic) {
                if (comic["comic"] !== null && comic["comic"] !== undefined) {
                    comic = comic["comic"]
                }
                let tags = []
                if (comic["theme"] !== null && comic["theme"] !== undefined) {
                    tags = comic["theme"].map(t => t["name"])
                }
                let author = null
                if (Array.isArray(comic["author"]) && comic["author"].length > 0) {
                    author = comic["author"][0]["name"]
                }
                return {
                    id: comic["path_word"],
                    title: comic["name"],
                    subTitle: author,
                    cover: comic["cover"],
                    tags: tags,
                    description: comic["datetime_updated"]
                }
            }
            return {
                comics: data["results"]["list"].map(parseComic),
                maxPage: Math.max(1, Math.ceil((data["results"]["total"] || data["results"]["list"].length) / 30))
            }
        },
        optionList: [
            {
                type: "select",
                options: [
                    "-全部",
                    "name-名称",
                    "author-作者",
                    "local-汉化组"
                ],
                label: "搜索选项"
            }
        ]
    }
    favorites = {
        multiFolder: false,
        addOrDelFavorite: async (comicId, folderId, isAdding) => {
            let is_collect = isAdding ? 1 : 0
            let token = this.loadData("token");
            let reqId = await this.getReqID();
            await this.throttle();
            let comicData = await Network.get(
                `${this.apiUrl}/api/v3/comic2/${comicId}?in_mainland=true&request_id=${reqId}&platform=3`,
                this.headers
            )
            if (comicData.status === 210) {
                throw "210：访问过于频繁，已被官方风控限制，请等待1小时、切换海外线路或尝试点击设置里的“重置设备指纹池”";
            }
            if (comicData.status !== 200) {
                throw `Invalid status code: ${comicData.status}`
            }
            let comic_id = JSON.parse(comicData.body).results.comic.uuid
            await this.throttle();
            let res = await Network.post(
                `${this.apiUrl}/api/v3/member/collect/comic`,
                {
                    ...this.headers,
                    "Content-Type": "application/x-www-form-urlencoded;charset=utf-8",
                },
                `comic_id=${comic_id}&is_collect=${is_collect}&authorization=Token+${token}`
            )
            if (res.status === 401) {
                throw `Login expired`;
            }
            if (res.status === 210) {
                throw "210：操作过于频繁，已被官方风控限制，请等待1小时、切换海外线路或尝试点击设置里的“重置设备指纹池”";
            }
            if (res.status !== 200) {
                throw `Invalid status code: ${res.status}`
            }
            this._details.clear()
            return "ok"
        },
        loadComics: async (page, folder) => {
            let ordering = this.loadSetting('favorites_ordering') || '-datetime_updated';
            await this.throttle();
            var res = await Network.get(
                `${this.apiUrl}/api/v3/member/collect/comics?limit=30&offset=${(page - 1) * 30}&free_type=1&ordering=${ordering}`,
                this.headers
            )
            if (res.status === 401) {
                throw `Login expired`
            }
            if (res.status === 210) {
                throw "210：访问过于频繁，已被官方风控限制，请等待1小时、切换海外线路或尝试点击设置里的“重置设备指纹池”";
            }
            if (res.status !== 200) {
                throw `Invalid status code: ${res.status}`
            }
            let data = JSON.parse(res.body)
            function parseComic(comic) {
                if (comic["comic"] !== null && comic["comic"] !== undefined) {
                    comic = comic["comic"]
                }
                let tags = []
                if (comic["theme"] !== null && comic["theme"] !== undefined) {
                    tags = comic["theme"].map(t => t["name"])
                }
                let author = null
                if (Array.isArray(comic["author"]) && comic["author"].length > 0) {
                    author = comic["author"][0]["name"]
                }
                return {
                    id: comic["path_word"],
                    title: comic["name"],
                    subTitle: author,
                    cover: comic["cover"],
                    tags: tags,
                    description: comic["datetime_updated"]
                }
            }
            return {
                comics: data["results"]["list"].map(parseComic),
                maxPage: Math.max(1, Math.ceil((data["results"]["total"] || data["results"]["list"].length) / 30))
            }
        }
    }
    async loadDetail(id) {
        let getChapters = async (id, groups) => {
            const fetchSingle = async path => {
                const eps = new Map()
                const reqId = await this.getReqID()
                let offset = 0
                let total
                let requestedPages = 0
                do {
                    if (++requestedPages > 100) throw "Chapter directory exceeds the safety limit"
                    const query = offset === 0 ? "&in_mainland=true&request_id=" + reqId : ""
                    await this.throttle()
                    const res = await Network.get(
                        this.apiUrl + "/api/v3/comic/" + id + "/group/" + path +
                        "/chapters?limit=100&offset=" + offset + query,
                        { ...this.headers, "cache-time": "no" }
                    )
                    if (res.status === 210) throw "210：章节目录请求受限，请稍后再试"
                    if (res.status !== 200) throw "目录请求失败：HTTP " + res.status
                    const page = JSON.parse(res.body).results
                    if (!Array.isArray(page?.list)) throw "未获取到章节列表，请稍后再试"
                    total = Number(page.total ?? (offset + page.list.length))
                    if (!Number.isSafeInteger(total) || total < 0 || (page.total == null && page.list.length >= 100)) throw "Invalid chapter directory total"
                    if (!page.list.length && offset < total) throw "章节列表不完整，请稍后再试"
                    const before = eps.size
                    for (const ep of page.list) {
                        if (ep?.uuid == null || ep.uuid === "") throw "Invalid chapter identifier"
                        eps.set(ep.uuid, ep.name)
                    }
                    if (page.list.length && eps.size === before) throw "Chapter pagination repeated; please retry"
                    offset += page.list.length
                } while (offset < total)
                return eps
            }
            const keys = Object.keys(groups)
            const result = Object.create(null)
            // 一次最多两个分组，按接口给出的顺序合并，不额外并发请求同组分页。
            for (let i = 0; i < keys.length; i += 2) {
                await Promise.all(keys.slice(i, i + 2).map(async group => {
                    result[group] = await fetchSingle(groups[group].path_word)
                }))
            }
            if (this.isAppVersionAfter("1.3.0")) {
                let sortedResult = new Map();
                for (let key of keys) {
                    let name = groups[key]["name"];
                    sortedResult.set(name, result[key]);
                }
                return sortedResult;
            } else {
                let merged = new Map();
                for (let key of keys) {
                    for (let [k, v] of result[key]) {
                        merged.set(k, v);
                    }
                }
                return merged;
            }
        }
        const getFavoriteStatus = async () => {
            if (!this.loadData("token")) return false
            try {
                const res = await Promise.race([
                    Network.get(this.apiUrl + "/api/v3/comic2/" + id + "/query",
                        { ...this.headers, "cache-time": "no" }),
                    new Promise(resolve => setTimeout(() => resolve(null), 1500))
                ])
                return res?.status === 200 && JSON.parse(res.body).results?.collect != null
            } catch (_) { return false }
        }
        const reqId = await this.getReqID()
        await this.throttle()
        // 拿到分组即可请求目录，收藏状态单独等待。遇到限流立即提示。
        const favorite = getFavoriteStatus()
        const res = await Network.get(
            this.apiUrl + "/api/v3/comic2/" + id + "?in_mainland=true&request_id=" + reqId + "&platform=3",
            { ...this.headers, "cache-time": "no" }
        )
        if (res.status === 210) throw "210：漫画详情请求受限，请稍后再试"
        if (res.status !== 200) throw "详情请求失败：HTTP " + res.status
        const data = JSON.parse(res.body).results
        if (!data?.comic || !data.groups) throw "漫画详情或分组为空，请稍后再试"
        const comicData = data.comic
        let title = comicData.name;
        let cover = comicData.cover;
        let authors = comicData.author.map(e => e.name);
        if (Object.keys(this.author_path_word_dict).length > 100) {
            this.author_path_word_dict = {};
        }
        comicData.author.forEach(e => (this.author_path_word_dict[e.name] = e.path_word));
        let tags = comicData.theme.map(e => e?.name).filter(name => name !== undefined && name !== null);
        let updateTime = comicData.datetime_updated ? comicData.datetime_updated : "";
        let description = comicData.brief;
        let chapters = await getChapters(id, data.groups);
        let status = comicData.status.display;
        return {
            title: title,
            cover: cover,
            description: description,
            tags: {
                "作者": authors,
                "更新": [updateTime],
                "标签": tags,
                "状态": [status],
            },
            chapters: chapters,
            isFavorite: await favorite,
            subId: comicData.uuid
        }
    }

    _details = new Map()
    _detailScope = null
    comic = {
        loadInfo: async id => {
            const scope = JSON.stringify([this.apiUrl, this.copyRegion, this.loadData("token")])
            if (this._detailScope !== scope) {
                this._details.clear()
                this._detailScope = scope
            }
            const key = String(id)
            const cached = this._details.get(key)
            if (cached && Date.now() < cached.until) return cached.result
            const entry = { result: this.loadDetail(id), until: Infinity }
            this._details.set(key, entry)
            if (this._details.size > 12) this._details.delete(this._details.keys().next().value)
            try {
                const result = await entry.result
                entry.until = Date.now() + 30000
                return result
            } catch (error) {
                if (this._details.get(key) === entry) this._details.delete(key)
                throw error
            }
        },
        loadEp: async (comicId, epId) => {
            // Do not rotate client identity or automatically retry a rate-limited
            // or access-denied chapter. Let the user retry after the server allows it.
            const reqId = await this.getReqID();
            await this.throttle();
            const res = await Network.get(
                this.apiUrl + "/api/v3/comic/" + comicId + "/chapter2/" + epId +
                    "?in_mainland=true&request_id=" + reqId,
                { ...this.headers, "cache-time": "no" }
            );
            if (res.status === 210 || res.status === 429 || res.status === 503) {
                const retryKey = Object.keys(res.headers || {}).find(k => k.toLowerCase() === "retry-after");
                const retryHeader = retryKey ? String(res.headers[retryKey]) : "";
                let seconds = /^\d+$/.test(retryHeader) ? Number(retryHeader) : null;
                if (seconds === null && retryHeader && Number.isFinite(Date.parse(retryHeader))) {
                    seconds = Math.max(0, Math.ceil((Date.parse(retryHeader) - Date.now()) / 1000));
                }
                if (seconds === null) {
                    try {
                        const message = String(JSON.parse(res.body).message || "");
                        const match = message.match(/Expected available in\s+(\d+)\s*seconds/i);
                        if (match) seconds = Number(match[1]);
                    } catch (_) {}
                }
                throw "HTTP " + res.status + ": " + (seconds !== null && Number.isFinite(seconds)
                    ? "\u670d\u52a1\u5668\u6682\u65f6\u9650\u5236\u8bbf\u95ee\uff0c\u8bf7\u81f3\u5c11\u7b49\u5f85 " + seconds + " \u79d2\u540e\u91cd\u8bd5"
                    : "\u670d\u52a1\u5668\u6682\u65f6\u4e0d\u53ef\u7528\uff0c\u8bf7\u7a0d\u540e\u91cd\u8bd5");
            }
            if (res.status === 401 || res.status === 403) {
                throw "HTTP " + res.status + ": \u8bbf\u95ee\u53d7\u9650\uff0c\u8bf7\u786e\u8ba4\u767b\u5f55\u548c\u9605\u8bfb\u6743\u9650";
            }
            if (res.status !== 200) throw "\u7ae0\u8282\u8bf7\u6c42\u5931\u8d25\uff1aHTTP " + res.status;
            let data;
            try { data = JSON.parse(res.body); }
            catch (_) { throw "\u7ae0\u8282\u54cd\u5e94\u683c\u5f0f\u5f02\u5e38\uff0c\u8bf7\u7a0d\u540e\u91cd\u8bd5"; }
            const chapter = data?.results?.chapter;
            if (!Array.isArray(chapter?.contents) || !chapter.contents.length) {
                throw "\u7ae0\u8282\u5185\u5bb9\u4e0d\u53ef\u7528\uff0c\u8bf7\u786e\u8ba4\u9605\u8bfb\u6743\u9650\u6216\u7a0d\u540e\u91cd\u8bd5";
            }
            const imagesUrls = chapter.contents.map(e => e?.url);
            const orders = chapter.words;
            if (imagesUrls.some(url => typeof url !== "string" || !url) || !Array.isArray(orders) || orders.length !== imagesUrls.length) {
                throw "\u7ae0\u8282\u9875\u9762\u6570\u636e\u4e0d\u5b8c\u6574";
            }
            const hdImagesUrls = imagesUrls.map(url => url.replace(/([./])c\d+x\.[a-zA-Z]+$/, "$1c" + this.imageQuality + "x.webp"));
            const images = new Array(hdImagesUrls.length).fill("");
            for (let i = 0; i < hdImagesUrls.length; i++) {
                const order = Number(orders[i]);
                if (!Number.isInteger(order) || order < 0 || order >= images.length || images[order]) {
                    throw "\u7ae0\u8282\u9875\u9762\u987a\u5e8f\u5f02\u5e38";
                }
                images[order] = hdImagesUrls[i];
            }
            return { images };
        },
        loadComments: async (comicId, subId, page, replyTo) => {
            let url = `${this.apiUrl}/api/v3/comments?comic_id=${subId}&limit=20&offset=${(page - 1) * 20}`;
            if (replyTo) {
                url = url + `&reply_id=${replyTo}&_update=true`;
            }
            await this.throttle();
            let res = await Network.get(
                url,
                this.headers,
            );
            if (res.status === 210) {
                throw "210：评论加载频繁，请尝试点击设置里的“重置设备指纹池”";
            }
            if (res.status !== 200) {
                throw `Invalid status code: ${res.status}`;
            }
            let data = JSON.parse(res.body);
            let total = data.results.total;
            return {
                comments: data.results.list.map(e => {
                    return {
                        userName: replyTo ? `${e.user_name}  👉  ${e.parent_user_name}` : e.user_name,
                        avatar: e.user_avatar,
                        content: e.comment,
                        time: e.create_at,
                        replyCount: e.count,
                        id: e.id,
                    }
                }),
                maxPage: Math.max(1, Math.ceil(total / 20)),
            }
        },
        sendComment: async (comicId, subId, content, replyTo) => {
            let token = this.loadData("token");
            if (!token) {
                throw "未登录"
            }
            if (!replyTo) {
                replyTo = '';
            }
            await this.throttle();
            let res = await Network.post(
                `${this.apiUrl}/api/v3/member/comment`,
                {
                    ...this.headers,
                    "Content-Type": "application/x-www-form-urlencoded;charset=utf-8",
                },
                `comic_id=${subId}&comment=${encodeURIComponent(content)}&reply_id=${replyTo}`,
            );
            if (res.status === 401) {
                throw `Login expired`;
            }
            if (res.status === 210) {
                throw "210：发送评论过于频繁，请尝试点击设置里的“重置设备指纹池”";
            }
            if (res.status !== 200) {
                throw `Invalid status code: ${res.status}`;
            } else {
                return "ok"
            }
        },
        loadChapterComments: async (comicId, epId, page, replyTo) => {
            let url = `${this.apiUrl}/api/v3/roasts?chapter_id=${epId}&limit=20&offset=${(page - 1) * 20}`;
            await this.throttle();
            let res = await Network.get(
                url,
                this.headers,
            );
            if (res.status === 210) {
                throw "210：吐槽加载频繁，请尝试点击设置里的“重置设备指纹池”";
            }
            if (res.status !== 200) {
                throw `Invalid status code: ${res.status}`;
            }
            let data = JSON.parse(res.body);
            let total = data.results.total;
            return {
                comments: data.results.list.map(e => {
                    return {
                        userName: e.user_name,
                        avatar: e.user_avatar,
                        content: e.comment,
                        time: e.create_at,
                        replyCount: null,
                        id: null,
                    }
                }),
                maxPage: Math.max(1, Math.ceil(total / 20)),
            }
        },
        sendChapterComment: async (comicId, epId, content, replyTo) => {
            let token = this.loadData("token");
            if (!token) {
                throw "未登录"
            }
            await this.throttle();
            let res = await Network.post(
                `${this.apiUrl}/api/v3/member/roast`,
                {
                    ...this.headers,
                    "Content-Type": "application/x-www-form-urlencoded;charset=utf-8",
                },
                `chapter_id=${epId}&roast=${encodeURIComponent(content)}`,
            );
            if (res.status === 401) {
                throw `Login expired`;
            }
            if (res.status === 210) {
                throw "210：评论过于频繁，请尝试点击设置里的“重置设备指纹池”";
            }
            if (res.status !== 200) {
                throw `Invalid status code: ${res.status}`;
            } else {
                return "ok"
            }
        },
        onClickTag: (namespace, tag) => {
            if (namespace === "标签") {
                return {
                    action: 'category',
                    keyword: `${tag}`,
                    param: null,
                }
            }
            if (namespace === "作者") {
                return {
                    action: 'search',
                    keyword: `${namespace}:${tag}`,
                    param: null,
                }
            }
            throw "未支持此类Tag检索"
        }
    }
    settings = {
        favorites_ordering: {
            title: "收藏排序方式",
            type: "select",
            options: [
                {
                    value: '-datetime_updated',
                    text: '更新时间'
                },
                {
                    value: '-datetime_modifier',
                    text: '收藏时间'
                },
                {
                    value: '-datetime_browse',
                    text: '阅读时间'
                }
            ],
            default: '-datetime_updated',
        },
        //====修改====新增设置项：每章节自动重置指纹开关，放在callback项之前！
        auto_reset_finger_every_ep:{
            title:"每切换章节强制重置设备指纹(谨慎开启)",
            type:"select",
            options:[
                {value:"0",text:"关闭(仅风控210才自动重置)"},
                {value:"1",text:"开启，每一章都重置指纹"}
            ],
            default:"0"
        },
        enable_virtual_ip: {
            title: "虚拟IP轮换(实验性,默认关闭)",
            type: "select",
            options: [
                {value:"0",text:"关闭(推荐，官方App不带虚拟IP)"},
                {value:"1",text:"开启，每次重置指纹同时换虚拟IP"}
            ],
            default: "0"
        },
        //====结束修改====
        region: {
            title: "CDN线路",
            type: "select",
            options: [
                {
                    value: "0",
                    text: '海外线路 (推荐防风控)'
                },
                {
                    value: "1",
                    text: '大陆线路'
                }
            ],
            default: CopyManga.defaultCopyRegion,
        },
        image_quality: {
            title: "图片质量",
            type: "select",
            options: [
                {
                    value: '800',
                    text: '低 (800)'
                },
                {
                    value: '1200',
                    text: '中 (1200)'
                },
                {
                    value: '1500',
                    text: '高 (1500)'
                }
            ],
            default: CopyManga.defaultImageQuality,
        },
        search_api: {
            title: "搜索方式",
            type: "select",
            options: [
                {
                    value: 'baseAPI',
                    text: '基础API'
                },
                {
                    value: 'webAPI',
                    text: '网页端API'
                }
            ],
            default: 'baseAPI'
        },
        base_url: {
            title: "API地址",
            type: "input",
            validator: '^(?!:\\/\\/)(?=.{1,253})([a-zA-Z0-9]([a-zA-Z0-9-]{0,61}[a-zA-Z0-9])?\\.)+[a-zA-Z]{2,}$',
            default: CopyManga.defaultApiUrl,
        },
        //【重要】callback类型设置必须放在settings对象的最后！！
        clear_device_info: {
            title: "重置设备指纹池",
            type: "callback",
            buttonText: "点击切换真实设备指纹",
            callback: () => {
                this.deleteData("_deviceinfo");
                this.deleteData("_device");
                this.deleteData("_pseudoid");
                this.deleteData("_virtual_ip");
                this.deleteData("_exclude_deviceinfo");
                this.deleteData("_exclude_device");
                this.deleteData("_blocked_deviceinfos");
            }
        },
    }
    isAppVersionAfter(target) {
        let current = APP.version
        let targetArr = target.split('.')
        let currentArr = current.split('.')
        for (let i = 0; i < 3; i++) {
            if (parseInt(currentArr[i]) < parseInt(targetArr[i])) {
                return false
            }
        }
        return true
    }
    async refreshSearchApi() {
        try {
            let url = "https://www.copy20.com/search"
            let res = await fetch(url)
            let searchApi = ""
            if (res.status === 200) {
                let text = await res.text()
                let match = text.match(/const countApi = "([^"]+)"/)
                if (match && match[1]) {
                    CopyManga.searchApi = match[1]
                }
            }
        } catch (e) {
            // 网络抖动时静默跳过, 保持默认 searchApi, 避免 init 产生未处理异常
        }
    }
}

/**
Palsona Twitch Badge JS library for use in widgets and overlays
By: WolfwithSword
Palsonas by: Hoopy & HellPing
**/

class PalsonaLib {
    BASE_URL = "https://storage.googleapis.com/minawan-pics.firebasestorage.app";
    FILENAME = "api.json";
    API_URL = "https://mascot.mounthoodsoftware.club";

    /**
     * @param {string} palsonaType community slug, e.g., "minawan", "shoominion", "wormpal"
     * @param {object} [options]
     * @param {"all"|"legacy"|"single"} [options.mode="all"] "all" loads the whole community upfront from API via fetchPalsonas(),
     *   "legacy" does the same from the older source api.json,
     *   "single" fetches each user on first lookup per, and caches them
     * @param {string} [options.apiUrl] Palsona API base url, defaults to API_URL
     */
    constructor(palsonaType, options = {}) {
        this.palsonaType = palsonaType;
        this.mode = options.mode ?? "all";
        this.apiUrl = options.apiUrl?.replace(/\/+$/, "") ?? this.API_URL;
        this.palsonaData = {};
        this.twitchIds = {};
        this.pending = {};
    }

    getUrl() {
        return `${this.BASE_URL}/${this.palsonaType}/${this.FILENAME}`;
    }

    /**
     * Loads every approved palsona for the community into the cache, call again to refresh.
     * In "single" mode it clears the cache instead, so users get fetched fresh on their next lookup.
     */
    async fetchPalsonas() {
        if (this.mode === "single") {
            this.clearCache();
            return;
        }

        if (!this.palsonaType) return;
        let sonas = this.mode === "legacy" ? await this.get(this.getUrl()) : await this.apiGet(`/palsonas/${this.palsonaType}`);

        if (sonas == null) {
            console.log("Could not load any palsonas. Not found.");
            return;
        }

        this.clearCache();
        sonas.forEach(item => this.store(item));
        console.log(`Loaded ${Object.keys(this.palsonaData).length} palsonas`);
    }

    /**
     * Cached palsona for a twitch username, or undefined if not loaded or not found.
     * In "single" mode an unknown user gets looked up in the background, so it's undefined
     * on their first call and ready on the next.
     */
    getPalsona(username, twitchId) {
        const name = username.toLowerCase();

        if (this.mode === "single" && !(name in this.palsonaData)) {
            this.lookupPalsona(username, twitchId).catch(err => console.log(err));
        }

        return this.palsonaData[name] ?? undefined;
    }

    /**
     * Palsona for a twitch user, fetching and caching it in "single" mode.
     * Pass the twitch user id when you have it (e.g., from a chat message), it survives renames.
     * Otherwise, twitch *username* will be checked. Not the DisplayName, but in some cases, can still be used if it matches.
     * @returns {Promise<object|undefined>}
     */
    async lookupPalsona(username, twitchId) {
        if (this.mode !== "single") return this.palsonaData[username.toLowerCase()] ?? undefined;

        const key = twitchId ? `id:${twitchId}` : username.toLowerCase();
        const cachedName = twitchId ? this.twitchIds[twitchId] : key;

        if (cachedName !== undefined && cachedName in this.palsonaData) return this.palsonaData[cachedName] ?? undefined;

        const path = twitchId ? `twitch/${encodeURIComponent(twitchId)}` : `twitch/username/${encodeURIComponent(key)}`;
        this.pending[key] ??= this.apiGet(`/palsonas/${this.palsonaType}/${path}`)
            .then(item => this.storeLookup(item, username, twitchId))
            .finally(() => delete this.pending[key]);
        return await this.pending[key];
    }

    clearCache() {
        this.palsonaData = {};
        this.twitchIds = {};
    }

    /**
     * Every approved palsona in the community straight from API, bypasses cache
     */
    async getCommunityPalsonas() {
        const sonas = await this.apiGet(`/palsonas/${this.palsonaType}`);
        return sonas?.filter(item => item.approved && item.twitchUsername).map(item => this.toTwitch(item)) ?? [];
    }

    /**
     * Community slug for a twitch channel, e.g., to pick palsonaType from the overlay's channel.
     * @returns {Promise<string|undefined>}
     */
    static async findCommunity(twitchChannel, apiUrl) {
        const channel = twitchChannel.toLowerCase();
        const communities = await PalsonaLib.getCommunities(apiUrl);
        return communities.find(community => community.twitchChannel?.toLowerCase() === channel)?.slug;
    }

    /**
     * All communities as [{ slug, twitchChannel }]
     */
    static async getCommunities(apiUrl) {
        return await new PalsonaLib(null, { apiUrl }).apiGet("/communities") ?? [];
    }

    /**
     * Default/Generic image url for a community slug, e.g., "minawan", or empty string if it has none
     * @returns {Promise<string>}
     */
    static async getDefaultPalsona(slug) {
        const lib = new PalsonaLib(null);
        const meta = await lib.get(`${lib.BASE_URL}/meta.json`);
        const community = Object.values(meta?.channels ?? {}).find(channel => channel.slug === slug);
        return community?.genericImageUrl ?? "";
    }

    storeLookup(item, username, twitchId) {
        if (item === undefined) return undefined;

        const sona = item ? this.store(item) : null;
        const name = sona?.twitchUsername.toLowerCase() ?? username.toLowerCase();

        if (sona === null) this.palsonaData[name] = null;
        if (twitchId) this.twitchIds[twitchId] = name;
        return sona ?? undefined;
    }

    store(item) {
        if (!item.approved || !item.twitchUsername) return null;

        const sona = this.toTwitch(item);
        this.palsonaData[sona.twitchUsername.toLowerCase()] = sona;

        if (sona.twitchId) this.twitchIds[sona.twitchId] = sona.twitchUsername.toLowerCase();
        return sona;
    }

    toTwitch(item) {
        return {
            id: item.id,
            twitchId: item.twitchId,
            twitchUsername: item.twitchUsername,
            twitchDisplayName: item.twitchDisplayName,
            png64: item.png64,
            png256: item.png256,
            png512: item.png512,
            avif64: item.avif64,
            avif256: item.avif256,
            avif512: item.avif512,
            original: item.original
        };
    }

    async apiGet(path) {
        if (!this.apiUrl) throw new Error("PalsonaLib: apiUrl option is required for API lookups");
        return await this.get(`${this.apiUrl}${path}`);
    }

    async get(URL) {
        return await fetch(URL)
            .then(async res => {
                if (!res.ok) return null;
                return res.json();
            })
            .catch(error => undefined);
    }
}

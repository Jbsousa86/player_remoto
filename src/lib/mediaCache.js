const CACHE_PREFIX = 'player-media-v1:';
const CACHE_INDEX_PREFIX = 'player-media-index-v1:';
const MAX_CACHE_BYTES = 2 * 1024 * 1024 * 1024;
const MAX_PARALLEL_DOWNLOADS = 2;
const MEDIA_DOWNLOAD_TIMEOUT_MS = 10 * 60 * 1000;
const CACHE_OPERATION_TIMEOUT_MS = 15000;

const withTimeout = (promise, timeoutMs, message) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(message)), timeoutMs);
    Promise.resolve(promise).then(
        value => { clearTimeout(timer); resolve(value); },
        error => { clearTimeout(timer); reject(error); }
    );
});

const isCacheableMedia = (item) =>
    item && ['image', 'video'].includes(item.type) && typeof item.url === 'string' && /^https?:\/\//i.test(item.url);

const cacheKeyForUrl = (rawUrl) => {
    try {
        const url = new URL(rawUrl);
        url.hash = '';
        return url.href;
    } catch {
        return rawUrl;
    }
};

const isHandledByWorkbox = (rawUrl) => {
    try {
        const url = new URL(rawUrl);
        return url.hostname === 'images.unsplash.com' || /\.(?:png|jpg|jpeg|svg|gif|webp|avif|bmp|tiff|ico|mp4|webm|ogg|ogv|mov|m4v|mkv|avi)$/i.test(url.pathname);
    } catch {
        return false;
    }
};

const consumeResponseBody = async (response) => {
    if (response.body?.getReader) {
        const reader = response.body.getReader();
        while (true) {
            const { done } = await reader.read();
            if (done) break;
        }
        return;
    }
    await response.arrayBuffer();
};

const waitForCacheEntry = async (cache, cacheKey, expectedSize) => {
    const deadline = Date.now() + CACHE_OPERATION_TIMEOUT_MS;
    while (Date.now() < deadline) {
        const response = await cache.match(cacheKey);
        if (response?.status === 200) {
            const cachedSize = Number(response.headers.get('content-length')) || 0;
            if (!expectedSize || !cachedSize || cachedSize === expectedSize) return true;
        }
        await new Promise(resolve => setTimeout(resolve, 250));
    }
    return false;
};

// Share the Workbox cache so prefetched media is available to the service worker.
const cacheNameFor = () => CACHE_PREFIX.slice(0, -1);
const indexKeyFor = (screenId) => `${CACHE_INDEX_PREFIX}${screenId}`;

const readIndex = (screenId) => {
    try {
        const parsed = JSON.parse(localStorage.getItem(indexKeyFor(screenId)) || '{}');
        if (!parsed || typeof parsed !== 'object') return {};
        return Object.entries(parsed).reduce((normalized, [url, record]) => {
            normalized[cacheKeyForUrl(url)] = record;
            return normalized;
        }, {});
    } catch {
        return {};
    }
};

const writeIndex = (screenId, index) => localStorage.setItem(indexKeyFor(screenId), JSON.stringify(index));

export const mediaCache = {
    async syncPlaylist(screenId, playlist, onProgress = () => {}) {
        if (!screenId || !('caches' in window)) return { supported: false, cached: 0, failed: 0 };

        onProgress({ phase: 'checking', completed: 0, failed: 0, total: 0, active: [], errors: [] });
        // Persistence is best effort. Do not block playlist preparation on a browser prompt/API.
        try { navigator.storage?.persist?.().catch(() => {}); } catch { /* unsupported */ }

        const cache = await withTimeout(caches.open(cacheNameFor(screenId)), CACHE_OPERATION_TIMEOUT_MS, 'O navegador demorou para abrir o cache de mídias');
        const current = new Map((playlist || []).filter(isCacheableMedia).map(item => [cacheKeyForUrl(item.url), item]));
        const index = readIndex(screenId);
        const existingRequests = await withTimeout(cache.keys(), CACHE_OPERATION_TIMEOUT_MS, 'O navegador demorou para consultar o cache de mídias');
        const existingUrls = new Set(existingRequests.map(request => cacheKeyForUrl(request.url)));
        let cachedBytes = Object.values(index).reduce((total, record) => total + (record.bytes || 0), 0);

        const pending = [...current.values()].filter(item => !existingUrls.has(item.url));
        onProgress({
            phase: 'downloading', completed: 0, failed: 0, total: pending.length, assets: current.size,
            cachedCount: existingUrls.size, cachedBytes, active: [], errors: [],
        });
        let cursor = 0;
        let completed = 0;
        let failed = 0;
        const errors = [];
        const activeDownloads = new Map();
        let reservedBytes = cachedBytes;
        let byteBudget = MAX_CACHE_BYTES;
        try {
            const estimate = await withTimeout(navigator.storage?.estimate?.() || Promise.resolve(null), 3000, 'Estimativa de espaço indisponível');
            if (estimate?.quota && Number.isFinite(estimate.usage)) {
                byteBudget = Math.min(byteBudget, cachedBytes + Math.max(0, (estimate.quota - estimate.usage) * 0.7));
            }
        } catch {
            // Use the fixed safety limit when the browser does not expose quota estimates.
        }

        const worker = async () => {
            while (cursor < pending.length) {
                const item = pending[cursor++];
                let reservation = 0;
                let timedOut = false;
                const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
                const timeout = setTimeout(() => {
                    timedOut = true;
                    controller?.abort();
                }, MEDIA_DOWNLOAD_TIMEOUT_MS);
                let media = item.url;
                try {
                    const parsedUrl = new URL(item.url);
                    parsedUrl.search = '';
                    media = `${parsedUrl.host}${parsedUrl.pathname}`;
                } catch {
                    media = 'URL inválida';
                }
                activeDownloads.set(item.url, media);
                onProgress({ phase: 'downloading', completed, failed, total: pending.length, cachedCount: existingUrls.size + completed, cachedBytes, active: [...activeDownloads.values()], errors: errors.slice(-10) });
                try {
                    let stored = false;
                    let lastError;
                    let mediaSize = 0;
                    for (let attempt = 1; attempt <= 3 && !stored; attempt += 1) {
                        try {
                            const response = await fetch(item.url, { mode: 'cors', credentials: 'omit', ...(controller ? { signal: controller.signal } : {}) });
                            if (!response.ok || response.type === 'opaque') throw new Error(`HTTP ${response.status || 'opaque'}`);
                            mediaSize = Number(response.headers.get('content-length')) || mediaSize;
                            if (mediaSize && !reservation) {
                                if (reservedBytes + mediaSize > byteBudget) throw new Error('Espaço local disponível insuficiente para esta mídia');
                                reservation = mediaSize;
                                reservedBytes += reservation;
                            }
                            const cacheKey = cacheKeyForUrl(item.url);
                            const serviceWorkerHandlesMedia = Boolean(navigator.serviceWorker?.controller) && isHandledByWorkbox(item.url);
                            if (serviceWorkerHandlesMedia) {
                                // Workbox owns writes to its runtime cache. Drain the page's
                                // response and wait for Workbox instead of racing a second put.
                                await consumeResponseBody(response);
                                if (!await waitForCacheEntry(cache, cacheKey, mediaSize)) {
                                    throw new Error('O service worker não confirmou o vídeo no cache');
                                }
                            } else {
                                await cache.put(cacheKey, response);
                            }
                            index[cacheKey] = { bytes: mediaSize, type: item.type, cachedAt: Date.now() };
                            cachedBytes += mediaSize;
                            completed += 1;
                            stored = true;
                        } catch (error) {
                            lastError = error;
                            if (attempt < 3 && !timedOut && !String(error?.message || error).includes('Espaço local disponível insuficiente')) {
                                await new Promise(resolve => setTimeout(resolve, attempt * 1000));
                            } else {
                                throw error;
                            }
                        }
                    }
                    if (!stored) throw lastError || new Error('Não foi possível armazenar a mídia');
                } catch (error) {
                    reservedBytes -= reservation;
                    failed += 1;
                    const message = timedOut ? 'Tempo limite de 10 minutos excedido' : String(error?.message || error).slice(0, 180);
                    errors.push({ media, message });
                    console.warn('Falha ao armazenar mídia para uso offline:', item.url, error);
                } finally {
                    clearTimeout(timeout);
                    activeDownloads.delete(item.url);
                }
                onProgress({ phase: 'downloading', completed, failed, total: pending.length, cachedCount: existingUrls.size + completed, cachedBytes, active: [...activeDownloads.values()], errors: errors.slice(-10) });
            }
        };

        await Promise.all(Array.from({ length: Math.min(MAX_PARALLEL_DOWNLOADS, pending.length) }, worker));
        writeIndex(screenId, index);
        return { supported: true, cached: completed, failed, total: pending.length, assets: current.size, errors: errors.slice(-10) };
    },

    async pruneToPlaylist(screenId, playlist) {
        if (!screenId || !('caches' in window)) return;
        const keep = new Set((playlist || []).filter(isCacheableMedia).map(item => cacheKeyForUrl(item.url)));
        const cache = await withTimeout(caches.open(cacheNameFor()), CACHE_OPERATION_TIMEOUT_MS, 'O navegador demorou para abrir o cache de mídias');
        const index = readIndex(screenId);
        for (const request of await withTimeout(cache.keys(), CACHE_OPERATION_TIMEOUT_MS, 'O navegador demorou para consultar o cache de mídias')) {
            const cacheKey = cacheKeyForUrl(request.url);
            if (!keep.has(cacheKey)) {
                await cache.delete(request);
                delete index[cacheKey];
            }
        }
        writeIndex(screenId, index);
    },

    async clear(screenId) {
        if (!screenId || !('caches' in window)) return;
        await Promise.all([cacheNameFor(), 'images-cache', 'videos-cache'].map(name => caches.delete(name)));
        localStorage.removeItem(indexKeyFor(screenId));
    },

    async getStatus(screenId) {
        if (!screenId || !('caches' in window)) return { count: 0, bytes: 0 };
        const cache = await withTimeout(caches.open(cacheNameFor()), CACHE_OPERATION_TIMEOUT_MS, 'O navegador demorou para abrir o cache de mídias');
        const requests = await withTimeout(cache.keys(), CACHE_OPERATION_TIMEOUT_MS, 'O navegador demorou para consultar o cache de mídias');
        const index = readIndex(screenId);
        return {
            count: requests.length,
            bytes: requests.reduce((sum, request) => sum + (index[request.url]?.bytes || 0), 0),
        };
    },
};

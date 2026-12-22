(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./helpers.js'));
    }
    else {
        root.DiskHogCacheModule = factory(root.DiskHogHelpers);
    }
})(typeof self !== 'undefined' ? self : this, function (helpers) {
    'use strict';

    const DEFAULT_FRESH_MS = 10 * 60 * 1000;
    const DEFAULT_MAX_ENTRIES = 4000;
    const DEFAULT_MAX_AGE_MS = 7 * 24 * 60 * 60 * 1000;

    function createCache(options) {
        const settings = options || {};
        const readStorage = settings.readStorage;
        const writeStorage = settings.writeStorage;
        const storageKey = settings.storageKey || helpers.STORAGE_KEYS.sizeCache;
        const freshMs = settings.freshMs > 0 ? settings.freshMs : DEFAULT_FRESH_MS;
        const maxEntries = settings.maxEntries > 0 ? settings.maxEntries : DEFAULT_MAX_ENTRIES;
        const maxAgeMs = settings.maxAgeMs > 0 ? settings.maxAgeMs : DEFAULT_MAX_AGE_MS;
        const nowFn = typeof settings.now === 'function' ? settings.now : Date.now;

        let entries = new Map();
        let timer = null;

        function pruneOptions() {
            return {maxEntries: maxEntries, maxAgeMs: maxAgeMs, now: nowFn()};
        }

        async function load() {
            if (typeof readStorage !== 'function') {
                return;
            }
            const raw = await readStorage(storageKey, {});
            const pruned = helpers.pruneCache(raw && typeof raw === 'object' ? raw : {}, pruneOptions());
            entries = new Map(Object.keys(pruned).map(function (key) {
                return [key, pruned[key]];
            }));
        }

        async function saveNow() {
            if (typeof writeStorage !== 'function') {
                return;
            }
            const plain = {};
            entries.forEach(function (value, key) {
                plain[key] = value;
            });
            const pruned = helpers.pruneCache(plain, pruneOptions());
            entries = new Map(Object.keys(pruned).map(function (key) {
                return [key, pruned[key]];
            }));
            await writeStorage(storageKey, pruned);
        }

        function scheduleSave() {
            if (timer) {
                clearTimeout(timer);
            }
            timer = setTimeout(function () {
                timer = null;
                saveNow();
            }, 400);
        }

        function set(path, size, at) {
            if (!path || !Number.isFinite(size) || size < 0) {
                return;
            }
            entries.set(path, {size: size, at: at});
        }

        function get(path) {
            const cached = entries.get(path);
            if (!cached || !Number.isFinite(cached.size) || !Number.isFinite(cached.at)) {
                return null;
            }
            return cached;
        }

        function isFresh(path) {
            const cached = get(path);
            return Boolean(cached && nowFn() - cached.at <= freshMs);
        }

        function applyTo(list, forceRefresh) {
            const now = nowFn();
            for (let i = 0; i < list.length; i += 1) {
                const entry = list[i];
                if (entry.type === 'symlink' && entry.state === 'done') {
                    continue;
                }
                const cached = get(entry.path);
                if (!cached) {
                    continue;
                }
                entry.size = cached.size;
                entry.cachedAt = cached.at;
                entry.state = 'cached';
                if (!forceRefresh && now - cached.at <= freshMs) {
                    entry.state = 'done';
                }
            }
        }

        function removeSubtree(path) {
            const normalized = helpers.normalizePath(path);
            const prefix = normalized === '/' ? '/' : normalized + '/';
            let changed = false;
            entries.forEach(function (value, key) {
                if (key === normalized || key.startsWith(prefix)) {
                    entries.delete(key);
                    changed = true;
                }
            });
            if (changed) {
                scheduleSave();
            }
        }

        return {
            load: load,
            saveNow: saveNow,
            scheduleSave: scheduleSave,
            set: set,
            get: get,
            isFresh: isFresh,
            applyTo: applyTo,
            removeSubtree: removeSubtree
        };
    }

    return {createCache: createCache};
});

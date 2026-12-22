'use strict';

const assert = require('assert');
const diskHogCache = require('../resources/js/cache.js');

let checks = 0;
function check(actual, expected, label) {
    assert.deepStrictEqual(actual, expected, label);
    checks += 1;
}

async function run() {
    const store = {};
    const cache = diskHogCache.createCache({
        helpers: require('../resources/js/helpers.js'),
        storageKey: 'test.cache',
        readStorage: async function (key, fallback) {
            return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : fallback;
        },
        writeStorage: async function (key, value) {
            store[key] = value;
        },
        now: function () {
            return 1000000;
        }
    });

    check(cache.get('/x'), null, 'empty cache get');
    cache.set('/x/dir', 4096, 999000);
    cache.set('/bad', -1, 999000);
    cache.set('/nan', NaN, 999000);
    check(cache.get('/x/dir'), {size: 4096, at: 999000}, 'set then get');
    check(cache.get('/bad'), null, 'negative size rejected');
    check(cache.get('/nan'), null, 'NaN size rejected');

    const entries = [
        {path: '/x/dir', type: 'directory', size: null, state: 'measuring'},
        {path: '/x/link', type: 'symlink', size: 8, state: 'done'},
        {path: '/x/miss', type: 'file', size: null, state: 'measuring'}
    ];
    cache.set('/x/link', 8, 999000);
    cache.applyTo(entries, false);
    check(entries[0].state, 'done', 'fresh cache applies as done');
    check(entries[0].size, 4096, 'fresh cache size');
    check(entries[0].cachedAt, 999000, 'cachedAt recorded');
    check(entries[2].state, 'measuring', 'cache miss untouched');

    const stale = [{path: '/x/dir', type: 'directory', size: null, state: 'measuring'}];
    cache.applyTo(stale, true);
    check(stale[0].state, 'cached', 'forced refresh applies as cached');
    cache.applyTo(stale, false);
    check(stale[0].state, 'done', 'unforced fresh applies as done');

    cache.set('/x/dir/sub', 100, 999500);
    cache.set('/other', 5, 999500);
    cache.removeSubtree('/x/dir');
    check(cache.get('/x/dir'), null, 'subtree root removed');
    check(cache.get('/x/dir/sub'), null, 'subtree child removed');
    check(cache.get('/other'), {size: 5, at: 999500}, 'outside subtree kept');

    await cache.saveNow();
    check(store['test.cache']['/other'], {size: 5, at: 999500}, 'saveNow writes storage');

    const reloaded = diskHogCache.createCache({
        helpers: require('../resources/js/helpers.js'),
        storageKey: 'test.cache',
        readStorage: async function (key, fallback) {
            return Object.prototype.hasOwnProperty.call(store, key) ? store[key] : fallback;
        },
        writeStorage: async function (key, value) {
            store[key] = value;
        },
        now: function () {
            return 1000000;
        }
    });
    await reloaded.load();
    check(reloaded.get('/other'), {size: 5, at: 999500}, 'load restores cache');
    check(reloaded.get('/x/dir'), null, 'load does not resurrect removed');

    // isFresh drives idle pre-warm skipping (now = 1000000, freshMs default 10 min)
    const warm = diskHogCache.createCache({
        helpers: require('../resources/js/helpers.js'),
        storageKey: 'test.cache',
        readStorage: async function (key, fallback) { return fallback; },
        writeStorage: async function () {},
        now: function () { return 1000000; }
    });
    warm.set('/fresh', 10, 1000000 - 60000);
    warm.set('/stale', 10, 1000000 - 700000);
    check(warm.isFresh('/fresh'), true, 'fresh within window');
    check(warm.isFresh('/stale'), false, 'stale outside window');
    check(warm.isFresh('/missing'), false, 'missing is not fresh');

    console.log('All cache tests passed (' + checks + ' assertions).');
}

run().catch(function (error) {
    console.error(error);
    process.exit(1);
});

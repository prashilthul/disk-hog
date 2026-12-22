'use strict';

const assert = require('assert');
const render = require('../resources/js/render.js');

let checks = 0;
function check(actual, expected, label) {
    assert.deepStrictEqual(actual, expected, label);
    checks += 1;
}

const metrics = {maxSize: 2048, totalSize: 4096};

check(render.iconNameFor({type: 'directory'}), 'folder', 'dir icon');
check(render.iconNameFor({type: 'symlink'}), 'symlink', 'symlink icon');
check(render.iconNameFor({type: 'file'}), 'file', 'file icon');
check(render.iconNameFor({type: 'other'}), 'other', 'other icon');

check(render.rowModel({state: 'measuring', size: null}, metrics), {
    sizeText: 'measuring…',
    shareText: '—',
    fillPercent: 100,
    skeleton: true,
    note: '',
    noteTitle: '',
    sizeTitle: ''
}, 'measuring model');

check(render.rowModel({state: 'done', size: 2048, warning: ''}, metrics), {
    sizeText: '2.0 KB',
    shareText: '50.0%',
    fillPercent: 100,
    skeleton: false,
    note: '',
    noteTitle: '',
    sizeTitle: ''
}, 'done model');

const warned = render.rowModel({state: 'done', size: 1024, warning: 'du: denied'}, metrics);
check(warned.note, 'warning', 'done with warning notes');
check(warned.noteTitle, 'du: denied', 'warning title');
check(warned.fillPercent, 50, 'fill relative to max');

check(render.rowModel({state: 'cached', size: 1024}, metrics), {
    sizeText: '1.0 KB',
    shareText: '25.0%',
    fillPercent: 50,
    skeleton: false,
    note: '',
    noteTitle: '',
    sizeTitle: 'Cached size · refreshing in background'
}, 'cached model');

check(render.rowModel({state: 'timeout', size: null, error: 'Timed out after 60s'}, metrics), {
    sizeText: 'Timed out',
    shareText: '—',
    fillPercent: 0,
    skeleton: false,
    note: 'warning',
    noteTitle: 'Timed out after 60s',
    sizeTitle: ''
}, 'timeout model');

const errored = render.rowModel({state: 'error', size: null, error: 'Permission denied'}, metrics);
check(errored.sizeText, 'Unreadable', 'error text');
check(errored.noteTitle, 'Permission denied', 'error title');

const cancelled = render.rowModel({state: 'cancelled', size: null}, metrics);
check(cancelled.sizeText, '—', 'cancelled text');
check(cancelled.skeleton, false, 'cancelled not skeleton');

const tiny = render.rowModel({state: 'done', size: 1}, metrics);
check(tiny.fillPercent, 1, 'tiny fill floored at 1');

console.log('All render tests passed (' + checks + ' assertions).');

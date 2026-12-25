'use strict';

const assert = require('assert');
const h = require('../resources/js/helpers.js');

let checks = 0;
function check(actual, expected, label) {
    assert.deepStrictEqual(actual, expected, label);
    checks += 1;
}

// formatBytes
check(h.formatBytes(0), '0 B', 'zero bytes');
check(h.formatBytes(512), '512 B', 'bytes');
check(h.formatBytes(1024), '1.0 KB', 'one KB');
check(h.formatBytes(1024 * 1024 * 6.9), '6.9 MB', 'decimal MB');
check(h.formatBytes(59 * 1024 * 1024 * 1024), '59.0 GB', '59 GB');
check(h.formatBytes(215 * 1024 * 1024 * 1024), '215 GB', '215 GB no decimal');
check(h.formatBytes(-1), '—', 'negative');
check(h.formatBytes(NaN), '—', 'NaN');

// formatPercent
check(h.formatPercent(59, 215), '27.4%', 'percent');
check(h.formatPercent(0, 100), '0.0%', 'zero percent');
check(h.formatPercent(1, 100000), '<0.1%', 'tiny percent');
check(h.formatPercent(1, 0), '—', 'zero total');
check(h.formatPercent(5, 10), '50.0%', 'half');

// sortEntries: directories first, then files, then symlinks
const sample = [
    {name: 'b-file', type: 'file', size: 10},
    {name: 'z-dir', type: 'directory', size: 5},
    {name: 'a-dir', type: 'directory', size: 20},
    {name: 'link', type: 'symlink', size: 99},
    {name: 'a-file', type: 'file', size: 30},
    {name: 'pending', type: 'file', size: null}
];
const bySize = h.sortEntries(sample, 'size');
check(bySize.map(function (e) { return e.name; }),
    ['a-dir', 'z-dir', 'a-file', 'b-file', 'pending', 'link'], 'size sort');
const byName = h.sortEntries(sample, 'name');
check(byName.map(function (e) { return e.name; }),
    ['a-dir', 'z-dir', 'a-file', 'b-file', 'pending', 'link'], 'name sort');
check(sample[0].name, 'b-file', 'sort does not mutate input');

// parseDuOutput: NUL-safe, path may contain tabs/newlines
check(h.parseDuOutput('4096\t/home/user/file.txt\0'), 4096, 'du normal');
check(h.parseDuOutput('123\t/tmp/weird\nname\twith tab\0'), 123, 'du weird path');
check(h.parseDuOutput(''), null, 'du empty');
check(h.parseDuOutput('not-a-number\t/path\0'), null, 'du invalid');
check(h.parseDuOutput(null), null, 'du non-string');

// parseDuRecords: max-depth output with children before parent
const duDeep = '20480\t/x/dir/b\0' + '53248\t/x/dir/a\0' + '73728\t/x/dir\0';
const deepRecords = h.parseDuRecords(duDeep);
check(deepRecords, [
    {size: 20480, path: '/x/dir/b'},
    {size: 53248, path: '/x/dir/a'},
    {size: 73728, path: '/x/dir'}
], 'du records');
check(h.parseDuOutput(duDeep, '/x/dir'), 73728, 'du target size');
check(h.parseDuOutput(duDeep, '/x/dir/a'), 53248, 'du child size');
check(h.parseDuOutput(duDeep, '/x/missing'), null, 'du target missing');
check(h.parseDuOutput(duDeep + 'bad\0', '/x/dir'), 73728, 'du ignores malformed');

// pruneCache
const cacheNow = 1000000;
const rawCache = {
    '/old': {size: 1, at: cacheNow - 2000},
    '/bad': {size: 'x', at: cacheNow},
    '/a': {size: 10, at: cacheNow - 10},
    '/b': {size: 20, at: cacheNow - 5},
    '/c': {size: 30, at: cacheNow - 1}
};
const pruned = h.pruneCache(rawCache, {maxEntries: 2, maxAgeMs: 1000, now: cacheNow});
check(Object.keys(pruned), ['/c', '/b'], 'prune keeps newest and drops expired');
check(pruned['/c'], {size: 30, at: cacheNow - 1}, 'prune keeps values');
check(h.pruneCache({}, {now: cacheNow}), {}, 'prune empty');

// parseDfOutput
const dfOut = '   1B-blocks         Used        Avail\n507796312064 303982792704 193156526080\n';
check(h.parseDfOutput(dfOut),
    {total: 507796312064, used: 303982792704, free: 193156526080}, 'df parse');
check(h.parseDfOutput('df: /missing: No such file or directory\n'), null, 'df error');

// parseFindSymlinks / parseFindCount
const findOut = '3\x00/tmp/d/link-dir\x008\x00/tmp/d/link-file\x00';
const links = h.parseFindSymlinks(findOut);
check(links.get('/tmp/d/link-dir'), 3, 'symlink dir size');
check(links.get('/tmp/d/link-file'), 8, 'symlink file size');
check(links.size, 2, 'symlink count');
check(h.parseFindCount('xxxxx'), 5, 'find count');
check(h.parseFindCount('bad'), null, 'find count invalid');

// quoteArg
check(h.quoteArg('/home/user/My Folder'), "'/home/user/My Folder'", 'quote spaces');
check(h.quoteArg("/tmp/it's"), "'/tmp/it'\\''s'", 'quote single quote');
check(h.quoteArg('/tmp/$(touch nope)'), "'/tmp/$(touch nope)'", 'quote substitution');
check(h.quoteArg('/tmp/a\nb'), "'/tmp/a\nb'", 'quote newline');

// path helpers
check(h.joinPath('/home/user', '.cache'), '/home/user/.cache', 'join');
check(h.joinPath('/', 'etc'), '/etc', 'join root');
check(h.joinPath('/home/user/', 'x'), '/home/user/x', 'join trailing slash');
check(h.parentPath('/home/user/Downloads'), '/home/user', 'parent');
check(h.parentPath('/home'), '/', 'parent of top');
check(h.parentPath('/'), '/', 'parent root');
check(h.isWithinRoot('/home/user', '/home/user/a'), true, 'within');
check(h.isWithinRoot('/home/user', '/home/user2'), false, 'sibling prefix');
check(h.isWithinRoot('/', '/usr'), true, 'root contains all');

const crumbs = h.getBreadcrumbs('/home/user', '/home/user/Downloads');
check(crumbs, [
    {name: '/home/user', path: '/home/user'},
    {name: 'Downloads', path: '/home/user/Downloads'}
], 'breadcrumbs');
check(h.getBreadcrumbs('/', '/usr/share'), [
    {name: '/', path: '/'},
    {name: 'usr', path: '/usr'},
    {name: 'share', path: '/usr/share'}
], 'breadcrumbs root');

// protection
check(h.isProtectedPath('/'), true, 'protect root');
check(h.isProtectedPath('/usr/bin'), true, 'protect usr tree');
check(h.isProtectedPath('/etc/passwd'), true, 'protect etc tree');
check(h.isProtectedPath('/home'), true, 'protect home itself');
check(h.isProtectedPath('/home/user/Downloads'), false, 'allow user files');
check(h.isProtectedPath('/tmp/test-dir'), false, 'allow tmp test dir');
check(h.isProtectedPath('/home/user/../etc'), true, 'protect traversal');

// commands
check(h.duCommand('/home/user/My Folder'),
    "timeout 60s du -0 -x -B1 -- '/home/user/My Folder'", 'du command');
check(h.duCommand("/tmp/it's", {timeoutSeconds: 5, maxDepth: 1}),
    "timeout 5s du -0 -x -B1 --max-depth=1 -- '/tmp/it'\\''s'", 'du command custom timeout and depth');
check(h.dfCommand('/home/user'),
    "timeout 10s df -B1 --output=size,used,avail -- '/home/user'", 'df command');
check(h.findSymlinksCommand('/home/user'),
    "timeout 10s find -- '/home/user' -mindepth 1 -maxdepth 1 -type l -printf '%s\\0%p\\0'",
    'find symlinks command');
check(h.countEntriesCommand('/home/user'),
    "timeout 10s find -- '/home/user' -mindepth 1 -printf x", 'count command');
check(h.openFolderCommand('/home/user'),
    "xdg-open '/home/user'", 'open command');

// report
const report = h.buildReport({
    path: '/home/user',
    entries: [
        {name: 'Games', type: 'directory', size: 59 * 1024 * 1024 * 1024},
        {name: 'link', type: 'symlink', size: 8}
    ],
    totalSize: 59 * 1024 * 1024 * 1024 + 8,
    disk: {total: 100, used: 60, free: 40}
});
assert(report.includes('disk-hog report'), 'report header');
assert(report.includes('Games/'), 'report dir marker');
assert(report.includes('link@'), 'report symlink marker');
assert(report.includes('59.0 GB'), 'report size');
checks += 4;

// storage keys: Neutralino only accepts ^[a-zA-Z-_0-9]{1,50}$ (no dots!)
check(Object.values(h.STORAGE_KEYS).every(function (key) {
    return /^[a-zA-Z-_0-9]{1,50}$/.test(key);
}), true, 'storage keys valid for Neutralino');
check(Object.keys(h.STORAGE_KEYS).sort(),
    ['lastRoot', 'recentTrash', 'sizeCache', 'sortMode'], 'storage key set');

// sizeStats
check(h.sizeStats([{size: 10}, {size: null}, {size: 30}, {size: 'x'}]),
    {total: 40, max: 30}, 'sizeStats sums finite sizes');
check(h.sizeStats([]), {total: 0, max: 0}, 'sizeStats empty');

console.log('All helper tests passed (' + checks + ' assertions).');

(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    }
    else {
        root.DiskHogHelpers = factory();
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    const UNITS = ['B', 'KB', 'MB', 'GB', 'TB', 'PB'];
    const TYPE_ORDER = {directory: 0, file: 1, symlink: 2, other: 3};
    const RECURSIVE_PROTECTED = [
        '/bin', '/boot', '/dev', '/etc', '/lib', '/lib32', '/lib64',
        '/libx32', '/proc', '/root', '/run', '/sbin', '/sys', '/usr', '/var'
    ];
    const TOP_LEVEL_PROTECTED = [
        '/', '/home', '/lost+found', '/media', '/mnt', '/opt', '/srv', '/tmp'
    ];

    function formatBytes(bytes) {
        const value = Number(bytes);
        if (!Number.isFinite(value) || value < 0) {
            return '—';
        }
        if (value === 0) {
            return '0 B';
        }
        let scaled = value;
        let unitIndex = 0;
        while (scaled >= 1024 && unitIndex < UNITS.length - 1) {
            scaled /= 1024;
            unitIndex += 1;
        }
        if (unitIndex === 0) {
            return Math.round(scaled) + ' B';
        }
        const decimals = scaled >= 100 ? 0 : 1;
        return scaled.toFixed(decimals) + ' ' + UNITS[unitIndex];
    }

    function formatPercent(part, total) {
        const value = Number(part);
        const whole = Number(total);
        if (!Number.isFinite(value) || !Number.isFinite(whole) || whole <= 0) {
            return '—';
        }
        const percent = (value / whole) * 100;
        if (percent > 0 && percent < 0.1) {
            return '<0.1%';
        }
        return percent.toFixed(1) + '%';
    }

    function typeRank(type) {
        return Object.prototype.hasOwnProperty.call(TYPE_ORDER, type) ? TYPE_ORDER[type] : 3;
    }

    function compareEntries(a, b, sortMode) {
        const rankDiff = typeRank(a.type) - typeRank(b.type);
        if (rankDiff !== 0) {
            return rankDiff;
        }
        if (sortMode === 'name') {
            return a.name.localeCompare(b.name);
        }
        const sizeA = Number.isFinite(a.size) ? a.size : -1;
        const sizeB = Number.isFinite(b.size) ? b.size : -1;
        if (sizeA !== sizeB) {
            return sizeB - sizeA;
        }
        return a.name.localeCompare(b.name);
    }

    function sortEntries(entries, sortMode) {
        const copy = entries.slice();
        copy.sort(function (a, b) {
            return compareEntries(a, b, sortMode);
        });
        return copy;
    }

    function parseDuOutput(stdout) {
        if (typeof stdout !== 'string') {
            return null;
        }
        const records = stdout.split('\0');
        for (let i = 0; i < records.length; i += 1) {
            const record = records[i];
            if (record === '') {
                continue;
            }
            const tab = record.indexOf('\t');
            const sizeText = (tab === -1 ? record : record.slice(0, tab)).trim();
            if (/^\d+$/.test(sizeText)) {
                return Number(sizeText);
            }
            return null;
        }
        return null;
    }

    function parseDfOutput(stdout) {
        if (typeof stdout !== 'string') {
            return null;
        }
        const lines = stdout.split(/\r?\n/);
        for (let i = lines.length - 1; i >= 0; i -= 1) {
            const match = lines[i].trim().match(/^(\d+)\s+(\d+)\s+(\d+)$/);
            if (match) {
                return {
                    total: Number(match[1]),
                    used: Number(match[2]),
                    free: Number(match[3])
                };
            }
        }
        return null;
    }

    function parseFindSymlinks(stdout) {
        const links = new Map();
        if (typeof stdout !== 'string' || stdout === '') {
            return links;
        }
        const tokens = stdout.split('\0');
        for (let i = 0; i + 1 < tokens.length; i += 2) {
            const sizeText = tokens[i].trim();
            const path = tokens[i + 1];
            if (path !== '' && /^\d+$/.test(sizeText)) {
                links.set(path, Number(sizeText));
            }
        }
        return links;
    }

    function parseFindCount(stdout) {
        if (typeof stdout !== 'string' || !/^x*$/.test(stdout)) {
            return null;
        }
        return stdout.length;
    }

    function quoteArg(value) {
        return "'" + String(value).replace(/'/g, "'\\''") + "'";
    }

    function joinPath(base, name) {
        const trimmedBase = String(base).replace(/\/+$/, '');
        const trimmedName = String(name).replace(/^\/+/, '');
        if (trimmedBase === '') {
            return '/' + trimmedName;
        }
        return trimmedBase + '/' + trimmedName;
    }

    function parentPath(path) {
        const normalized = String(path).replace(/\/+$/, '');
        if (normalized === '' || normalized === '/') {
            return '/';
        }
        const slash = normalized.lastIndexOf('/');
        return slash <= 0 ? '/' : normalized.slice(0, slash);
    }

    function normalizePath(path) {
        const trimmed = String(path).replace(/\/+$/, '');
        return trimmed === '' ? '/' : trimmed;
    }

    function isWithinRoot(root, path) {
        const rootNorm = normalizePath(root);
        const pathNorm = normalizePath(path);
        if (rootNorm === '/') {
            return pathNorm.startsWith('/');
        }
        return pathNorm === rootNorm || pathNorm.startsWith(rootNorm + '/');
    }

    function getBreadcrumbs(root, currentPath) {
        const rootNorm = normalizePath(root);
        const currentNorm = normalizePath(currentPath);
        const crumbs = [{name: rootNorm, path: rootNorm}];
        if (currentNorm === rootNorm || !isWithinRoot(rootNorm, currentNorm)) {
            return crumbs;
        }
        const relative = currentNorm.slice(rootNorm === '/' ? 1 : rootNorm.length + 1);
        const parts = relative.split('/').filter(Boolean);
        let accumulated = rootNorm;
        for (let i = 0; i < parts.length; i += 1) {
            accumulated = joinPath(accumulated, parts[i]);
            crumbs.push({name: parts[i], path: accumulated});
        }
        return crumbs;
    }

    function isProtectedPath(path) {
        const normalized = normalizePath(path);
        if (normalized.indexOf('/../') !== -1 || normalized.endsWith('/..') || normalized === '..') {
            return true;
        }
        if (TOP_LEVEL_PROTECTED.indexOf(normalized) !== -1) {
            return true;
        }
        for (let i = 0; i < RECURSIVE_PROTECTED.length; i += 1) {
            const protectedRoot = RECURSIVE_PROTECTED[i];
            if (normalized === protectedRoot || normalized.startsWith(protectedRoot + '/')) {
                return true;
            }
        }
        return false;
    }

    function buildReport(options) {
        const lines = ['disk-hog report', 'Folder: ' + options.path];
        if (options.totalSize > 0) {
            const count = Array.isArray(options.entries) ? options.entries.length : 0;
            lines.push('Measured: ' + formatBytes(options.totalSize) + ' across ' + count + ' entries');
        }
        if (options.disk && Number.isFinite(options.disk.total)) {
            lines.push(
                'Disk: ' + formatBytes(options.disk.total) +
                ' total · ' + formatBytes(options.disk.used) + ' used · ' +
                formatBytes(options.disk.free) + ' free'
            );
        }
        lines.push('');
        const measured = (options.entries || []).filter(function (entry) {
            return Number.isFinite(entry.size);
        });
        const sorted = sortEntries(measured, 'size').slice(0, 20);
        if (sorted.length === 0) {
            lines.push('No measured entries.');
            return lines.join('\n');
        }
        lines.push('Size       Share   Name');
        for (let i = 0; i < sorted.length; i += 1) {
            const entry = sorted[i];
            const marker = entry.type === 'directory' ? '/' : entry.type === 'symlink' ? '@' : '';
            lines.push(
                formatBytes(entry.size).padEnd(10) + ' ' +
                formatPercent(entry.size, options.totalSize).padEnd(7) + ' ' +
                entry.name + marker
            );
        }
        return lines.join('\n');
    }

    function duCommand(path, timeoutSeconds) {
        const timeout = Number.isFinite(timeoutSeconds) && timeoutSeconds > 0 ? timeoutSeconds : 60;
        return 'timeout ' + timeout + 's du -0 -s -x -B1 -- ' + quoteArg(path);
    }

    function dfCommand(path) {
        return 'df -B1 --output=size,used,avail -- ' + quoteArg(path);
    }

    function findSymlinksCommand(path) {
        return 'timeout 10s find -- ' + quoteArg(path) +
            " -mindepth 1 -maxdepth 1 -type l -printf '%s\\0%p\\0'";
    }

    function countEntriesCommand(path) {
        return 'timeout 10s find -- ' + quoteArg(path) + ' -mindepth 1 -printf x';
    }

    function openFolderCommand(path) {
        return 'xdg-open ' + quoteArg(path);
    }

    return {
        formatBytes: formatBytes,
        formatPercent: formatPercent,
        compareEntries: compareEntries,
        sortEntries: sortEntries,
        parseDuOutput: parseDuOutput,
        parseDfOutput: parseDfOutput,
        parseFindSymlinks: parseFindSymlinks,
        parseFindCount: parseFindCount,
        quoteArg: quoteArg,
        joinPath: joinPath,
        parentPath: parentPath,
        normalizePath: normalizePath,
        isWithinRoot: isWithinRoot,
        getBreadcrumbs: getBreadcrumbs,
        isProtectedPath: isProtectedPath,
        buildReport: buildReport,
        duCommand: duCommand,
        dfCommand: dfCommand,
        findSymlinksCommand: findSymlinksCommand,
        countEntriesCommand: countEntriesCommand,
        openFolderCommand: openFolderCommand
    };
});

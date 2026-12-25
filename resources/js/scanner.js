(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./helpers.js'));
    }
    else {
        root.DiskHogScanner = factory(root.DiskHogHelpers);
    }
})(typeof self !== 'undefined' ? self : this, function (helpers) {
    'use strict';

    const DEFAULT_DU_TIMEOUT = 60;
    const FIND_GUARD_MS = 12000;
    const DF_GUARD_MS = 12000;

    function errorText(error) {
        if (!error) {
            return 'Unknown error';
        }
        if (typeof error === 'string') {
            return error;
        }
        if (error.message) {
            return error.message;
        }
        try {
            return JSON.stringify(error);
        }
        catch (jsonError) {
            return String(error);
        }
    }

    function execWithTimeout(command, timeoutMs) {
        let timerId;
        const timeoutPromise = new Promise(function (resolve) {
            timerId = setTimeout(function () {
                resolve({timedOut: true});
            }, timeoutMs);
        });
        const commandPromise = Neutralino.os.execCommand(command).then(
            function (result) {
                return {timedOut: false, result: result};
            },
            function (error) {
                return {timedOut: false, error: error};
            }
        );
        return Promise.race([commandPromise, timeoutPromise]).then(function (outcome) {
            clearTimeout(timerId);
            return outcome;
        });
    }

    function mapEntryType(rawType) {
        if (rawType === 'DIRECTORY') {
            return 'directory';
        }
        if (rawType === 'FILE') {
            return 'file';
        }
        return 'other';
    }

    async function listDirectory(path) {
        const rawEntries = await Neutralino.filesystem.readDirectory(path);
        const entries = [];
        for (let i = 0; i < rawEntries.length; i += 1) {
            const raw = rawEntries[i];
            if (raw.entry === '.' || raw.entry === '..') {
                continue;
            }
            entries.push({
                name: raw.entry,
                path: helpers.joinPath(path, raw.entry),
                type: mapEntryType(raw.type),
                size: null,
                state: 'measuring',
                error: '',
                warning: ''
            });
        }
        return entries;
    }

    async function detectSymlinks(path) {
        const outcome = await execWithTimeout(helpers.findSymlinksCommand(path), FIND_GUARD_MS);
        if (outcome.timedOut || outcome.error || !outcome.result) {
            return new Map();
        }
        return helpers.parseFindSymlinks(outcome.result.stdOut || '');
    }

    function applySymlinks(entries, linkMap) {
        for (let i = 0; i < entries.length; i += 1) {
            const entry = entries[i];
            if (linkMap.has(entry.path)) {
                entry.type = 'symlink';
                entry.size = linkMap.get(entry.path);
                entry.state = 'done';
            }
        }
        return entries;
    }

    async function measureFile(entry) {
        try {
            const stats = await Neutralino.filesystem.getStats(entry.path);
            if (Number.isFinite(stats.size)) {
                return {size: stats.size, state: 'done', error: '', warning: '', children: []};
            }
            return {size: null, state: 'error', error: 'No size available', warning: '', children: []};
        }
        catch (error) {
            return {size: null, state: 'error', error: errorText(error), warning: '', children: []};
        }
    }

    async function measureChild(entry, options) {
        if (entry.type === 'symlink' && Number.isFinite(entry.size)) {
            return {size: entry.size, state: 'done', error: '', warning: '', children: []};
        }
        if (entry.type !== 'directory') {
            return measureFile(entry);
        }
        const timeoutSeconds = options && options.timeoutSeconds > 0
            ? options.timeoutSeconds
            : DEFAULT_DU_TIMEOUT;
        const guardMs = (timeoutSeconds + 5) * 1000;
        const outcome = await execWithTimeout(
            helpers.duCommand(entry.path, {timeoutSeconds: timeoutSeconds, maxDepth: 1}),
            guardMs
        );
        if (outcome.timedOut) {
            return {
                size: null,
                state: 'timeout',
                error: 'Timed out after ' + timeoutSeconds + 's',
                warning: '',
                children: []
            };
        }
        if (outcome.error) {
            return {
                size: null,
                state: 'error',
                error: errorText(outcome.error),
                warning: '',
                children: []
            };
        }
        const result = outcome.result;
        if (result.exitCode === 124) {
            return {
                size: null,
                state: 'timeout',
                error: 'Timed out after ' + timeoutSeconds + 's',
                warning: '',
                children: []
            };
        }
        const stdout = result.stdOut || '';
        const size = helpers.parseDuOutput(stdout, entry.path);
        const stderr = (result.stdErr || '').trim();
        if (size === null) {
            return {
                size: null,
                state: 'error',
                error: stderr || ('du exited with code ' + result.exitCode),
                warning: '',
                children: []
            };
        }
        const children = helpers.parseDuRecords(stdout).filter(function (record) {
            return helpers.normalizePath(record.path) !== helpers.normalizePath(entry.path);
        });
        if (result.exitCode !== 0) {
            return {
                size: size,
                state: 'done',
                error: '',
                warning: stderr || ('du exited with code ' + result.exitCode),
                children: children
            };
        }
        return {size: size, state: 'done', error: '', warning: '', children: children};
    }

    async function getDiskSpace(path) {
        const outcome = await execWithTimeout(helpers.dfCommand(path), DF_GUARD_MS);
        if (outcome.timedOut || outcome.error || !outcome.result) {
            return null;
        }
        if (outcome.result.exitCode !== 0) {
            return null;
        }
        return helpers.parseDfOutput(outcome.result.stdOut || '');
    }

    async function countEntries(path) {
        const outcome = await execWithTimeout(helpers.countEntriesCommand(path), FIND_GUARD_MS);
        if (outcome.timedOut || outcome.error || !outcome.result) {
            return null;
        }
        if (outcome.result.exitCode !== 0) {
            return null;
        }
        return helpers.parseFindCount(outcome.result.stdOut || '');
    }

    async function pathExists(path) {
        try {
            await Neutralino.filesystem.getStats(path);
            return true;
        }
        catch (error) {
            return false;
        }
    }

    async function pathIsDirectory(path) {
        try {
            const stats = await Neutralino.filesystem.getStats(path);
            return Boolean(stats && stats.isDirectory);
        }
        catch (error) {
            return false;
        }
    }

    async function openFolder(path) {
        try {
            await Neutralino.os.execCommand(helpers.openFolderCommand(path), {background: true});
            return {ok: true};
        }
        catch (error) {
            return {ok: false, error: errorText(error)};
        }
    }

    async function trashItem(path) {
        try {
            await Neutralino.os.trashItem(path);
            return {ok: true};
        }
        catch (error) {
            return {ok: false, error: errorText(error)};
        }
    }

    async function chooseFolder(title, defaultPath) {
        const selected = await Neutralino.os.showFolderDialog(title, {defaultPath: defaultPath});
        return selected || '';
    }

    return {
        DEFAULT_DU_TIMEOUT: DEFAULT_DU_TIMEOUT,
        errorText: errorText,
        listDirectory: listDirectory,
        detectSymlinks: detectSymlinks,
        applySymlinks: applySymlinks,
        measureChild: measureChild,
        getDiskSpace: getDiskSpace,
        countEntries: countEntries,
        pathExists: pathExists,
        pathIsDirectory: pathIsDirectory,
        openFolder: openFolder,
        trashItem: trashItem,
        chooseFolder: chooseFolder
    };
});

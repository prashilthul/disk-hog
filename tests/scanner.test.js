'use strict';

const assert = require('assert');

let checks = 0;
function check(actual, expected, label) {
    assert.deepStrictEqual(actual, expected, label);
    checks += 1;
}

async function run() {
    const scanner = require('../resources/js/scanner.js');

    const calls = [];
    global.Neutralino = {
        os: {
            execCommand: async function (command, options) {
                calls.push({command: command, options: options});
                if (command.indexOf('du ') !== -1) {
                    return {
                        exitCode: 0,
                        stdOut: '1024\t/x/dir/sub\0' + '4096\t/x/dir\0',
                        stdErr: ''
                    };
                }
                if (command.indexOf('find ') !== -1 && command.indexOf('-type l') !== -1) {
                    return {exitCode: 0, stdOut: '8\x00/x/link\x00', stdErr: ''};
                }
                if (command.indexOf('find ') !== -1) {
                    return {exitCode: 0, stdOut: 'xxx', stdErr: ''};
                }
                if (command.indexOf('df ') !== -1) {
                    return {exitCode: 0, stdOut: '1B-blocks Used Avail\n100 60 40\n', stdErr: ''};
                }
                return {exitCode: 0, stdOut: '', stdErr: ''};
            }
        },
        filesystem: {
            readDirectory: async function () {
                return [
                    {entry: 'dir', type: 'DIRECTORY'},
                    {entry: 'file.txt', type: 'FILE'},
                    {entry: 'link', type: 'FILE'},
                    {entry: 'odd', type: 'OTHER'}
                ];
            },
            getStats: async function (path) {
                if (path === '/missing') {
                    throw new Error('NE_FS_NOPATHE');
                }
                if (path === '/x/file.txt') {
                    return {size: 123, isFile: true, isDirectory: false};
                }
                return {size: 4096, isFile: false, isDirectory: true};
            }
        }
    };

    const entries = await scanner.listDirectory('/x');
    check(entries.map(function (e) { return e.type; }),
        ['directory', 'file', 'file', 'other'], 'listDirectory maps types');
    check(entries[0].path, '/x/dir', 'listDirectory joins path');

    const links = await scanner.detectSymlinks('/x');
    scanner.applySymlinks(entries, links);
    check(entries[2].type, 'symlink', 'symlink override');
    check(entries[2].size, 8, 'symlink size');
    check(entries[2].state, 'done', 'symlink ready');

    const measured = await scanner.measureChild(entries[0], {timeoutSeconds: 5});
    check(measured, {
        size: 4096,
        state: 'done',
        error: '',
        warning: '',
        children: [{size: 1024, path: '/x/dir/sub'}]
    }, 'measure child');
    check(calls[calls.length - 1].command.indexOf("timeout 5s du -0 -x -B1 --max-depth=1 -- ") === 0,
        true, 'du command has timeout and depth');

    const callsBeforeFile = calls.length;
    const fileMeasured = await scanner.measureChild(entries[1], {timeoutSeconds: 5});
    check(fileMeasured, {size: 123, state: 'done', error: '', warning: '', children: []},
        'file uses stat');
    check(calls.length, callsBeforeFile, 'file does not spawn du');

    const symlinkMeasured = await scanner.measureChild(entries[2], {timeoutSeconds: 5});
    check(symlinkMeasured.size, 8, 'symlink measure skips du');

    const disk = await scanner.getDiskSpace('/x');
    check(disk, {total: 100, used: 60, free: 40}, 'disk space');

    const count = await scanner.countEntries('/x');
    check(count, 3, 'count entries');

    check(await scanner.pathExists('/x'), true, 'exists');
    check(await scanner.pathExists('/missing'), false, 'missing');
    check(await scanner.pathIsDirectory('/x'), true, 'is directory');
    check(await scanner.pathIsDirectory('/missing'), false, 'missing directory');

    // error/timeout mapping
    global.Neutralino.os.execCommand = async function (command) {
        if (command.indexOf('du ') !== -1) {
            return {exitCode: 124, stdOut: '', stdErr: ''};
        }
        return {exitCode: 0, stdOut: '', stdErr: ''};
    };
    const timedOut = await scanner.measureChild(entries[0], {timeoutSeconds: 5});
    check(timedOut.state, 'timeout', 'timeout state');
    check(timedOut.children, [], 'timeout has no children');

    global.Neutralino.os.execCommand = async function (command) {
        if (command.indexOf('du ') !== -1) {
            return {exitCode: 1, stdOut: '', stdErr: 'du: Permission denied'};
        }
        return {exitCode: 0, stdOut: '', stdErr: ''};
    };
    const failed = await scanner.measureChild(entries[0], {timeoutSeconds: 5});
    check(failed.state, 'error', 'error state');
    check(failed.error, 'du: Permission denied', 'error text');
    check(failed.children, [], 'error has no children');

    global.Neutralino.os.execCommand = async function (command) {
        if (command.indexOf('du ') !== -1) {
            return {
                exitCode: 1,
                stdOut: '50\t/x/dir/sub\0' + '100\t/x/dir\0',
                stdErr: 'du: cannot read subdir'
            };
        }
        return {exitCode: 0, stdOut: '', stdErr: ''};
    };
    const partial = await scanner.measureChild(entries[0], {timeoutSeconds: 5});
    check(partial.size, 100, 'partial size kept');
    check(partial.warning, 'du: cannot read subdir', 'partial warning');
    check(partial.children, [{size: 50, path: '/x/dir/sub'}], 'partial children kept');

    console.log('All scanner tests passed (' + checks + ' assertions).');
}

run().catch(function (error) {
    console.error(error);
    process.exit(1);
});

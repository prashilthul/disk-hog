(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory(require('./helpers.js'));
    }
    else {
        root.DiskHogRender = factory(root.DiskHogHelpers);
    }
})(typeof self !== 'undefined' ? self : this, function (helpers) {
    'use strict';

    function iconNameFor(entry) {
        if (entry.type === 'directory') {
            return 'folder';
        }
        if (entry.type === 'symlink') {
            return 'symlink';
        }
        if (entry.type === 'file') {
            return 'file';
        }
        return 'other';
    }

    function measuredFill(entry, metrics) {
        if (metrics.maxSize > 0 && Number.isFinite(entry.size)) {
            return Math.max(1, (entry.size / metrics.maxSize) * 100);
        }
        return 0;
    }

    function rowModel(entry, metrics) {
        const model = {
            sizeText: '—',
            shareText: '—',
            fillPercent: 0,
            skeleton: false,
            note: '',
            noteTitle: '',
            sizeTitle: ''
        };
        if (entry.state === 'measuring') {
            model.sizeText = 'measuring…';
            model.skeleton = true;
            model.fillPercent = 100;
            return model;
        }
        if (entry.state === 'done') {
            model.sizeText = helpers.formatBytes(entry.size);
            model.shareText = helpers.formatPercent(entry.size, metrics.totalSize);
            model.fillPercent = measuredFill(entry, metrics);
            if (entry.warning) {
                model.note = 'warning';
                model.noteTitle = entry.warning;
            }
            return model;
        }
        if (entry.state === 'cached') {
            model.sizeText = helpers.formatBytes(entry.size);
            model.shareText = helpers.formatPercent(entry.size, metrics.totalSize);
            model.fillPercent = measuredFill(entry, metrics);
            model.sizeTitle = 'Cached size · refreshing in background';
            return model;
        }
        if (entry.state === 'timeout') {
            model.sizeText = 'Timed out';
            model.note = 'warning';
            model.noteTitle = entry.error || 'Timed out';
            return model;
        }
        if (entry.state === 'error') {
            model.sizeText = 'Unreadable';
            model.note = 'warning';
            model.noteTitle = entry.error || 'Unreadable';
            return model;
        }
        return model;
    }

    return {
        iconNameFor: iconNameFor,
        rowModel: rowModel
    };
});

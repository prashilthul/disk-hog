(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    }
    else {
        root.DiskHogHelpers = factory();
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    return {};
});

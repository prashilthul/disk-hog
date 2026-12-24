(function (root, factory) {
    if (typeof module === 'object' && module.exports) {
        module.exports = factory();
    }
    else {
        root.DiskHogTreemap = factory();
    }
})(typeof self !== 'undefined' ? self : this, function () {
    'use strict';

    // Slice-and-dice layout: recursively split the item list in half along the
    // longer side of the current rect, proportional to size. Simple, fills fully.
    function layoutItems(items, rect) {
        if (items.length === 0) {
            return [];
        }
        if (items.length === 1) {
            return [{path: items[0].path, x: rect.x, y: rect.y, w: rect.w, h: rect.h}];
        }
        const total = items.reduce(function (sum, item) {
            return sum + item.size;
        }, 0);
        let half = 0;
        let acc = 0;
        for (let i = 0; i < items.length - 1; i += 1) {
            acc += items[i].size;
            half = i + 1;
            if (acc >= total / 2) {
                break;
            }
        }
        const headSize = items.slice(0, half).reduce(function (sum, item) {
            return sum + item.size;
        }, 0);
        if (rect.w >= rect.h) {
            const headW = rect.w * (headSize / total);
            return layoutItems(items.slice(0, half), {x: rect.x, y: rect.y, w: headW, h: rect.h})
                .concat(layoutItems(items.slice(half), {x: rect.x + headW, y: rect.y, w: rect.w - headW, h: rect.h}));
        }
        const headH = rect.h * (headSize / total);
        return layoutItems(items.slice(0, half), {x: rect.x, y: rect.y, w: rect.w, h: headH})
            .concat(layoutItems(items.slice(half), {x: rect.x, y: rect.y + headH, w: rect.w, h: rect.h - headH}));
    }

    function layout(items, width, height) {
        const sized = (items || []).filter(function (item) {
            return Number.isFinite(item.size) && item.size > 0 && typeof item.path === 'string';
        }).slice().sort(function (a, b) {
            return b.size - a.size;
        });
        if (sized.length === 0 || !(width > 0) || !(height > 0)) {
            return [];
        }
        return layoutItems(sized, {x: 0, y: 0, w: width, h: height});
    }

    return {layout: layout};
});

'use strict';

const assert = require('assert');
const treemap = require('../resources/js/treemap.js');

let checks = 0;
function check(actual, expected, label) {
    assert.deepStrictEqual(actual, expected, label);
    checks += 1;
}

check(treemap.layout([], 100, 100), [], 'empty layout');

const single = treemap.layout([{path: '/a', size: 10}], 200, 100);
check(single, [{path: '/a', x: 0, y: 0, w: 200, h: 100}], 'single tile fills');

const two = treemap.layout([
    {path: '/big', size: 300},
    {path: '/small', size: 100}
], 400, 200);
check(two.length, 2, 'two tiles');
const bigArea = two[0].w * two[0].h;
const smallArea = two[1].w * two[1].h;
check(bigArea + smallArea, 400 * 200, 'tiles fill container');
check(Math.round(bigArea / smallArea), 3, 'area proportional to size');
check(two[0].x + two[0].w <= 400 && two[1].x + two[1].w <= 400, true, 'inside width');
check(two[0].y + two[0].h <= 200 && two[1].y + two[1].h <= 200, true, 'inside height');

const group = treemap.layout([
    {path: '/a', size: 100},
    {path: '', size: 50}
], 300, 100);
check(group.map(function (t) { return t.path; }), ['/a', ''], 'group tile with empty path kept');

const zero = treemap.layout([
    {path: '/zero', size: 0},
    {path: '/real', size: 50}
], 100, 100);
check(zero.map(function (t) { return t.path; }), ['/real'], 'zero-size items dropped');

const many = treemap.layout([
    {path: '/a', size: 40}, {path: '/b', size: 30}, {path: '/c', size: 20}, {path: '/d', size: 10}
], 300, 300);
const totalArea = many.reduce(function (sum, t) { return sum + t.w * t.h; }, 0);
check(Math.abs(totalArea - 90000) < 1, true, 'many tiles fill container');
check(many.every(function (t) { return t.x + t.w <= 300.001 && t.y + t.h <= 300.001; }), true, 'many inside');

console.log('All treemap tests passed (' + checks + ' assertions).');

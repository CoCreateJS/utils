import assert from 'node:assert/strict';
import test from 'node:test';
import { dotNotationToObject } from '../src/modules/object/dotNotationToObject.js';

test('merges deep paths into the supplied object and deletes undefined leaves', () => {
    const data = { a: { b: { c: { stale: true, kept: false } } }, stale: true };
    const branch = data.a.b.c;
    assert.equal(dotNotationToObject({
        'a.b.c.stale': undefined,
        'a.b.c.deep.x': 0,
        'a.b.c.deep.y': null,
        stale: undefined
    }, data), data);
    assert.equal(data.a.b.c, branch);
    assert.deepEqual(data, { a: { b: { c: { kept: false, deep: { x: 0, y: null } } } } });
});

test('sets and removes indexed positions and appends scalar and array values', () => {
    const items = [{ value: 1 }, { value: 2 }];
    const target = { items, tags: ['old'] };
    assert.equal(dotNotationToObject({
        'items[0]': undefined,
        'items[0].value': 3,
        'items[1].value': 4,
        'tags[]': ['new', 'last'],
        'labels[]': 'one'
    }, target), target);
    assert.equal(target.items, items);
    assert.deepEqual(target, {
        items: [{ value: 3 }, { value: 4 }],
        tags: ['old', 'new', 'last'],
        labels: ['one']
    });
});

test('prepends scalar and array values while preserving their order and array references', () => {
    const items = [3, 4];
    const target = { items };
    assert.equal(dotNotationToObject({ 'items[-]': [1, 2] }, target), target);
    assert.equal(target.items, items);
    assert.deepEqual(items, [1, 2, 3, 4]);
    dotNotationToObject({ 'items[-]': 0 }, target);
    assert.deepEqual(items, [0, 1, 2, 3, 4]);
    dotNotationToObject({ 'items[-]': [] }, target);
    assert.deepEqual(items, [0, 1, 2, 3, 4]);
    assert.deepEqual(dotNotationToObject({ 'items[-]': [] }), { items: [] });
});

test('supports empty prepends, nested paths, and combined prepend and append', () => {
    const data = { nested: { items: [3, 4] } };
    const items = data.nested.items;
    dotNotationToObject({ 'nested.items[-]': [] }, data);
    dotNotationToObject({
        'nested.items[-]': [1, 2],
        'nested.items[]': [5, 6]
    }, data);
    assert.equal(data.nested.items, items);
    assert.deepEqual(items, [1, 2, 3, 4, 5, 6]);
});

test('a group at index zero retains its fields and nested siblings', () => {
    assert.deepEqual(dotNotationToObject({
        'rows[a].name': 'first',
        'rows[a].details.x': 1,
        'rows[a].details.y': 2,
        'rows[b].details.x': 3
    }), {
        rows: [
            { name: 'first', details: { x: 1, y: 2 } },
            { details: { x: 3 } }
        ]
    });
});

test('group references track prepend and indexed deletion shifts', () => {
    assert.deepEqual(dotNotationToObject({
        'rows[a].name': 'first',
        'rows[-]': { name: 'prepended' },
        'rows[a].details.x': 1,
        'rows[b].name': 'second',
        'rows[0]': undefined,
        'rows[b].details.y': 2
    }), {
        rows: [
            { name: 'first', details: { x: 1 } },
            { name: 'second', details: { y: 2 } }
        ]
    });
});

test('group indexes shift by the number of values inserted from the target array itself', () => {
    const rows = [];
    assert.deepEqual(dotNotationToObject({
        'rows[a].name': 'first',
        'rows[-]': rows,
        'rows[a].details.x': 1
    }, { rows }), {
        rows: [
            { name: 'first', details: { x: 1 } },
            { name: 'first', details: { x: 1 } }
        ]
    });
    assert.equal(rows.length, 2);
});

test('deleting a grouped entry lets its next field create a fresh entry', () => {
    assert.deepEqual(dotNotationToObject({
        'rows[a].name': 'removed',
        'rows[b].name': 'survivor',
        'rows[0]': undefined,
        'rows[a].nameAgain': 'fresh',
        'rows[b].kept': true
    }), {
        rows: [{ name: 'survivor', kept: true }, { nameAgain: 'fresh' }]
    });
});

test('replacing an array resets its group indexes without affecting other arrays', () => {
    assert.deepEqual(dotNotationToObject({
        'rows[a].name': 'old',
        'other[a].name': 'kept',
        rows: [{ name: 'replacement' }],
        'rows[a].ready': true,
        'rows[-]': [{ name: 'first' }, { name: 'second' }],
        'rows[a].done': true,
        'other[a].done': true
    }), {
        rows: [{ name: 'first' }, { name: 'second' }, { name: 'replacement' }, { ready: true, done: true }],
        other: [{ name: 'kept', done: true }]
    });
});

test('traversal writes to the target rather than an inherited branch', () => {
    const prototype = { settings: { original: true } };
    const target = Object.create(prototype);
    assert.equal(dotNotationToObject({ 'settings.enabled': true }, target), target);
    assert.deepEqual(target.settings, { enabled: true });
    assert.deepEqual(prototype.settings, { original: true });
});

test('nullish inputs still produce an empty object', () => {
    assert.deepEqual(dotNotationToObject(null, null), {});
});

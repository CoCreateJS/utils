import assert from 'node:assert/strict';
import test from 'node:test';
import { createUpdate } from '../src/modules/object/update.js';

const cases = [
    ['insert one and many values', [1, 4], [1, 0, 2, 3], [1, 2, 3, 4]],
    ['delete values', [1, 2, 3, 4], [1, 2], [1, 4]],
    ['replace values', [1, 2, 3], [1, 1, 'a', 'b'], [1, 'a', 'b', 3]],
    ['negative start', [1, 2, 3], [-1, 0, 4], [1, 2, 4, 3]],
    ['omitted delete count', [1, 2, 3], [1], [1]],
    ['empty arguments', [1, 2, 3], [], [1, 2, 3]],
    ['native boundary handling', [1, 2], [20, 2, 3], [1, 2, 3]]
];

for (const [name, input, args, expected] of cases) {
    test(`$splice matches native splice: ${name}`, () => {
        const target = { nested: { items: [...input] } };
        const native = [...input];
        native.splice(...args);
        assert.equal(createUpdate(target, { $splice: { 'nested.items': args } }), target);
        assert.deepEqual(target.nested.items, native);
        assert.deepEqual(target.nested.items, expected);
    });
}

test('$splice accepts flattened and bracket-property notation', () => {
    const flattened = { items: [1, 3] };
    assert.equal(createUpdate(flattened, { '$splice.items': [1, 0, 2] }), flattened);
    assert.deepEqual(flattened.items, [1, 2, 3]);

    const bracket = { items: [1, 3] };
    assert.equal(createUpdate(bracket, { 'items[$splice]': [1, 0, 2] }), bracket);
    assert.deepEqual(bracket.items, [1, 2, 3]);
});

test('$splice keeps the update target return contract', () => {
    const target = { items: [1, 2, 3] };
    assert.equal(createUpdate(target, { $splice: { items: [1, 1] } }), target);
    assert.deepEqual(target.items, [1, 3]);
});

for (const [name, target, update] of [
    ['non-array target', { items: 'no' }, { $splice: { items: [0, 1] } }],
    ['missing target', {}, { $splice: { items: [0, 1] } }],
    ['invalid argument container', { items: [] }, { $splice: { items: 1 } }]
]) {
    test(`$splice rejects ${name}`, () => {
        assert.equal(createUpdate(target, update), false);
    });
}

import assert from 'node:assert/strict';
import test from 'node:test';
import { createUpdate } from '../src/modules/object/update.js';

function applySlice(target, args, path = 'value') {
    const update = { $slice: { [path]: args } };
    return createUpdate(target, update);
}

for (const [name, input, args] of [
    ['exclusive end', [0, 1, 2, 3], [1, 3]],
    ['negative indexes', [0, 1, 2, 3], [-3, -1]],
    ['omitted arguments', [0, 1, 2], []],
    ['one omitted end', [0, 1, 2], [1]],
    ['empty result', [0, 1, 2], [9, 12]],
    ['out of range', [0, 1, 2], [0, 30]]
]) {
    test(`$slice matches native Array.slice: ${name}`, () => {
        const target = { nested: { value: [...input] } };
        const expected = input.slice(...args);
        assert.equal(applySlice(target, args, 'nested.value'), target);
        assert.deepEqual(target.nested.value, expected);
    });
}

test('$slice accepts flattened and bracket-property notation', () => {
    const flattened = { value: [0, 1, 2, 3] };
    assert.equal(createUpdate(flattened, { '$slice.value': [1, 3] }), flattened);
    assert.deepEqual(flattened.value, [1, 2]);

    const bracket = { value: [0, 1, 2, 3] };
    assert.equal(createUpdate(bracket, { 'value[$slice]': [1, 3] }), bracket);
    assert.deepEqual(bracket.value, [1, 2]);
});

test('$slice preserves native result types and addressing units', async () => {
    const string = { value: 'a💚bc' };
    assert.equal(applySlice(string, [1, 3]), string);
    assert.equal(string.value, '💚');

    const typed = { value: new Uint8Array([1, 2, 3, 4]) };
    const typedExpected = typed.value.slice(-3, -1);
    assert.equal(applySlice(typed, [-3, -1]), typed);
    assert.ok(typed.value instanceof Uint8Array);
    assert.deepEqual(typed.value, typedExpected);

    const buffer = { value: Uint8Array.from([1, 2, 3, 4]).buffer };
    const bufferExpected = buffer.value.slice(1, 3);
    assert.equal(applySlice(buffer, [1, 3]), buffer);
    assert.ok(buffer.value instanceof ArrayBuffer);
    assert.deepEqual([...new Uint8Array(buffer.value)], [...new Uint8Array(bufferExpected)]);

    const blob = { value: new Blob([Uint8Array.from([1, 2, 3, 4])]) };
    const blobExpected = blob.value.slice(1, 3);
    assert.equal(applySlice(blob, [1, 3]), blob);
    assert.ok(blob.value instanceof Blob);
    assert.equal(blob.value.size, blobExpected.size);
    assert.deepEqual([...new Uint8Array(await blob.value.arrayBuffer())],
        [...new Uint8Array(await blobExpected.arrayBuffer())]);

    if (typeof File !== 'undefined') {
        const file = { value: new File([Uint8Array.from([1, 2, 3])], 'sample.bin') };
        assert.equal(applySlice(file, [1, 3]), file);
        assert.ok(file.value instanceof Blob);
        assert.equal(file.value.name, undefined);
    }
});

test('$slice accepts strings and boxed strings', () => {
    const target = { text: 'hello', boxed: new String('hello') };
    assert.equal(createUpdate(target, { $slice: { text: [1, 4], boxed: [1, 4] } }), target);
    assert.equal(target.text, 'ell');
    assert.equal(target.boxed, 'ell');
});

test('$slice on missing property remains a no-op', () => {
    const target = {};
    assert.equal(createUpdate(target, { $slice: { missing: [0, 1] } }), target);
    assert.deepEqual(target, {});
});

for (const [name, target, update] of [
    ['unsupported target', { value: { length: 2 } }, { $slice: { value: [0, 1] } }],
    ['null target', { value: null }, { $slice: { value: [0, 1] } }],
    ['invalid argument container', { value: [1, 2] }, { $slice: { value: 1 } }]
]) {
    test(`$slice rejects ${name}`, () => {
        assert.equal(createUpdate(target, update), false);
    });
}

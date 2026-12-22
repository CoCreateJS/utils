import assert from "node:assert/strict";
import test from "node:test";
import vm from "node:vm";
import { resolve } from "../src/modules/resolve.js";
import browser, { resolve as browserResolve } from "../src/browser.js";
import server, { resolve as serverResolve } from "../src/server.js";

function suspend(promise) {
    try {
        resolve(promise);
        assert.fail("resolve() should suspend for an uncached Promise");
    } catch (thrown) {
        assert.ok(thrown instanceof Promise, "resolve() should throw a Promise");
        return thrown;
    }
}

test("immediate primitive values return synchronously", () => {
    for (const value of [undefined, null, false, 0, "", 42, Symbol("value")]) {
        assert.equal(resolve(value), value);
    }
});

test("objects and functions preserve reference identity", () => {
    const object = {};
    const fn = () => {};
    assert.strictEqual(resolve(object), object);
    assert.strictEqual(resolve(fn), fn);
});

test("an uncached Promise suspends and returns its value synchronously after awaiting", async () => {
    const original = Promise.resolve(42);
    await suspend(original);
    assert.equal(resolve(original), 42);
});

test("already-fulfilled Promises suspend once and then return synchronously", async () => {
    const original = Promise.resolve("ready");
    await suspend(original);
    assert.equal(resolve(original), "ready");
    assert.equal(resolve(original), "ready");
});

test("delayed asynchronous operations suspend until their result is cached", async () => {
    const original = new Promise(resolvePromise => setTimeout(() => resolvePromise("later"), 10));
    const suspension = suspend(original);
    assert.equal(await suspension, undefined);
    assert.equal(resolve(original), "later");
});

test("resolved undefined, null, false, and zero are cached distinctly", async () => {
    for (const value of [undefined, null, false, 0]) {
        const original = Promise.resolve(value);
        await suspend(original);
        assert.equal(resolve(original), value);
    }
});

test("repeated and concurrent calls can suspend on the same Promise", async () => {
    let finish;
    const original = new Promise(resolvePromise => { finish = resolvePromise; });
    const first = suspend(original);
    const second = suspend(original);
    const third = suspend(original);
    finish("shared");
    await Promise.all([first, second, third]);
    assert.equal(resolve(original), "shared");
});

test("rejected Promises propagate the rejection and remain uncached", async () => {
    const failure = new Error("expected rejection");
    const original = Promise.reject(failure);
    await assert.rejects(suspend(original), error => error === failure);
    await assert.rejects(suspend(original), error => error === failure);
});

test("cross-realm Promises pass through unchanged", async () => {
    const original = vm.runInNewContext("Promise.resolve(42)");
    assert.strictEqual(resolve(original), original);
    assert.equal(await original, 42);
});

test("custom thenables pass through unchanged without being invoked", () => {
    let invoked = false;
    const thenable = { then() { invoked = true; } };
    assert.strictEqual(resolve(thenable), thenable);
    assert.equal(invoked, false);
});

test("named and default exports expose resolve from browser and server entries", () => {
    assert.strictEqual(browserResolve, resolve);
    assert.strictEqual(browser.resolve, browserResolve);
    assert.strictEqual(serverResolve, resolve);
    assert.strictEqual(server.resolve, serverResolve);
});

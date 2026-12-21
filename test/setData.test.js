import test from "node:test";
import assert from "node:assert/strict";
import { setData } from "../src/modules/dom/setData.js";

function element(initial = {}) {
    const attrs = new Map(Object.entries(initial));
    return {
        getAttribute: key => attrs.get(key) ?? null,
        setAttribute: (key, value) => attrs.set(key, String(value)),
        hasAttribute: key => attrs.has(key),
        toggleAttribute(key, enabled) { if (enabled) attrs.set(key, ""); else attrs.delete(key); },
        closest: () => null,
        style: {},
        setValue(value) { this.value = value; }
    };
}

test("explicit destinations preserve literal values and ignore unrelated keys", async () => {
    const target = element({ key: "title" });
    const items = [1, 2];
    await setData({ elements: [target], data: { title: "a,b", "$items": items, "$style.color": "red", hidden: false } });
    assert.equal(target.getAttribute("title"), "a,b");
    assert.equal(target.items, items);
    assert.equal(target.style.color, "red");
    assert.equal(target.hasAttribute("hidden"), false);
    assert.equal(target.value, undefined);
});

test("explicit namespace bindings take precedence", async () => {
    const target = element({ "state-key": "name" });
    await setData({ elements: [target], prefix: "state", data: { name: "Frankie" } });
    assert.equal(target.value, "Frankie");
    assert.equal(target.getAttribute("name"), null);
});

test("toggling and cancellation preserve sequential method execution", async () => {
    const target = element();
    await setData({ elements: [target], toggle: true, data: { title: "one,two", hidden: [true, false] } });
    await setData({ elements: [target], toggle: true, data: { title: "one,two", hidden: [true, false] } });
    assert.equal(target.getAttribute("title"), "two");
    assert.equal(target.hasAttribute("hidden"), false);
    let active = true;
    target.pause = async () => { active = false; };
    await setData({ elements: [target], data: { "$pause": "start", title: "stale" }, isActive: () => active });
    assert.equal(target.getAttribute("title"), "two");
});

test("toggling preserves arrays and supports three or more values", async () => {
    const target = element();
    const commaTarget = element();
    const values = ["one", "two", "three"];
    for (let index = 0; index < values.length; index++) {
        await setData({ elements: [target], toggle: true, data: { title: values } });
        await setData({ elements: [commaTarget], toggle: true, data: { title: values.join(",") } });
        assert.equal(target.getAttribute("title"), values[index]);
        assert.equal(commaTarget.getAttribute("title"), values[index]);
    }
});

test("toggle defaults to literal assignment", async () => {
    const target = element();
    const values = ["one", "two"];
    await setData({ elements: [target], data: { title: values, value: "one,two" } });
    assert.equal(target.getAttribute("title"), "one,two");
    assert.equal(target.getAttribute("value"), "one,two");
});

test("assignment records retain prior values and read back assigned properties", async () => {
	const target = element({ empty: "", hidden: "" });
	let normalized = "before";
	Object.defineProperty(target, "normalized", {
		get: () => normalized,
		set: value => { normalized = String(value).toUpperCase(); }
	});
	const assignments = await setData({ elements: [target], data: { absent: "new", empty: "new", hidden: false, $normalized: "after" } });
	assert.deepEqual(assignments.map(({ key, previousValue, value }) => [key, previousValue, value]), [
		["absent", null, "new"],
		["empty", "", "new"],
		["hidden", true, false],
		["$normalized", "before", "AFTER"]
	]);
});

test("async custom control assignments record readable before and after values", async () => {
	const target = element();
	target.value = "before";
	target.getValue = async () => target.value;
	target.setValue = async value => {
		await Promise.resolve();
		target.value = String(value).toUpperCase();
	};
	const assignments = await setData({ elements: [target], data: { $value: "after" } });
	assert.deepEqual(assignments.map(({ key, previousValue, value }) => [key, previousValue, value]), [["$value", "before", "AFTER"]]);
});

test("opt-outs and unsafe property paths are ignored", async () => {
    const excluded = element({ "set-data": "false" });
    const target = element();
    await setData({ elements: [excluded, target], data: { title: "ok", "$Constructor.prototype.polluted": true } });
    assert.equal(excluded.getAttribute("title"), null);
    assert.equal(target.getAttribute("title"), "ok");
    assert.equal(Object.prototype.polluted, undefined);
});

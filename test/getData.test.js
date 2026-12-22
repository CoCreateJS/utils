import assert from "node:assert/strict";
import test from "node:test";
import { setData } from "../src/modules/dom/setData.js";
import { getData } from "../src/modules/dom/getData.js";

function makeElement(attributes, value) {
	return {
		attributes: Object.entries(attributes).map(([name, attributeValue]) => ({ name, value: attributeValue })),
		hasAttribute(name) {
			return Object.hasOwn(attributes, name);
		},
		getAttribute(name) {
			return attributes[name] ?? null;
		},
		closest() {
			return null;
		},
		async getValue() {
			return value;
		}
	};
}

test("prefixed data ignores empty JSON declarations and unrelated configuration", async () => {
	const keyed = [
		makeElement({ "unique-key": "array" }, "users"),
		makeElement({ "unique-key": "key" }, "email"),
		makeElement({ "unique-key": "value" }, "person@example.test")
	];
	const barePrefix = makeElement({ unique: "", "data-mode": "fast" }, "ignored");
	const form = {
		elements: [...keyed, barePrefix],
		querySelectorAll(selector) {
			return selector === "[unique-key]" ? keyed : [];
		}
	};

	assert.deepEqual(await getData({ form, prefix: "unique" }), {
		array: "users",
		key: "email",
		value: "person@example.test"
	});
});

test("three declaration formats use global precedence", async () => {
	const elements = [
		makeElement({ "state-key": "user.name" }, "Frankie"),
		makeElement({ "state.user.name": "Frank", "state.aria-hidden": "false", "state-on": "click" }),
		makeElement({ state: '{"user":{"name":"John","enabled":true},"firstName":"Frankie"}' })
	];
	assert.deepEqual(await getData({ elements, prefix: "state" }), {
		user: { name: "Frankie", enabled: true },
		"aria-hidden": "false",
		firstName: "Frankie"
	});
});

test("flat extraction preserves dotted paths and ignores opt-outs", async () => {
	const elements = [
		makeElement({ "state.user.name": "Frankie" }),
		makeElement({ "state.user.name": "ignored", "state-get-data": "false" }),
		makeElement({ "state.__proto__.polluted": "true" }),
		makeElement({ state: '{"unsafe":{"constructor":{}},"enabled":true}' })
	];
	assert.deepEqual(await getData({ elements, prefix: "state", normalize: false }), {
		enabled: true, "user.name": "Frankie"
	});
});

test("prefixed scalar conflicts are replaced by higher precedence paths", async () => {
	const elements = [
		makeElement({ state: '{"user":"old"}' }),
		makeElement({ "state.user.name": "Frankie" })
	];
	assert.deepEqual(await getData({ elements, prefix: "state" }), { user: { name: "Frankie" } });
});

test("setData remains key-based with an unseparated prefix", async () => {
	const keyed = makeElement({ "state-key": "name" });
	const dotted = makeElement({ "state.name": "old" });
	const values = [];
	keyed.setValue = value => values.push(value);
	dotted.setValue = () => assert.fail("dotted attribute is not a write destination");
	const form = { elements: [keyed, dotted], querySelectorAll: () => [keyed] };
	await setData({ form, prefix: "state", data: { name: "Frankie" } });
	assert.deepEqual(values, ["Frankie"]);
});

test("unprefixed keys and array accumulation remain supported", async () => {
	const elements = [makeElement({ key: "items[]" }, 1), makeElement({ key: "items[]" }, 2)];
	assert.deepEqual(await getData({ elements }), { items: [1, 2] });
});

test("explicit elements override form discovery", async () => {
	const form = { elements: [makeElement({ "state-key": "ignored" }, true)] };
	assert.deepEqual(await getData({ form, elements: [makeElement({ "state.name": "Frankie" })], prefix: "state" }), { name: "Frankie" });
});

test("discovery includes root, associated controls and descendants once", async () => {
	const root = makeElement({ "state.root": "yes" });
	const associated = makeElement({ "state-key": "items[]" }, 1);
	const descendant = makeElement({ "state.child": "yes" });
	root.nodeType = 1;
	root.elements = [associated];
	root.querySelectorAll = () => [associated, descendant];
	assert.deepEqual(await getData({ form: root, prefix: "state" }), { root: "yes", child: "yes", items: [1] });
});

test("normalization does not mutate control-owned objects", async () => {
	const original = { name: "old", enabled: true };
	const elements = [makeElement({ "state-key": "user" }, original), makeElement({ "state-key": "user.name" }, "new")];
	assert.deepEqual(await getData({ elements, prefix: "state" }), { user: { name: "new", enabled: true } });
	assert.deepEqual(original, { name: "old", enabled: true });
});

test("large array accumulation preserves order and input arrays", async () => {
	const original = [0, 1];
	const elements = [makeElement({ "state-key": "items[]" }, original)];
	for (let i = 2; i < 4096; i++) elements.push(makeElement({ "state-key": "items[]" }, i));
	assert.deepEqual(await getData({ elements, prefix: "state" }), { items: Array.from({ length: 4096 }, (_, i) => i) });
	assert.deepEqual(original, [0, 1]);
});

test("higher precedence parent replaces lower precedence child", async () => {
	const elements = [makeElement({ "state-key": "user" }, "new"), makeElement({ "state.user.name": "old" })];
	assert.deepEqual(await getData({ elements, prefix: "state" }), { user: "new" });
});

test("grouped array scalar conflicts resolve to nested objects", async () => {
	const elements = [makeElement({ "state-key": "items[a]" }, "old"), makeElement({ "state-key": "items[a].name" }, "new")];
	assert.deepEqual(await getData({ elements, prefix: "state" }), { items: [{ name: "new" }] });
});

test("whole object controls reject unsafe nested paths", async () => {
	const elements = [makeElement({ "state-key": "{}" }, JSON.parse('{"unsafe":{"__proto__":{"polluted":true}},"enabled":true}'))];
	assert.deepEqual(await getData({ elements, prefix: "state" }), { enabled: true });
});

test("invalid JSON and template controls do not interrupt collection", async () => {
	const excluded = makeElement({ "state-key": "ignored" }, true);
	excluded.closest = () => ({});
	const elements = [excluded, makeElement({ state: "{invalid", "state.name": "Frankie" })];
	assert.deepEqual(await getData({ elements, prefix: "state" }), { name: "Frankie" });
});

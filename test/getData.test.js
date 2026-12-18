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

test("setData remains key-based with an unseparated prefix", () => {
	const keyed = makeElement({ "state-key": "name" });
	const dotted = makeElement({ "state.name": "old" });
	const values = [];
	keyed.setValue = value => values.push(value);
	dotted.setValue = () => assert.fail("dotted attribute is not a write destination");
	const form = { elements: [keyed, dotted], querySelectorAll: () => [keyed] };
	setData({ form, prefix: "state", data: { name: "Frankie" } });
	assert.deepEqual(values, ["Frankie"]);
});

test("unprefixed keys and array accumulation remain supported", async () => {
	const elements = [makeElement({ key: "items[]" }, 1), makeElement({ key: "items[]" }, 2)];
	assert.deepEqual(await getData({ elements }), { items: [1, 2] });
});

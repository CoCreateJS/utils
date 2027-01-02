import assert from "node:assert/strict";
import { test } from "node:test";
import { getAttributeNames, getAttributes, setAttributeNames } from "../src/modules/dom/attributes.js";

test("attribute helpers use explicit mappings without a global configuration", () => {
	const values = { "data-id": "item-1", name: "Record", title: "ignored" };
	const element = {
		attributes: Object.entries(values).map(([name, value]) => ({ name, value })),
		getAttribute: name => values[name]
	};
	const attributeNames = { "data-id": "uuid", name: "name" };

	assert.deepEqual(getAttributes(element, attributeNames), { uuid: "item-1", name: "Record" });
	assert.deepEqual(getAttributeNames(["uuid", "name", "missing"], attributeNames), ["data-id", "name"]);
	assert.deepEqual(getAttributes(element), {});
	assert.deepEqual(getAttributeNames(["uuid"]), []);
});

test("setAttributeNames returns a merged mapping without mutating global state", () => {
	const current = { "data-id": "uuid", key: "key" };
	const additions = { identifier: "uuid", title: "title" };
	const originalGlobal = globalThis.CoCreateConfig;

	try {
		globalThis.CoCreateConfig = { attributes: { untouched: "value" } };
		assert.deepEqual(setAttributeNames(additions, false, current), {
			"data-id": "uuid", key: "key", title: "title"
		});
		assert.deepEqual(setAttributeNames(additions, true, current), {
			identifier: "uuid", key: "key", title: "title"
		});
		assert.deepEqual(globalThis.CoCreateConfig.attributes, { untouched: "value" });
	} finally {
		if (originalGlobal === undefined) delete globalThis.CoCreateConfig;
		else globalThis.CoCreateConfig = originalGlobal;
	}
});

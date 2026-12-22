import assert from "node:assert/strict";
import test from "node:test";
import { getData } from "../src/modules/dom/getData.js";
import { setData } from "../src/modules/dom/setData.js";

const element = (attributes, value, template = false) => ({
    nodeType: 1,
    hasAttribute: name => Object.hasOwn(attributes, name),
    getAttribute: name => attributes[name] ?? null,
    getValue: async function (options) { this.valueOptions = options; return value; },
    closest: () => template ? {} : null
});

test("explicit selection, normalized creation and raw mutation paths", async () => {
    const fields = [
        element({ key: "address.country" }, "Costa Rica"),
        element({ key: "roles[]" }, "admin"),
        element({ key: "roles[]" }, ["developer"]),
        element({ key: "hidden", "get-data": "false" }, "hidden"),
        element({ key: "template" }, "hidden", true),
        element({ key: "__proto__.unsafe" }, true),
        element({ key: "constructor.prototype.unsafe" }, true)
    ];
    const form = { elements: [element({ key: "outside" }, 1)] };
    assert.deepEqual(await getData({ form, elements: fields }), {
        address: { country: "Costa Rica" }, roles: ["admin", "developer"]
    });
    assert.deepEqual(await getData({ elements: fields, normalize: false }), {
        "address.country": "Costa Rica", "roles[]": ["admin", "developer"]
    });
    assert.deepEqual(await getData({ elements: [element({ key: "$rename.firstName" }, "first.name")], normalize: false }),
        { "$rename.firstName": "first.name" });
    assert.deepEqual(await getData({ form, elements: [] }), {});
    assert.equal({}.unsafe, undefined);
});

test("default form discovery and a named prefix select their key declarations", async () => {
    const key = element({ "api-key": "contact.name" }, "Frankie");
    const excluded = element({ "api-key": "hidden", "api-get-data": "false" }, 1);
    const form = { elements: [key, excluded], querySelectorAll: () => [key] };
    assert.deepEqual(await getData({ form, prefix: "api" }), { contact: { name: "Frankie" } });
});

test("getData passes named prefixes to dataKey without affecting ordinary keys", async () => {
	const namespaced = element({ "api-key": "name" }, "Frankie");
	const ordinary = element({ key: "name" }, "Frankie");
	const literal = element({ apikey: "name" }, "Frankie");
	await getData({ elements: [namespaced], prefix: "api" });
	await getData({ elements: [ordinary] });
	await getData({ elements: [literal], prefix: "api" });
	assert.deepEqual(namespaced.valueOptions, { dataKey: "api" });
	assert.equal(ordinary.valueOptions, undefined);
	assert.equal(literal.valueOptions, undefined);
});

test("empty and named prefixes work for get and set", async () => {
    for (const prefix of ["", "api"]) {
        let received;
        const namespace = prefix ? prefix + "-" : "";
        const field = element({ [namespace + "key"]: "value" }, "read");
        field.setValue = value => { received = value; };
        const form = { elements: [field] };
        assert.deepEqual(await getData({ form, prefix }), { value: "read" });
        await setData({ form, prefix, data: { value: "written" } });
        assert.equal(received, "written");
        const blocked = element({ [namespace + "key"]: "value", [namespace + "get-data"]: "false", [namespace + "set-data"]: "false" }, "ignored");
        blocked.setValue = () => assert.fail("excluded");
        assert.deepEqual(await getData({ form: { elements: [blocked] }, prefix }), {});
        await setData({ form: { elements: [blocked] }, prefix, data: { value: "ignored" } });
    }
});


test("whole-document controls merge fields for normalized and raw collection", async () => {
    const targets = [
        element({ key: "{}" }, { name: "Frankie", "address.country": "Costa Rica", roles: ["admin"] }),
        element({ key: "name" }, "Frank"),
        element({ key: "{}" }, [{ ignored: true }]),
        element({ key: "{}" }, "invalid")
    ];
    assert.deepEqual(await getData({ elements: targets }), {
        name: "Frank", address: { country: "Costa Rica" }, roles: ["admin"]
    });
    assert.deepEqual(await getData({ elements: targets, normalize: false }), {
        name: "Frank", "address.country": "Costa Rica", roles: ["admin"]
    });
});

import assert from "node:assert/strict";
import test from "node:test";
import { getData } from "../src/modules/dom/getData.js";

const element = (attributes, value, template = false) => ({
    nodeType: 1,
    hasAttribute: name => Object.hasOwn(attributes, name),
    getAttribute: name => attributes[name] ?? null,
    getValue: async () => value,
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

test("default form discovery and existing dash-prefixed API remain compatible", async () => {
    const key = element({ "api-key": "contact.name" }, "Frankie");
    const excluded = element({ "api-key": "hidden", "api-get-data": "false" }, 1);
    const form = { elements: [key, excluded], querySelectorAll: () => [key] };
    assert.deepEqual(await getData({ form, prefix: "api" }), { contact: { name: "Frankie" } });
});

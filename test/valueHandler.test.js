import assert from "node:assert/strict";
import test from "node:test";
import { decodeValue } from "../src/modules/valueHandler.js";

test("HTML entity decoding is unsupported without a browser document", () => {
    const value = "&lt;p&gt;&copy; APIs&lt;/p&gt;";
    assert.equal(decodeValue(value, "html-entities"), value);
});

test("HTML entity decoding uses native browser parsing", () => {
    const originalDocument = globalThis.document;
    globalThis.document = {
        createElement() {
            let textContent;
            return {
                set innerHTML(value) {
                    textContent = value
                        .replaceAll("&lt;", "<")
                        .replaceAll("&gt;", ">")
                        .replaceAll("&copy;", "©");
                },
                get textContent() { return textContent; }
            };
        }
    };

    try {
        assert.equal(decodeValue("&lt;p&gt;&copy; APIs&lt;/p&gt;", "html-entities"), "<p>© APIs</p>");
    } finally {
        if (originalDocument === undefined) delete globalThis.document;
        else globalThis.document = originalDocument;
    }
});

test("other decoding transformations remain available on the server", () => {
    assert.equal(decodeValue("dGVzdA==", "base64"), "test");
    assert.deepEqual(decodeValue('{"ok":true}', "json"), { ok: true });
});

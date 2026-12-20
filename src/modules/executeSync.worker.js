import { serialize, deserialize } from "./serialize.js";

let memory;

globalThis.addEventListener("message", async ({ data }) => {
    if (!data || !(data.request instanceof Uint8Array)) return;

    const { module, method, request, buffer, capacity } = data;
    if (buffer instanceof SharedArrayBuffer) {
        memory = {
            state: new Int32Array(buffer, 0, 2),
            bytes: new Uint8Array(buffer, 8)
        };
    }
    if (!memory) return;
    const { state, bytes } = memory;
    let status = 1;
    let result;

    try {
        const args = deserialize(request);
        const exports = await import(/* webpackIgnore: true */ module);
        result = await exports[method](...args);
    } catch (error) {
        status = 2;
        result = error;
    }

    try {
        const encoded = serialize(result);
        if (encoded.length > capacity || encoded.length > bytes.length) {
            status = 3;
        } else {
            bytes.set(encoded);
            Atomics.store(state, 1, encoded.length);
        }
    } catch {
        status = 4;
    }

    Atomics.store(state, 0, status);
});
setTimeout(() => globalThis.postMessage({ type: "executeSync:ready" }), 0);

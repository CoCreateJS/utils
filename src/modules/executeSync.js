/**
 * Experimental browser-only synchronous execution bridge.
 * Operations are trusted, independently importable module exports.
 * Arguments and results use the standalone graph codec.
 * The calling thread is blocked until completion or timeout.
 * Call and await executeSync.init() before executing; close() releases the worker.
 */
import { serialize, deserialize } from "./serialize.js";

let worker;
let initialization;
let ready = false;
let cancelInitialization;
let memory;

executeSync.init = function ({ timeout = 5000 } = {}) {
    if (initialization) return initialization;
    if (typeof Worker !== "function" ||
        typeof SharedArrayBuffer !== "function" ||
        globalThis.crossOriginIsolated !== true)
        return Promise.reject(new Error("executeSync requires cross-origin isolated Web Workers"));
    if (!Number.isFinite(timeout) || timeout <= 0)
        return Promise.reject(new RangeError("Invalid executeSync initialization timeout"));

    try {
        worker = new Worker(new URL("./executeSync.js", import.meta.url), { type: "module" });
    } catch (error) {
        return Promise.reject(error);
    }

    const current = worker;
    initialization = new Promise((resolve, reject) => {
        const timer = setTimeout(() => fail(new Error("executeSync initialization timed out")), timeout);
        function cleanup() {
            clearTimeout(timer);
            current.removeEventListener("message", onReady);
            cancelInitialization = undefined;
        }
        function fail(error) {
            if (worker !== current) return;
            cleanup();
            ready = false;
            worker = undefined;
            initialization = undefined;
            current.terminate();
            reject(error);
        }
        function onReady(event) {
            if (event.data?.type !== "executeSync:ready") return;
            cleanup();
            ready = true;
            resolve();
        }
        cancelInitialization = fail;
        current.addEventListener("message", onReady);
        current.addEventListener("error", () => {
            if (worker !== current) return;
            if (!ready) fail(new Error("executeSync worker initialization failed"));
            else executeSync.close();
        });
    });
    return initialization;
};

executeSync.close = function () {
    memory = undefined;
    if (cancelInitialization) {
        cancelInitialization(new Error("executeSync initialization cancelled"));
        return;
    }
    worker?.terminate();
    worker = undefined;
    initialization = undefined;
    ready = false;
};

export function executeSync({ module, method = "default", args = [] }, {
    timeout = 1000,
    capacity = 65536
} = {}) {
    if (!ready)
        throw new Error("executeSync requires awaiting executeSync.init()");

    if (!Number.isFinite(timeout) || timeout <= 0 ||
        !Number.isSafeInteger(capacity) || capacity < 1 || capacity > 16777216)
        throw new RangeError("Invalid executeSync timeout or capacity");

    const url = new URL(module, globalThis.location.href).href;
    const request = serialize(args);
    if (!memory || memory.bytes.length < capacity) {
        const buffer = new SharedArrayBuffer(8 + capacity);
        memory = {
            buffer,
            state: new Int32Array(buffer, 0, 2),
            bytes: new Uint8Array(buffer, 8),
            sent: false
        };
    }
    const { buffer, state, bytes } = memory;
    Atomics.store(state, 1, 0);
    Atomics.store(state, 0, 0);
    const deadline = performance.now() + timeout;
    worker.postMessage({
        module: url, method, request, capacity,
        buffer: memory.sent ? undefined : buffer
    }, [request.buffer]);
    memory.sent = true;

    let status;
    let polls = 0;
    while ((status = Atomics.load(state, 0)) === 0) {
        if ((polls++ & 63) === 0 && performance.now() >= deadline) {
            executeSync.close();
            throw new Error("executeSync timed out");
        }
    }

    if (status === 3)
        throw new RangeError("executeSync result exceeds shared memory capacity");
    if (status === 4)
        throw new Error("executeSync could not serialize the result");

    const length = Atomics.load(state, 1);
    if ((status !== 1 && status !== 2) || length < 4 || length > capacity)
        throw new Error("Invalid executeSync response");

    const result = deserialize(bytes.subarray(0, length));
    if (status === 2) throw result;
    return result;
}

if (typeof DedicatedWorkerGlobalScope !== "undefined" &&
    globalThis instanceof DedicatedWorkerGlobalScope) {
    const modules = new Map();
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
            let exports = modules.get(module);
            if (!exports) {
                exports = await import(module);
                modules.set(module, exports);
            }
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
}

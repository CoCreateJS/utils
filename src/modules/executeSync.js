/**
 * Experimental browser-only synchronous execution bridge.
 * Operations are trusted, independently importable module exports.
 * Arguments use structured clone; results must be JSON-compatible or undefined.
 * The calling thread is blocked until completion or timeout.
 * Call and await executeSync.init() before executing; close() releases the worker.
 */
let worker;
let initialization;
let ready = false;
let cancelInitialization;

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
    const buffer = new SharedArrayBuffer(8 + capacity);
    const state = new Int32Array(buffer, 0, 2);
    const bytes = new Uint8Array(buffer, 8);
    const deadline = performance.now() + timeout;
    worker.postMessage({ module: url, method, args, buffer });

    let status;
    while ((status = Atomics.load(state, 0)) === 0) {
        if (performance.now() >= deadline) {
            executeSync.close();
            throw new Error("executeSync timed out");
        }
    }

    if (status === 3)
        throw new RangeError("executeSync result exceeds shared memory capacity");
    if (status === 4)
        throw new Error("executeSync could not serialize the result");

    const result = JSON.parse(new TextDecoder().decode(
        bytes.slice(0, Atomics.load(state, 1))
    ));

    if (status === 2) {
        const error = new Error(result.message);
        error.name = result.name;
        if (result.stack) error.stack = result.stack;
        throw error;
    }

    return result.value;
}

if (typeof DedicatedWorkerGlobalScope !== "undefined" &&
    globalThis instanceof DedicatedWorkerGlobalScope) {
    globalThis.addEventListener("message", async ({ data }) => {
        if (!(data?.buffer instanceof SharedArrayBuffer)) return;

        const { module, method, args, buffer } = data;
        const state = new Int32Array(buffer, 0, 2);
        const bytes = new Uint8Array(buffer, 8);
        let status = 1;
        let result;

        try {
            const exports = await import(module);
            result = { value: await exports[method](...args) };
        } catch (error) {
            status = 2;
            result = {
                name: String(error?.name ?? "Error"),
                message: String(error?.message ?? error),
                stack: error?.stack
            };
        }

        try {
            const encoded = new TextEncoder().encode(JSON.stringify(result));
            if (encoded.length > bytes.length) {
                status = 3;
            } else {
                bytes.set(encoded);
                Atomics.store(state, 1, encoded.length);
            }
        } catch {
            status = 4;
        }

        Atomics.store(state, 0, status);
        Atomics.notify(state, 0);
    });
    setTimeout(() => globalThis.postMessage({ type: "executeSync:ready" }), 0);
}

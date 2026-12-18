// One registry pair per loaded copy of this package in each JS runtime.
const exact = new Map();
const expressions = new Map();
let evaluator;

const registryFor = event => event.includes("$") ? expressions : exact;

function evaluateExpression(expression, node, payload) {
    evaluator ??= import("@cocreate/evaluate");
    return evaluator.then(({ evaluateAsync }) =>
        evaluateAsync({ executeAST: expression, node, payload }));
}

function register(event, listener, once = false) {
    if (typeof event !== "string") throw new TypeError("Event name must be a string.");
    if (typeof listener !== "function") throw new TypeError("Event listener must be a function.");
    const registry = registryFor(event);
    let bucket = registry.get(event);
    if (!bucket) {
        bucket = { entries: new Set(), byListener: new Map() };
        registry.set(event, bucket);
    }
    const entry = { listener, once };
    let registrations = bucket.byListener.get(listener);
    if (!registrations) {
        registrations = new Set();
        bucket.byListener.set(listener, registrations);
    }
    registrations.add(entry);
    bucket.entries.add(entry);
    return api;
}

export const on = (event, listener) => register(event, listener);
export const once = (event, listener) => register(event, listener, true);

export function off(event, listener) {
    if (typeof event !== "string") return api;
    const registry = registryFor(event);
    const bucket = registry.get(event);
    const registrations = bucket?.byListener.get(listener);
    if (!registrations) return api;
    for (const entry of registrations) bucket.entries.delete(entry);
    bucket.byListener.delete(listener);
    if (!bucket.entries.size) registry.delete(event);
    return api;
}

function take(registry, event) {
    const bucket = registry.get(event);
    if (!bucket) return [];
    const entries = [...bucket.entries];
    for (const entry of entries) {
        if (!entry.once) continue;
        bucket.entries.delete(entry);
        const registrations = bucket.byListener.get(entry.listener);
        registrations.delete(entry);
        if (!registrations.size) bucket.byListener.delete(entry.listener);
    }
    if (!bucket.entries.size) registry.delete(event);
    return entries;
}

async function dispatch(event, payload) {
    const calls = take(exact, event).map(({ listener }) =>
        Promise.resolve().then(() => listener.call(api, payload)));
    const expressionsToCheck = [...expressions.keys()];
    for (const expression of expressionsToCheck) {
        const node = new Proxy(Object(event), {
            get(target, key) {
                const value = target[key];
                return typeof value === "function" ? value.bind(event) : value;
            }
        });
        const match = await evaluateExpression(expression, node, payload);
        if (match === true || match === event) {
            calls.push(...take(expressions, expression).map(({ listener }) =>
                Promise.resolve().then(() => listener.call(api, payload))));
        }
    }
    const replies = await Promise.all(calls);
    const requestUUID = payload?.uuid;
    if (typeof requestUUID !== "string" || requestUUID.length === 0) return payload;
    return replies.find(reply =>
        typeof reply?.uuid === "string" && reply.uuid === requestUUID) || payload;
}

export function emit(event, payload) {
    if (typeof event !== "string") throw new TypeError("Event name must be a string.");
    const hadListeners = (exact.get(event)?.entries.size || 0) > 0;
    const task = dispatch(event, payload);
    if (payload?.await === true) return task;
    task.catch(error => {
        try {
            if (typeof globalThis.reportError === "function") globalThis.reportError(error);
            else if (typeof globalThis.CoCreate?.onEventError === "function")
                globalThis.CoCreate.onEventError(error, event, payload);
            else console.error("[@cocreate/utils] Event listener dispatch failed:", error);
        } catch (reportingError) {
            console.error("[@cocreate/utils] Event error handler failed:", reportingError);
        }
    });
    return hadListeners;
}

const api = { on, once, off, emit };
export default api;

/**
 * Creates an isolated CoCreate event instance.
 *
 * Expression event names use the Evaluate AST convention. Names containing
 * `$` are evaluated with `{ executeAST, node, payload }` when an event emits.
 *
 * @param {Object} [options]
 * @param {Function} [options.evaluate] Evaluate-compatible async function.
 * @param {Object} [options.context] `this` value used to call listeners.
 * @returns {{ on: Function, once: Function, off: Function, emit: Function }}
 * @public
 * @environment isomorphic
 */
export function createEvents({ evaluate, context } = {}) {
    const exact = new Map();
    const expressions = new Map();

    function registry(event) {
        return typeof event === 'string' && event.includes('$') ? expressions : exact;
    }

    function on(event, listener) {
        if (typeof event !== 'string') throw new TypeError('Event name must be a string.');
        if (typeof listener !== 'function') throw new TypeError('Event listener must be a function.');
        const listeners = registry(event);
        const registered = listeners.get(event) || [];
        registered.push({ listener, once: false });
        listeners.set(event, registered);
        return api;
    }

    function once(event, listener) {
        if (typeof event !== 'string') throw new TypeError('Event name must be a string.');
        if (typeof listener !== 'function') throw new TypeError('Event listener must be a function.');
        const listeners = registry(event);
        const registered = listeners.get(event) || [];
        registered.push({ listener, once: true });
        listeners.set(event, registered);
        return api;
    }

    function off(event, listener) {
        const listeners = registry(event);
        const registered = listeners.get(event);
        if (!registered) return api;
        const remaining = registered.filter(entry => entry.listener !== listener);
        if (remaining.length) listeners.set(event, remaining);
        else listeners.delete(event);
        return api;
    }

    function takeListeners(listeners, event) {
        const registered = listeners.get(event) || [];
        // Remove one-time entries before invocation, including on reentrant emit.
        const remaining = registered.filter(entry => !entry.once);
        if (remaining.length) listeners.set(event, remaining);
        else listeners.delete(event);
        return registered;
    }

    async function execute(event, payload) {
        const exactListeners = takeListeners(exact, event);
        const exactResults = exactListeners.map(({ listener }) =>
            Promise.resolve().then(() => listener.call(context, payload)));

        const expressionResults = [];
        for (const expression of [...expressions.keys()]) {
            const node = new Proxy(Object(event), {
                get(target, key) {
                    const value = target[key];
                    return typeof value === 'function' ? value.bind(event) : value;
                }
            });
            const match = typeof evaluate === 'function'
                ? await evaluate({ executeAST: expression, node, payload })
                : expression;
            if (match !== true && match !== event) continue;
            expressionResults.push(...takeListeners(expressions, expression)
                .map(({ listener }) => Promise.resolve().then(() => listener.call(context, payload))));
        }

        const replies = await Promise.all([...exactResults, ...expressionResults]);
        return replies.find(reply => reply?.uuid === payload?.uuid) || payload;
    }

    function emit(event, payload) {
        const shouldAwait = payload?.await === true;
        const task = execute(event, payload);
        if (shouldAwait) return task;
        // Dispatch still evaluates expression subscriptions and runs async listeners.
        task.catch(error => {
            if (typeof context?.onEventError === 'function') context.onEventError(error, event, payload);
            else if (typeof globalThis.reportError === 'function') globalThis.reportError(error);
        });
        return (exact.get(event)?.length || 0) > 0;
    }

    const api = { on, once, off, emit };
    return api;
}

export default createEvents;

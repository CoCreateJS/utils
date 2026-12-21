import { resolveProperty } from "../object/resolveProperty.js";

const booleanAttributes = new Set(["allowfullscreen", "async", "autofocus", "autoplay", "checked", "controls", "default", "defer", "disabled", "formnovalidate", "hidden", "inert", "ismap", "itemscope", "loop", "multiple", "muted", "nomodule", "novalidate", "open", "playsinline", "readonly", "required", "reversed", "selected"]);
const unsafe = new Set(["__proto__", "constructor", "prototype"]);
const enabled = value => value !== false && value !== null && value !== undefined && String(value).toLowerCase() !== "false";

/**
 * Apply one operation to an explicit element.
 * Toggling is opt-in; literal assignments preserve arrays and comma-separated strings.
 */
export function applyElementData(element, key, raw, { toggle = false, deactivate = false, dispatch, isActive = () => true } = {}) {
    if (!isActive() || typeof key !== "string" || !key) return;
    const values = toggle ? (Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(",").map(value => value.trim()) : [raw]) : null;
    if (toggle && !values.length) return;
    const next = old => deactivate ? "" : toggle ? values[(values.indexOf(old) + 1) % values.length] : raw;

    if (toggle && key === "class") {
        const previousValue = element.getAttribute(key);
        const tokens = value => typeof value === "string" ? value.trim().split(/\s+/).filter(Boolean) : [];
        const old = values.find(value => tokens(value).length && tokens(value).every(name => element.classList.contains(name))) || "";
        const value = next(old);
        if (old) element.classList.remove(...tokens(old));
        if (value) element.classList.add(...tokens(value));
        return { element, key, previousValue, value: element.getAttribute(key) };
    }
    if (toggle && key === "style") {
        const previousValue = element.getAttribute(key);
        const old = values.find(value => typeof value === "string" && value.trim() && element.getAttribute("style")?.replace(/\s/g, "").includes(value.replace(/\s/g, ""))) || "";
        if (old) element.style.removeProperty(old.split(":")[0].trim());
        const value = next(old);
        if (typeof value === "string" && value) for (const declaration of value.split(";")) {
            const index = declaration.indexOf(":");
            if (index > 0) element.style.setProperty(declaration.slice(0, index).trim(), declaration.slice(index + 1).trim());
        }
        return { element, key, previousValue, value: element.getAttribute(key) };
    }
    if (key.toLowerCase() === "$value" && typeof element.setValue === "function") {
        const canRead = typeof element.getValue === "function" || "value" in element;
        const read = () => typeof element.getValue === "function" ? element.getValue() : element.value;
        const write = previousValue => {
            if (!isActive()) return;
            const value = next(previousValue);
            const result = element.setValue(value, { dispatch });
            const record = () => {
                const actual = canRead ? read() : value;
                const assignment = resolved => ({ element, key, previousValue, value: resolved });
                return actual?.then ? actual.then(assignment) : assignment(actual);
            };
            return result?.then ? result.then(record) : record();
        };
        const previousValue = canRead ? read() : undefined;
        return previousValue?.then ? previousValue.then(write) : write(previousValue);
    }
    if (key.startsWith("$")) {
        const parts = key.slice(1).split(".");
        if (parts.some(part => !part || unsafe.has(part.toLowerCase()))) return;
        let target = element;
        const name = parts.pop();
        for (const part of parts) {
            const property = resolveProperty(target, part) ?? part;
            target = target[property];
            if (target == null) return;
        }
        const property = resolveProperty(target, name) ?? name;
        const old = target[property];
        const value = next(old);
        if (typeof old === "function") {
            const result = old.call(target, value);
            return result?.then ? result.then(() => undefined) : undefined;
        }
        target[property] = value;
        return { element, key, previousValue: old, value: target[property] };
    } else if (booleanAttributes.has(key.toLowerCase())) {
        const previousValue = element.hasAttribute(key);
        const states = toggle ? values.map(enabled) : null;
        const value = toggle ? states[(states.indexOf(previousValue) + 1) % states.length] : enabled(raw);
        element.toggleAttribute(key, !deactivate && value === true);
        return { element, key, previousValue, value: element.hasAttribute(key) };
    } else {
        const previousValue = element.getAttribute(key);
        element.setAttribute(key, next(toggle ? previousValue : undefined));
        return { element, key, previousValue, value: element.getAttribute(key) };
    }
}

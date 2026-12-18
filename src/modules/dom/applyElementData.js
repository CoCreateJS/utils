import { resolveProperty } from "../object/resolveProperty.js";

const booleanAttributes = new Set(["allowfullscreen", "async", "autofocus", "autoplay", "checked", "controls", "default", "defer", "disabled", "formnovalidate", "hidden", "inert", "ismap", "itemscope", "loop", "multiple", "muted", "nomodule", "novalidate", "open", "playsinline", "readonly", "required", "reversed", "selected"]);
const unsafe = new Set(["__proto__", "constructor", "prototype"]);
const enabled = value => value !== false && value !== null && value !== undefined && String(value).toLowerCase() !== "false";

/**
 * Apply one operation to an explicit element.
 * Cycling is opt-in; literal assignments preserve arrays and comma-separated strings.
 */
export function applyElementData(element, key, raw, { cycle = false, deactivate = false, dispatch, isActive = () => true } = {}) {
    if (!isActive() || typeof key !== "string" || !key) return;
    const values = cycle ? (Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(",").map(value => value.trim()) : [raw]) : [raw];
    const next = old => deactivate ? "" : cycle ? values[(values.indexOf(old) + 1) % values.length] : raw;

    if (cycle && key === "class") {
        const old = values.find(value => value.split(" ").every(name => element.classList.contains(name))) || "";
        const value = next(old);
        if (old) element.classList.remove(...old.split(" "));
        if (value) element.classList.add(...value.split(" "));
        return;
    }
    if (cycle && key === "style") {
        const old = values.find(value => element.getAttribute("style")?.replace(/\s/g, "").includes(value.replace(/\s/g, ""))) || "";
        if (old) element.style.removeProperty(old.split(":")[0].trim());
        const value = next(old);
        if (value) for (const declaration of value.split(";")) {
            const index = declaration.indexOf(":");
            if (index > 0) element.style.setProperty(declaration.slice(0, index).trim(), declaration.slice(index + 1).trim());
        }
        return;
    }
    if (key.toLowerCase() === "$value" && typeof element.setValue === "function") {
        const write = old => {
            if (isActive()) return element.setValue(next(old), { dispatch });
        };
        if (!cycle) return write();
        const old = element.getValue();
        return old?.then ? old.then(write) : write(old);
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
        if (typeof old === "function") return old.call(target, value);
        target[property] = value;
    } else if (booleanAttributes.has(key.toLowerCase())) {
        const states = values.map(enabled);
        const value = cycle ? states[(states.indexOf(element.hasAttribute(key)) + 1) % states.length] : enabled(raw);
        element.toggleAttribute(key, !deactivate && value === true);
    } else {
        element.setAttribute(key, next(cycle ? element.getAttribute(key) : undefined));
    }
}

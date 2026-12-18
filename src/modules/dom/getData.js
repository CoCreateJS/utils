import { dotNotationToObject } from "../object/dotNotationToObject.js";

export function getDataElements({ form, elements: targets, prefix, operation }) {
	if (!form && !targets) return [];

	const namespace = prefix ? `${prefix}-` : "";
	const keyAttribute = `${namespace}key`;
	const directionAttribute = operation ? `${namespace}${operation}-data` : null;
	const elements = new Set();

	const discoverDeclarations = operation === "get" && !!prefix;
	const dottedPrefix = discoverDeclarations ? `${prefix}.` : null;
	const matches = (element) => {
		if (element?.hasAttribute?.(keyAttribute)) return true;
		if (!discoverDeclarations || !element?.hasAttribute) return false;
		if (element.hasAttribute(prefix)) return true;
		for (const attribute of element.attributes || []) {
			if (attribute.name.startsWith(dottedPrefix) && attribute.name.length > dottedPrefix.length) return true;
		}
		return false;
	};

	if (targets) {
		for (const element of targets) if (matches(element)) elements.add(element);
	} else {
		if (form.nodeType === 1 && matches(form)) elements.add(form);

		for (const element of Array.from(form.elements || [])) {
			if (matches(element)) elements.add(element);
		}

		if (discoverDeclarations) {
			form.querySelectorAll?.("*").forEach(element => {
				if (matches(element)) elements.add(element);
			});
		} else {
			form.querySelectorAll?.(`[${keyAttribute}]`).forEach(element => elements.add(element));
		}
	}

	return Array.from(elements).filter((element) =>
		!element.closest?.("[template]") &&
		(!directionAttribute || element.getAttribute(directionAttribute) !== "false")
	);
}

const unsafePath = /(?:^|[.\[\]])(?:__proto__|constructor|prototype)(?:$|[.\[\]])/;
const safePath = path => !!path && !unsafePath.test(path);

function safeValue(value, seen = new WeakSet()) {
	if (!value || typeof value !== "object" || seen.has(value)) return true;
	seen.add(value);
	for (const [key, field] of Object.entries(value)) {
		if (!safePath(key) || !safeValue(field, seen)) return false;
	}
	return true;
}

function assign(data, path, value) {
	if (!safePath(path) || value === undefined || !safeValue(value)) return;
	delete data[path];
	data[path] = value;
}

function collectObject(data, object) {
	if (Object.prototype.toString.call(object) !== "[object Object]") return;
	for (const [path, value] of Object.entries(object)) assign(data, path, value);
}

function cloneValue(value) {
	if (Array.isArray(value)) return value.map(cloneValue);
	if (value && Object.getPrototypeOf(value) === Object.prototype) {
		return Object.fromEntries(Object.entries(value).map(([key, field]) => [key, cloneValue(field)]));
	}
	return value;
}

/**
 * Collects unprefixed keys or prefixed JSON objects, dotted attributes and explicit keys.
 * Precedence: JSON object, dotted attributes, explicit keys.
 * A `get-data="false"` or `{prefix}-get-data="false"` attribute opts an element out.
 * Supply the namespace without a trailing delimiter.
 * A key of `{}` merges the properties of a single object into the collected data.
 * Dotted and array keys use the same conversion convention as CoCreate API.
 *
 * Explicit elements take precedence over form discovery. Set normalize=false
 * to preserve dotted and operator paths for mutation consumers.
 * @param {{ form?: Element|Document, elements?: Iterable<Element>, prefix?: string, normalize?: boolean }} options
 * @returns {Promise<Object>}
 */
export async function getData({ form, elements, prefix, normalize = true } = {}) {
	const objects = Object.create(null);
	const attributes = Object.create(null);
	const keys = Object.create(null);
	const keyAttribute = prefix ? `${prefix}-key` : "key";
	const dottedPrefix = `${prefix}.`;

	for (const element of getDataElements({ form, elements, prefix, operation: "get" })) {
		if (prefix) {
			if (element.hasAttribute(prefix)) {
				let object;
				try {
					object = JSON.parse(element.getAttribute(prefix));
				} catch {
					// Ignore invalid JSON declarations.
				}
				collectObject(objects, object);
			}
			for (const attribute of element.attributes || []) {
				if (attribute.name.startsWith(dottedPrefix))
					assign(attributes, attribute.name.slice(dottedPrefix.length), attribute.value);
			}
		}

		const key = element.getAttribute(keyAttribute);
		if (!safePath(key) || typeof element.getValue !== "function") continue;
		const value = await element.getValue(prefix ? { dataKey: prefix } : undefined);
		if (value === undefined) continue;

		if (key === "{}") collectObject(keys, value);
		else if (key.endsWith("[]")) {
			if (!safeValue(value)) continue;
			const previous = keys[key];
			assign(keys, key, [...(Array.isArray(previous) ? previous : previous === undefined ? [] : [previous]), ...(Array.isArray(value) ? value : [value])]);
		} else assign(keys, key, value);
	}

	const data = Object.create(null);
	for (const source of [objects, attributes, keys]) {
		for (const path of Object.keys(source)) {
			delete data[path];
			data[path] = source[path];
		}
	}
	if (!normalize) return { ...data };
	for (const path of Object.keys(data)) data[path] = cloneValue(data[path]);
	return dotNotationToObject(data);
}

export default getData;

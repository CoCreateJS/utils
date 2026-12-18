import { dotNotationToObject } from "../object/dotNotationToObject.js";

export function getDataElements({ form, elements: targets, prefix, operation }) {
	if (!form && !targets) return [];

	const keyAttribute = `${prefix ? `${prefix}-` : ""}key`;
	const directionAttribute = operation ? `${prefix ? `${prefix}-` : ""}${operation}-data` : null;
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
	const data = Object.create(null);
	const targets = getDataElements({ form, elements, prefix, operation: "get" });
	const safePath = path => !!path && !path.split(/[.\[\]]/).some(part => ["__proto__", "constructor", "prototype"].includes(part));
	const safeValue = value => {
		if (value && typeof value === "object") {
			for (const [key, field] of Object.entries(value)) {
				if (!safePath(key) || !safeValue(field)) return false;
			}
		}
		return true;
	};
	const assign = (path, value) => {
		delete data[path];
		data[path] = value;
	};

	if (prefix) {
		for (const element of targets) {
			if (!element.hasAttribute(prefix)) continue;
			let object;
			try {
				object = JSON.parse(element.getAttribute(prefix));
			} catch {
				continue;
			}
			if (!object || Array.isArray(object) || typeof object !== "object") continue;
			for (const [path, field] of Object.entries(object)) {
				if (safePath(path) && safeValue(field)) assign(path, field);
			}
		}

		const dottedPrefix = `${prefix}.`;
		for (const element of targets) {
			for (const attribute of element.attributes || []) {
				if (!attribute.name.startsWith(dottedPrefix)) continue;
				const path = attribute.name.slice(dottedPrefix.length);
				if (safePath(path)) assign(path, attribute.value);
			}
		}
	}

	for (const element of targets) {
		const key = element.getAttribute(`${prefix ? `${prefix}-` : ""}key`);
		if (typeof key !== "string" || !key || typeof element.getValue !== "function") continue;
		if (key.split(/[.\[\]]/).some(part => ["__proto__", "constructor", "prototype"].includes(part))) continue;

		const value = await element.getValue(prefix ? { dataKey: prefix } : undefined);
		if (value === undefined) continue;

		if (key === "{}") {
			// Whole-document controls contribute fields, not a literal "{}" key.
			// A collection of documents is not a single form record.
			if (Object.prototype.toString.call(value) !== "[object Object]") continue;
			for (const [path, field] of Object.entries(value)) {
				if (!path || field === undefined ||
					path.split(/[.\[\]]/).some(part => ["__proto__", "constructor", "prototype"].includes(part))) continue;
				if (prefix) assign(path, field);
				else data[path] = field;
			}
		} else if (key.endsWith("[]")) {
			if (!Array.isArray(data[key])) data[key] = data[key] === undefined ? [] : [data[key]];
			if (Array.isArray(value)) data[key].push(...value);
			else data[key].push(value);
		} else {
			if (prefix) assign(key, value);
			else data[key] = value;
		}
	}

	return normalize ? dotNotationToObject(data, {}, { replaceScalar: !!prefix }) : { ...data };
}

export default getData;



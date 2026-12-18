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
 * Collects values from elements keyed with `key` or `{prefix}-key`.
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

	for (const element of getDataElements({ form, elements, prefix, operation: "get" })) {
		if (prefix && element.hasAttribute(prefix)) {
			let object;
			try {
				object = JSON.parse(element.getAttribute(prefix));
			} catch {
				// Invalid JSON does not prevent other declarations from being collected.
			}
			if (object && !Array.isArray(object) && typeof object === "object") {
				for (const [path, field] of Object.entries(object)) {
					if (!path || path.split(/[.\[\]]/).some(part => ["__proto__", "constructor", "prototype"].includes(part))) continue;
					data[path] = field;
				}
			}
		}

		if (prefix) {
			const dottedPrefix = `${prefix}.`;
			for (const attribute of element.attributes || []) {
				if (!attribute.name.startsWith(dottedPrefix)) continue;
				const path = attribute.name.slice(dottedPrefix.length);
				if (!path || path.split(/[.\[\]]/).some(part => ["__proto__", "constructor", "prototype"].includes(part))) continue;
				data[path] = attribute.value;
			}
		}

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
				data[path] = field;
			}
		} else if (key.endsWith("[]")) {
			if (!Array.isArray(data[key])) data[key] = data[key] === undefined ? [] : [data[key]];
			if (Array.isArray(value)) data[key].push(...value);
			else data[key].push(value);
		} else {
			data[key] = value;
		}
	}

	return normalize ? dotNotationToObject(data) : { ...data };
}

export default getData;



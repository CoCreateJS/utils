import { dotNotationToObject } from "../object/dotNotationToObject.js";

export function getDataElements({ form, elements: targets, prefix, operation }) {
	if (!form && !targets) return [];

	const keyAttribute = `${prefix ?? ""}key`;
	const directionAttribute = operation ? `${prefix ?? ""}${operation}-data` : null;
	const elements = new Set();

	if (targets) {
		for (const element of targets) if (element?.hasAttribute?.(keyAttribute)) elements.add(element);
	} else {
		if (form.nodeType === 1 && form.hasAttribute(keyAttribute)) elements.add(form);

		for (const element of Array.from(form.elements || [])) {
			if (element.hasAttribute?.(keyAttribute)) elements.add(element);
		}

		form.querySelectorAll?.(`[${keyAttribute}]`).forEach(element => elements.add(element));
	}

	return Array.from(elements).filter((element) =>
		!element.closest?.("[template]") &&
		(!directionAttribute || element.getAttribute(directionAttribute) !== "false")
	);
}

/**
 * Collects values from elements keyed with `key` or `{prefix}key`.
 * A `get-data="false"` or `{prefix}get-data="false"` attribute opts an element out.
 * Prefix is literal; include any separator in the supplied value.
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
		const key = element.getAttribute(`${prefix ?? ""}key`);
		if (!key || typeof element.getValue !== "function") continue;
		if (key.split(/[.\[\]]/).some(part => ["__proto__", "constructor", "prototype"].includes(part))) continue;

		const value = await element.getValue();
		if (value === undefined) continue;

		if (key.endsWith("[]")) {
			if (!data[key]) data[key] = [];
			if (Array.isArray(value)) data[key].push(...value);
			else data[key].push(value);
		} else {
			data[key] = value;
		}
	}

	return normalize ? dotNotationToObject(data) : { ...data };
}

export default getData;


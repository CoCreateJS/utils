import { applyElementData } from "./applyElementData.js";
import { getValueFromObject } from "../object/getValueFromObject.js";
import { getDataElements } from "./getData.js";

/**
 * Sets values on elements keyed with `key` or `{prefix}-key`.
 * A `set-data="false"` or `{prefix}-set-data="false"` attribute opts an element out.
 * Supply the namespace without a trailing delimiter.
 * A key of `{}` maps the complete data object to its element.
 *
 * Explicit elements return resolved assignments with their destination element.
 *
 * @param {{ form: Element|Document, prefix?: string, data: Object, toggle?: boolean }} options
 */
export function setData({ form, elements, prefix, data, toggle = false, deactivate, dispatch, isActive } = {}) {
	if (!data || typeof data !== "object") return;

	const keyAttribute = prefix ? `${prefix}-key` : "key";
	if (elements != null) return applyToElements(elements, keyAttribute, prefix, data, { toggle, deactivate, dispatch, isActive });
	for (const element of getDataElements({ form, prefix, operation: "set" })) {
		const key = element.getAttribute(keyAttribute);
		if (!key) continue;

		const value = key === "{}" ? data : getValueFromObject(data, key);
		if (typeof element.renderValue === "function") element.renderValue(value);
		else if (typeof element.setValue === "function") element.setValue(value);
	}
}

async function applyToElements(elements, keyAttribute, prefix, data, options) {
	const assignments = [];
	const direction = prefix ? `${prefix}-set-data` : "set-data";
	for (const element of elements) {
		if (options.isActive && !options.isActive()) return assignments;
		if (!element || element.closest?.("[template]") || element.getAttribute?.(direction) === "false" || element.getAttribute?.("set-data") === "false") continue;
		const key = prefix ? element.getAttribute?.(keyAttribute) : null;
		const value = key === "{}" ? data : key ? getValueFromObject(data, key) : undefined;
		if (value !== undefined && (typeof element.renderValue === "function" || typeof element.setValue === "function")) {
			const result = typeof element.renderValue === "function"
				? element.renderValue(value)
				: element.setValue(value, { dispatch: options.dispatch });
			if (result?.then) await result;
			assignments.push({ element, key: "$value", value });
			continue;
		}
		for (const [path, value] of Object.entries(data)) {
			if (options.isActive && !options.isActive()) return assignments;
			const result = applyElementData(element, path, value, options);
			const assignment = result?.then ? await result : result;
			if (assignment) assignments.push({ element, ...assignment });
		}
	}
	return assignments;
}

export default setData;

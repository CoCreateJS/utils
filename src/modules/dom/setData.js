import { getValueFromObject } from "../object/getValueFromObject.js";
import { getDataElements } from "./getData.js";

/**
 * Sets values on elements keyed with `key` or `{prefix}-key`.
 * A `set-data="false"` or `{prefix}-set-data="false"` attribute opts an element out.
 * Supply the namespace without a trailing delimiter.
 * A key of `{}` maps the complete data object to its element.
 *
 * @param {{ form: Element|Document, prefix?: string, data: Object }} options
 */
export function setData({ form, prefix, data } = {}) {
	if (!data || typeof data !== "object") return;

	const keyAttribute = prefix ? `${prefix}-key` : "key";
	for (const element of getDataElements({ form, prefix, operation: "set" })) {
		const key = element.getAttribute(keyAttribute);
		if (!key) continue;

		const value = key === "{}" ? data : getValueFromObject(data, key);
		if (typeof element.renderValue === "function") element.renderValue(value);
		else if (typeof element.setValue === "function") element.setValue(value);
	}
}

export default setData;

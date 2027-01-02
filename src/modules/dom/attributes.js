export function getAttributes(element, attributeNames = {}) {
	if (!element) return;

	const values = {};
	for (const attribute of element.attributes || []) {
		const variable = attributeNames[attribute.name];
		if (variable) values[variable] = element.getAttribute(attribute.name);
	}
	return values;
}

export function getAttributeNames(variables, attributeNames = {}) {
	const reversedNames = {};
	for (const name of Object.keys(attributeNames))
		reversedNames[attributeNames[name]] = name;

	const names = [];
	for (const variable of variables) {
		const name = reversedNames[variable];
		if (name) names.push(name);
	}
	return names;
}

/** Merge attribute definitions with a supplied mapping and return the result. */
export function setAttributeNames(attributes, overWrite, currentAttributeNames = {}) {
	const reversedNames = {};
	for (const name of Object.keys(currentAttributeNames))
		reversedNames[currentAttributeNames[name]] = name;

	for (const name of Object.keys(attributes)) {
		const variable = attributes[name];
		if (!reversedNames[variable] || overWrite != false)
			reversedNames[variable] = name;
	}

	const attributeNames = {};
	for (const variable of Object.keys(reversedNames))
		attributeNames[reversedNames[variable]] = variable;
	return attributeNames;
}

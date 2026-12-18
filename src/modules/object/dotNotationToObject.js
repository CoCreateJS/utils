const numericIndex = /^\d+$/;
const groupSelector = /^\w$/;

const bracketSegments = new Map();
const bracketSegmentLimit = 128;

function parseBracketSegment(segment) {
    const cached = bracketSegments.get(segment);
    if (cached) return cached;

    const bracket = segment.indexOf("[");
    if (bracket < 0) return;
    const selector = segment.slice(bracket + 1, -1);
    const indexed = selector !== "" && numericIndex.test(selector);
    const prepend = selector === "-";
    if (selector && !indexed && !prepend && !groupSelector.test(selector)) return;
    const key = segment.slice(0, bracket);
    if (key === "__proto__") throw new TypeError("Invalid object path");

    const parsed = { key, selector, indexed, prepend };
    if (bracketSegments.size === bracketSegmentLimit)
        bracketSegments.delete(bracketSegments.keys().next().value);
    bracketSegments.set(segment, parsed);
    return parsed;
}

function ownValue(object, key) {
    return Object.hasOwn(object, key) ? object[key] : undefined;
}

function writeLeaf(object, key, value) {
    if (key === "__proto__") throw new TypeError("Invalid object path");
    if (value === undefined) delete object[key];
    else object[key] = value;
}

export function dotNotationToObject(data = {}, obj = {}) {
    try {
        obj ??= {};
        let groupsByArray;

        for (const path of Object.keys(data ?? {})) {
            const value = data[path];
            if (!path.includes(".") && !path.endsWith("]")) {
                writeLeaf(obj, path, value);
                continue;
            }

            const segments = path.split(".");
            const last = segments.length - 1;
            let parent = obj;
            for (let i = 0; i <= last; i++) {
                const segment = segments[i];
                if (!segment.endsWith("]")) {
                    if (i === last) {
                        writeLeaf(parent, segment, value);
                    } else {
                        if (segment === "__proto__") throw new TypeError("Invalid object path");
                        const current = ownValue(parent, segment);
                        parent = current && typeof current === "object" ? current : (parent[segment] = {});
                    }
                    continue;
                }

                const parsed = parseBracketSegment(segment);
                if (!parsed) continue;
                const { key, selector, indexed, prepend } = parsed;
                let array = ownValue(parent, key);
                if (!Array.isArray(array)) array = parent[key] = [];

                if (prepend) {
                    if (i === last) {
                        const previousLength = array.length;
                        if (Array.isArray(value)) array.unshift(...value);
                        else array.unshift(value);
                        const added = array.length - previousLength;
                        const groups = groupsByArray?.get(array);
                        if (added && groups) {
                            for (const [group, index] of groups) {
                                groups.set(group, index + added);
                            }
                        }
                    }
                } else if (!selector) {
                    if (i === last) {
                        if (Array.isArray(value)) array.push(...value);
                        else array.push(value);
                    }
                } else if (indexed) {
                    if (i === last) {
                        if (value === undefined) {
                            const removed = Number(selector);
                            const previousLength = array.length;
                            array.splice(removed, 1);
                            const groups = groupsByArray?.get(array);
                            if (array.length < previousLength && groups) {
                                for (const [group, index] of groups) {
                                    if (index === removed) groups.delete(group);
                                    else if (index > removed) groups.set(group, index - 1);
                                }
                            }
                        } else array[selector] = value;
                    } else {
                        const current = ownValue(array, selector);
                        parent = current && typeof current === "object" ? current : (array[selector] = {});
                    }
                } else {
                    groupsByArray ??= new WeakMap();
                    let groups = groupsByArray.get(array);
                    if (!groups) groupsByArray.set(array, (groups = new Map()));
                    const group = segments.slice(0, i + 1).join(".");
                    let index = groups.get(group);
                    if (index === undefined) {
                        index = array.length;
                        groups.set(group, index);
                        array[index] = {};
                    }

                    if (i === last) array[index] = value;
                    else {
                        const current = array[index];
                        parent = current && typeof current === "object" ? current : (array[index] = {});
                    }
                }
            }
        }
        return obj;
    } catch (error) {
        console.log("Error converting dot notation to object", error);
        return false;
    }
}

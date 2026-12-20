// Experimental graph codec. Metadata is UTF-8 JSON; ArrayBuffers are raw sections.
const viewTypes = [
    Int8Array, Uint8Array, Uint8ClampedArray, Int16Array, Uint16Array,
    Int32Array, Uint32Array, Float32Array, Float64Array, BigInt64Array,
    BigUint64Array, DataView, globalThis.Float16Array
].filter(Boolean);
const typedArrays = new Map(viewTypes.map(type => [type.name, type]));
const viewPrototypes = new Map(viewTypes.map(type => [type.prototype, type]));
const encoder = new TextEncoder();
const decoder = new TextDecoder("utf-8", { fatal: true });

export function serialize(value) {
    const seen = new Map();
    const nodes = [];
    const sections = [];
    let size = 0;

    function properties(value) {
        return Object.keys(value).map(key => {
            const descriptor = Object.getOwnPropertyDescriptor(value, key);
            if (!("value" in descriptor)) throw new TypeError("Unsupported accessor");
            return [key, encode(descriptor.value)];
        });
    }

    function encode(value) {
        if (value === null || typeof value === "string" || typeof value === "boolean")
            return value;
        if (typeof value === "number")
            return Number.isFinite(value) && !Object.is(value, -0) ? value : ["n", Object.is(value, -0) ? "-0" : String(value)];
        if (value === undefined) return ["u"];
        if (typeof value === "bigint") return ["i", String(value)];
        if (typeof value !== "object") throw new TypeError("Unsupported value");
        if (seen.has(value)) return ["r", seen.get(value)];

        const id = nodes.length;
        seen.set(value, id);
        nodes.push(null);
        const prototype = Object.getPrototypeOf(value);
        const viewType = viewPrototypes.get(prototype);
        let node;

        if (Object.getOwnPropertySymbols(value).length) throw new TypeError("Unsupported symbol property");
        if (prototype === Array.prototype) node = ["a", value.length, properties(value)];
        else if (prototype === Object.prototype || prototype === null)
            node = ["o", prototype === null, properties(value)];
        else if (prototype === Date.prototype) node = ["d", encode(value.getTime())];
        else if (prototype === RegExp.prototype) node = ["x", value.source, value.flags, encode(value.lastIndex)];
        else if (prototype === Map.prototype)
            node = ["m", Array.from(value, ([key, item]) => [encode(key), encode(item)])];
        else if (prototype === Set.prototype) node = ["s", Array.from(value, encode)];
        else if (prototype === ArrayBuffer.prototype) {
            if (value.resizable) throw new TypeError("Unsupported resizable buffer");
            const bytes = new Uint8Array(value);
            node = ["b", size, bytes.length];
            sections.push(bytes);
            size += bytes.length;
        } else if (viewType && ArrayBuffer.isView(value))
            node = ["v", viewType.name, encode(value.buffer), value.byteOffset, viewType === DataView ? value.byteLength : value.length];
        else throw new TypeError("Unsupported object type");

        // Built-in objects do not carry arbitrary extra properties in this format.
        if (node[0] !== "a" && node[0] !== "o") {
            const keys = Object.keys(value);
            // Typed array indices are always enumerable; extra keys increase the count.
            if (keys.length !== (viewType && viewType !== DataView ? value.length : 0))
                throw new TypeError("Unsupported built-in property");
        }

        nodes[id] = node;
        return ["r", id];
    }

    const root = encode(value);
    const metadata = encoder.encode(JSON.stringify([root, nodes]));
    if (metadata.length > 0xffffffff) throw new RangeError("Metadata too large");
    const bytes = new Uint8Array(4 + metadata.length + size);
    new DataView(bytes.buffer).setUint32(0, metadata.length);
    bytes.set(metadata, 4);
    let offset = 4 + metadata.length;
    for (const section of sections) {
        bytes.set(section, offset);
        offset += section.length;
    }
    return bytes;
}

export function deserialize(bytes) {
    if (!(bytes instanceof Uint8Array) || bytes.length < 4) throw new TypeError("Invalid packet");
    const length = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(0);
    if (length > bytes.length - 4) throw new RangeError("Invalid metadata length");
    const metadata = bytes.subarray(4, 4 + length);
    const graph = JSON.parse(decoder.decode(metadata.buffer instanceof ArrayBuffer ? metadata : new Uint8Array(metadata)));
    if (!Array.isArray(graph) || graph.length !== 2 || !Array.isArray(graph[1]))
        throw new TypeError("Invalid graph");
    const [root, nodes] = graph;
    const binary = bytes.subarray(4 + length);
    const values = new Array(nodes.length);
    const pending = Symbol("pending");

    function decode(value) {
        if (!Array.isArray(value)) {
            if (value === null || ["string", "number", "boolean"].includes(typeof value)) return value;
            throw new TypeError("Invalid value");
        }
        switch (value[0]) {
            case "u": return undefined;
            case "i": return BigInt(value[1]);
            case "n":
                if (!["NaN", "Infinity", "-Infinity", "-0"].includes(value[1])) throw new TypeError("Invalid number");
                return Number(value[1]);
            case "r": return resolve(value[1]);
            default: throw new TypeError("Invalid value tag");
        }
    }

    function properties(target, entries) {
        for (const [key, value] of entries) {
            if (typeof key !== "string" || Object.hasOwn(target, key)) throw new TypeError("Invalid property");
            Object.defineProperty(target, key, { value: decode(value), enumerable: true, writable: true, configurable: true });
        }
    }

    function resolve(id) {
        if (!Number.isSafeInteger(id) || id < 0 || id >= nodes.length) throw new RangeError("Invalid reference");
        if (Object.hasOwn(values, id)) {
            if (values[id] === pending) throw new TypeError("Invalid circular reference");
            return values[id];
        }
        values[id] = pending;
        if (!Array.isArray(nodes[id])) throw new TypeError("Invalid node");
        const [tag, a, b, c, d] = nodes[id];
        let value;
        switch (tag) {
            case "a":
                if (!Number.isInteger(a) || a < 0 || a > 0xffffffff) throw new RangeError("Invalid array length");
                value = values[id] = new Array(a);
                properties(value, b);
                if (value.length !== a) throw new RangeError("Invalid array length");
                break;
            case "o":
                if (typeof a !== "boolean") throw new TypeError("Invalid object prototype");
                value = values[id] = Object.create(a ? null : Object.prototype);
                properties(value, b);
                break;
            case "d": value = new Date(decode(a)); break;
            case "x":
                value = values[id] = new RegExp(a, b);
                value.lastIndex = decode(c);
                break;
            case "m":
                value = values[id] = new Map();
                for (const [key, item] of a) value.set(decode(key), decode(item));
                break;
            case "s":
                value = values[id] = new Set();
                for (const item of a) value.add(decode(item));
                break;
            case "b":
                if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b) || a < 0 || b < 0 || a > binary.length - b)
                    throw new RangeError("Invalid binary section");
                value = new Uint8Array(binary.subarray(a, a + b)).buffer;
                break;
            case "v": {
                const type = typedArrays.get(a);
                const buffer = decode(b);
                if (!type || !(buffer instanceof ArrayBuffer) || !Number.isSafeInteger(c) || !Number.isSafeInteger(d) || c < 0 || d < 0)
                    throw new TypeError("Invalid binary view");
                value = new type(buffer, c, d);
                break;
            }
            default: throw new TypeError("Invalid node tag");
        }
        return values[id] = value;
    }

    return decode(root);
}

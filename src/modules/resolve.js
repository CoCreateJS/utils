const resolutions = new WeakMap();

export function resolve(value) {
    if (!(value instanceof Promise))
        return value;

    if (resolutions.has(value))
        return resolutions.get(value);

    throw value.then(result => {
        resolutions.set(value, result);
    });
}

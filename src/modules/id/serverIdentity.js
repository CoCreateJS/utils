export function serverIdentity(record) {
    return record?.uuid;
}

export function serverQuery(uuid) {
    if (typeof uuid !== 'string' || !uuid) throw new TypeError('A server UUID is required.');
    return { uuid };
}

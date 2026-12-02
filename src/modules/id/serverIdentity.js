// Older inventory used _id as the deployment and mesh address.
export function serverIdentity(record) {
    return record?.server_id ?? record?._id ?? record?.uuid;
}

export function serverQuery(id) {
    if (typeof id !== 'string' || !id) throw new TypeError('A server ID is required.');
    return { $or: [{ uuid: id }, { server_id: id }, { _id: id }] };
}

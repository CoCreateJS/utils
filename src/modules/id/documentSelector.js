/**
 * Select a document from a reference stored before or after the UUID migration.
 * Legacy references still address the original _id field.
 */
export function documentSelector(id) {
    if (typeof id !== 'string' || !id) throw new TypeError('A document ID is required.');
    const isUuid = /^(?:[a-f\d]{32}|[a-f\d]{8}(?:-[a-f\d]{4}){3}-[a-f\d]{12})$/i.test(id);
    return isUuid ? { uuid: id } : { _id: id };
}

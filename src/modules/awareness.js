/** Add recipients to an organization-scoped, process-local awareness index. */
export function addAwareness(awareness, organizationId, references, recipient) {
    if (organizationId == null || organizationId === '' || recipient == null) return
    let byReference = awareness.get(organizationId)
    if (!byReference) awareness.set(organizationId, byReference = new Map())
    for (const reference of references ?? []) {
        if (typeof reference !== 'string' || !reference) continue
        let recipients = byReference.get(reference)
        if (!recipients) byReference.set(reference, recipients = new Set())
        recipients.add(recipient)
    }
}

/** Return the distinct recipients aware of any reference in one organization. */
export function getAwareness(awareness, organizationId, references) {
    const recipients = new Set()
    const byReference = awareness.get(organizationId)
    for (const reference of references ?? [])
        for (const recipient of byReference?.get(reference) ?? []) recipients.add(recipient)
    return recipients
}

/** Remove one recipient's awareness from an organization and prune empty entries. */
export function removeAwareness(awareness, organizationId, recipient) {
    const byReference = awareness.get(organizationId)
    if (!byReference) return
    for (const [reference, recipients] of byReference) {
        recipients.delete(recipient)
        if (!recipients.size) byReference.delete(reference)
    }
    if (!byReference.size) awareness.delete(organizationId)
}

/** Remove an organization and all recipient awareness stored under it. */
export function clearAwareness(awareness, organizationId) {
    awareness.delete(organizationId)
}

const EARTH_RADIUS_KM = 6371.0088
const radians = degrees => degrees * Math.PI / 180

/** Normalize GeoJSON [longitude, latitude] and common CoCreate coordinate objects. */
export function coordinates(value) {
    let latitude, longitude
    if (Array.isArray(value) && value.length >= 2) [longitude, latitude] = value
    else if (value && typeof value === 'object') {
        if (value.type === 'Point') return coordinates(value.coordinates)
        latitude = value.latitude ?? value.lat
        longitude = value.longitude ?? value.lng ?? value.lon
    }
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return null
    return { latitude, longitude }
}

/** Great-circle distance, in kilometers. Invalid coordinates return NaN. */
export function geoDistance(a, b) {
    a = coordinates(a); b = coordinates(b)
    if (!a || !b) return NaN
    const dLat = radians(b.latitude - a.latitude)
    const dLon = radians(b.longitude - a.longitude)
    const sinLat = Math.sin(dLat / 2), sinLon = Math.sin(dLon / 2)
    const h = sinLat * sinLat + Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * sinLon * sinLon
    return 2 * EARTH_RADIUS_KM * Math.atan2(Math.sqrt(Math.min(1, h)), Math.sqrt(Math.max(0, 1 - h)))
}

export function geoWithinBox(point, box) {
    point = coordinates(point)
    if (!point || !Array.isArray(box) || box.length !== 2) return false
    const sw = coordinates(box[0]), ne = coordinates(box[1])
    if (!sw || !ne || sw.latitude > ne.latitude) return false
    const { latitude, longitude } = point
    const lonInside = sw.longitude <= ne.longitude
        ? longitude >= sw.longitude && longitude <= ne.longitude
        : longitude >= sw.longitude || longitude <= ne.longitude
    return latitude >= sw.latitude && latitude <= ne.latitude && lonInside
}

export function geoWithinRadius(point, center, radiusKm) {
    return Number.isFinite(radiusKm) && radiusKm >= 0 && geoDistance(point, center) <= radiusKm
}

/** Conservative latitude/longitude rectangles enclosing a spherical radius. */
export function geoRadiusBounds(center, radiusKm) {
    center = coordinates(center)
    if (!center || !Number.isFinite(radiusKm) || radiusKm < 0) return []
    const angular = radiusKm / EARTH_RADIUS_KM
    if (angular >= Math.PI) return [{ south: -90, north: 90, west: -180, east: 180 }]
    const deltaLat = angular * 180 / Math.PI
    const south = Math.max(-90, center.latitude - deltaLat)
    const north = Math.min(90, center.latitude + deltaLat)
    if (south <= -90 || north >= 90) return [{ south, north, west: -180, east: 180 }]
    const ratio = Math.sin(angular) / Math.cos(radians(center.latitude))
    if (Math.abs(ratio) >= 1) return [{ south, north, west: -180, east: 180 }]
    const deltaLon = Math.asin(Math.abs(ratio)) * 180 / Math.PI
    const west = center.longitude - deltaLon, east = center.longitude + deltaLon
    if (west < -180) return [{ south, north, west: -180, east }, { south, north, west: west + 360, east: 180 }]
    if (east > 180) return [{ south, north, west, east: 180 }, { south, north, west: -180, east: east - 360 }]
    return [{ south, north, west, east }]
}

export function geoWithinPolygon(point, polygon) {
    point = coordinates(point)
    if (!point || !Array.isArray(polygon) || polygon.length < 3) return false
    const ring = polygon.map(coordinates)
    if (ring.some(item => !item)) return false
    // Unwrap longitudes around the tested point so date-line polygons remain local.
    const x = longitude => point.longitude + ((((longitude - point.longitude) + 540) % 360) - 180)
    let inside = false
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const xi = x(ring[i].longitude), yi = ring[i].latitude
        const xj = x(ring[j].longitude), yj = ring[j].latitude
        const cross = (point.longitude - xi) * (yj - yi) - (point.latitude - yi) * (xj - xi)
        if (Math.abs(cross) < 1e-12 && point.longitude >= Math.min(xi, xj) - 1e-12 && point.longitude <= Math.max(xi, xj) + 1e-12 && point.latitude >= Math.min(yi, yj) - 1e-12 && point.latitude <= Math.max(yi, yj) + 1e-12) return true
        if ((yi > point.latitude) !== (yj > point.latitude) && point.longitude < (xj - xi) * (point.latitude - yi) / (yj - yi) + xi) inside = !inside
    }
    return inside
}

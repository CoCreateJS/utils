import test from 'node:test'
import assert from 'node:assert/strict'
import { geoDistance, geoRadiusBounds, geoWithinBox, geoWithinPolygon, geoWithinRadius } from '../src/modules/object/geo.js'
import { compileQuery, queryData, sortData } from '../src/modules/object/query.js'

test('geospatial predicates share boundary-inclusive coordinate semantics', () => {
    assert.equal(geoDistance({ latitude: 0, longitude: 0 }, [0, 0]), 0)
    assert.ok(Math.abs(geoDistance([179, 0], [-179, 0]) - 222.39) < 0.2)
    assert.ok(Number.isNaN(geoDistance({ latitude: 91, longitude: 0 }, [0, 0])))
    assert.equal(geoWithinBox([180, 0], [[170, -5], [-170, 5]]), true)
    assert.equal(geoWithinBox([0, 0], [[170, -5], [-170, 5]]), false)
    assert.equal(geoWithinBox([1, 1], [[-1, -1], [1, 1]]), true)
    assert.equal(geoWithinBox([91, 0], [[-1, -1], [1, 1]]), false)
    assert.equal(geoWithinPolygon([0, 0], [[-1, -1], [1, -1], [1, 1], [-1, 1]]), true)
    assert.equal(geoWithinPolygon([1, 0], [[-1, -1], [1, -1], [1, 1], [-1, 1]]), true)
    assert.equal(geoWithinPolygon([0, 89], [[-10, 80], [10, 80], [10, 90], [-10, 90]]), true)
    assert.equal(geoWithinPolygon([180, 0], [[179, -1], [-179, -1], [-179, 1], [179, 1]]), true)
    assert.equal(geoWithinRadius([0, 0], [0, 0], 0), true)
    assert.equal(geoWithinRadius([0, 0], [0, 0], -1), false)
    assert.equal(queryData({ point: [0, 0] }, { point: { $geoWithin: { $box: [[-1, -1], [1, 1]], $radius: { center: [0, 0], radiusKm: 1 } } } }), false)
    assert.ok(geoRadiusBounds([179, 0], 300).length === 2, 'radius envelope splits at the date line')
    const polar = geoRadiusBounds([0, 89], 300)[0]
    assert.ok(polar.south < 89)
    assert.equal(polar.north, 90)
    assert.equal(polar.west, -180)
    assert.equal(polar.east, 180)
})

test('spherical radius bounds conservatively contain sampled radius matches', () => {
    const cases = [
        [{ latitude: 0, longitude: 179 }, 300],
        [{ latitude: 89, longitude: 40 }, 300],
        [{ latitude: -45, longitude: -179 }, 1200],
        [{ latitude: 20, longitude: 30 }, 6000]
    ]
    let seed = 839201
    const random = () => { seed = (seed * 48271) % 2147483647; return seed / 2147483647 }
    for (const [center, radiusKm] of cases) {
        const bounds = geoRadiusBounds(center, radiusKm)
        for (let i = 0; i < 1500; i++) {
            const point = { latitude: -90 + random() * 180, longitude: -180 + random() * 360 }
            if (!geoWithinRadius(point, center, radiusKm)) continue
            const included = bounds.some(box => geoWithinBox(point, [[box.west, box.south], [box.east, box.north]]))
            assert.equal(included, true, `radius match escaped bounds: ${JSON.stringify({ point, center, radiusKm })}`)
        }
    }
})

test('queryData and compileQuery agree for geo predicates inside logical queries', () => {
    const query = { $and: [
        { enabled: true },
        { location: { $geoWithin: { $radius: { center: { latitude: 0, longitude: 0 }, radiusKm: 120 } } } }
    ] }
    const shapeQuery = { $or: [
        { location: { $geoWithin: { $box: [[-1, -1], [1, 1]] } } },
        { location: { $geoWithin: { $polygon: [[10, 10], [12, 10], [12, 12], [10, 12]] } } }
    ] }
    const records = [
        { enabled: true, location: { lat: 0, lng: 1 } },
        { enabled: false, location: { lat: 0, lng: 0 } },
        { enabled: true, location: { lat: 0, lng: 2 } },
        { enabled: true, location: { lat: 91, lng: 0 } },
        { enabled: true }
    ]
    const compiled = compileQuery(query)
    const compiledShapes = compileQuery(shapeQuery)
    for (const record of records) {
        assert.equal(compiled(record), queryData(record, query))
        assert.equal(compiledShapes(record), queryData(record, shapeQuery))
    }
    assert.deepEqual(records.filter(compiled), [records[0]])
})

test('distance sort is cached per record and honors direction', () => {
    const records = [{ id: 'far', point: [2, 0] }, { id: 'near', point: [0, 0] }, { id: 'middle', point: [1, 0] }]
    const near = { latitude: 0, longitude: 0 }
    assert.deepEqual(sortData([...records], [{ key: 'point', near }]).map(item => item.id), ['near', 'middle', 'far'])
    assert.deepEqual(sortData([...records], [{ key: 'point', near, direction: 'desc' }]).map(item => item.id), ['far', 'middle', 'near'])
    const withInvalid = [{ id: 'missing' }, { id: 'invalid', point: [0, 91] }, ...records]
    assert.deepEqual(sortData(withInvalid, [{ key: 'point', near }]).slice(-2).map(item => item.id), ['missing', 'invalid'])
})

import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveInfo } from '../src/modules/getLocation.js'
import { getContinent } from '../src/modules/getContinent.js'

test('resolveInfo leaves missing coordinates unresolved instead of inferring them from region or country', () => {
    const resolved = resolveInfo({
        region: 'N. Virginia',
        countryCode: 'US',
        latitude: null,
        longitude: null
    })

    assert.equal(resolved.latitude, null)
    assert.equal(resolved.longitude, null)
    assert.equal(resolved.countryCode, 'US')
    assert.equal(resolved.continent, 'NA')
})

test('getContinent looks up case-insensitive country codes and preserves unknown codes in resolveInfo', () => {
    assert.equal(getContinent(' us '), 'NA')
    assert.equal(getContinent('GB'), 'EU')
    assert.equal(getContinent('ZZ'), null)

    const resolved = resolveInfo({
        countryCode: 'ZZ',
        latitude: null,
        longitude: null
    })

    assert.equal(resolved.countryCode, 'ZZ')
    assert.equal(resolved.continent, null)
})

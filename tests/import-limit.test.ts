import assert from 'node:assert/strict'
import test from 'node:test'
import { getImportLimit, importLimitLabel, isImportLimit } from '../src/lib/import-limit'

test('existing subscriptions keep their previous import scope until a limit is chosen', () => {
    assert.equal(getImportLimit({ type: 'channel' }), 15)
    assert.equal(getImportLimit({ type: 'channel', import_limit: null }), 15)
    assert.equal(getImportLimit({ type: 'playlist' }), null)
    assert.equal(getImportLimit({ type: 'channel', import_limit: 100 }), 100)
    assert.equal(getImportLimit({ type: 'playlist', import_limit: 50 }), 50)
    assert.equal(importLimitLabel({ type: 'playlist' }), 'Gesamte Playlist')
})

test('the allowed import choices exclude arbitrary or unbounded channel counts', () => {
    for (const value of [15, 50, 100, 250, 500, 1000, null]) assert.equal(isImportLimit(value), true)
    for (const value of [0, -1, 27, 1001, 15.5, '100', NaN, undefined]) assert.equal(isImportLimit(value), false)
})

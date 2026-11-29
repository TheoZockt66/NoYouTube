import assert from 'node:assert/strict'
import test from 'node:test'
import { formatWatchedAt, watchedState } from '../src/lib/video-state'

test('watching a video records a time and marking it unseen removes that time', () => {
    const before = Date.now()
    const state = watchedState(true)
    assert.equal(state.watched, true)
    assert.ok(state.watched_at && Date.parse(state.watched_at) >= before && Date.parse(state.watched_at) <= Date.now())
    assert.deepEqual(watchedState(false), { watched: false, watched_at: null })
    assert.equal(formatWatchedAt(null), 'Gesehen')
    assert.match(formatWatchedAt('2026-11-29T12:00:00Z'), /^Gesehen am 29\.11\.2026/)
})

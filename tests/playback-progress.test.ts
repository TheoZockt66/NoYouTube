import test from 'node:test'
import assert from 'node:assert/strict'
import { playbackProgress } from '../src/lib/playback-progress'

test('resume is isolated by account and video and cleared on completion', () => {
    const data = new Map<string, string>()
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
        getItem: data.get.bind(data), setItem: data.set.bind(data), removeItem: data.delete.bind(data),
    } })
    const progress = playbackProgress('a', '1')
    progress.save(42.9)
    progress.save(NaN)
    assert.equal(playbackProgress('a', '1').start(), 42)
    assert.equal(playbackProgress('b', '1').start(), 0)
    assert.equal(playbackProgress('a', '2').start(), 0)
    progress.save(0)
    assert.equal(progress.start(), 0)
})

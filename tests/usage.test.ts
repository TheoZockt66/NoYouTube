import assert from 'node:assert/strict'
import test from 'node:test'
import { advanceUsage, isUsageBlocked, localDay, readUsage } from '../src/lib/usage'

const now = new Date(2026, 10, 23, 12, 0, 0).getTime()

test('time limit survives a reload and hidden time is not counted', () => {
    const start = { ...readUsage(null, now), limitMinutes: 5 }
    const active = advanceUsage(start, now, now + 1000, true)
    const hidden = advanceUsage(active, now + 1000, now + 61000, false)
    assert.equal(hidden.seconds, 1)
    assert.equal(readUsage(JSON.stringify(hidden), now + 61000).limitMinutes, 5)
    assert.equal(isUsageBlocked({ ...hidden, seconds: 300 }), true)
    assert.equal(isUsageBlocked({ ...hidden, seconds: 300, limitMinutes: 0 }), false)
})

test('a second visible tab does not count an already recorded interval twice', () => {
    const start = readUsage(null, now)
    const first = advanceUsage(start, now, now + 1000, true)
    const second = advanceUsage(first, now, now + 1000, true)
    assert.equal(second.seconds, 1)
})

test('an inactive settings tab cannot consume another tabs active interval', () => {
    const start = readUsage(null, now)
    const hidden = advanceUsage(start, now, now + 500, false)
    assert.equal(advanceUsage(hidden, now, now + 1000, true).seconds, 1)
})

test('resets at local midnight while keeping the selected limit', () => {
    const before = new Date(2026, 10, 23, 23, 59, 59).getTime()
    const after = before + 2000
    const value = { date: localDay(before), seconds: 600, limitMinutes: 10, lastRecordedAt: before }
    const next = advanceUsage(value, before, after, true)
    assert.equal(next.seconds, 1)
    assert.equal(next.limitMinutes, 10)
    assert.equal(isUsageBlocked(next), false)
})

test('does not count suspended device time and recovers from damaged browser storage', () => {
    const next = advanceUsage(readUsage(null, now), now, now + 3600000, true)
    assert.equal(next.seconds, 5)
    assert.equal(readUsage('{broken', now).seconds, 0)
    assert.equal(readUsage('{"limitMinutes":-10}', now).limitMinutes, 0)
})

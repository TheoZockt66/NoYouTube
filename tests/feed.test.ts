import assert from 'node:assert/strict'
import test from 'node:test'
import { paginateFeed, searchPattern } from '../src/lib/feed'
import type { VideoItem } from '../src/lib/supabase'

const video = (id: string, source: string, published: string, extra = {}) => ({
    id: `${source}:${id}`, video_id: id, source_id: source, published_at: published,
    watched: false, bookmarked: false, title: id, ...extra,
}) as VideoItem

test('deduplicates before pagination and merges saved state across sources', () => {
    const rows = [video('a', 'channel', '2026-11-23'), video('a', 'playlist', '2026-11-23', { bookmarked: true }),
        video('b', 'channel', '2026-11-22'), video('c', 'channel', '2026-11-21')]
    const first = paginateFeed(rows, 1, 2)
    const second = paginateFeed(rows, 2, 2)
    assert.deepEqual(first.videos.map(video => video.video_id), ['a', 'b'])
    assert.equal(first.videos[0].bookmarked, true)
    assert.equal(rows[0].bookmarked, false)
    assert.equal(first.total, 3)
    assert.equal(first.hasMore, true)
    assert.deepEqual(second.videos.map(video => video.video_id), ['c'])
    assert.equal(second.hasMore, false)
})

test('ordering remains deterministic for matching publication times', () => {
    assert.deepEqual(paginateFeed([video('b', 'a', '2026'), video('a', 'b', '2026')], 1, 20).videos.map(video => video.video_id), ['a', 'b'])
})

test('search supports German terms and cannot inject additional PostgREST filters', () => {
    assert.equal(searchPattern('Über schöne Kanäle'), '%Über%schöne%Kanäle%')
    assert.equal(searchPattern('title.eq.x,hidden.eq.false'), '%title%eq%x%hidden%eq%false%')
    assert.equal(searchPattern('%_(),'), null)
})

test('suggestions remain stable across pages, input orders and duplicate sources', () => {
    const rows = Array.from({ length: 60 }, (_, index) => video(String(index), 'channel', '2026-11-29'))
    const duplicate = video('3', 'playlist', '2026-11-29')
    const whole = paginateFeed([...rows, duplicate], 1, 100, { sort: 'random', seed: 'same-seed' })
    const first = paginateFeed(rows, 1, 20, { sort: 'random', seed: 'same-seed' })
    const second = paginateFeed([...rows].reverse(), 2, 20, { sort: 'random', seed: 'same-seed' })
    const third = paginateFeed(rows, 3, 20, { sort: 'random', seed: 'same-seed' })
    const combined = [...first.videos, ...second.videos, ...third.videos].map(video => video.video_id)
    assert.deepEqual(combined, whole.videos.map(video => video.video_id))
    assert.equal(new Set(combined).size, 60)
    assert.notDeepEqual(combined, paginateFeed(rows, 1, 100, { sort: 'random', seed: 'new-seed' }).videos.map(video => video.video_id))
})

test('deduplication preserves the latest known watched timestamp without inventing one for old states', () => {
    const rows = [video('a', 'channel', '2026', { watched: true, watched_at: '2026-11-28T10:00:00Z' }),
        video('a', 'playlist', '2026', { watched: true, watched_at: '2026-11-29T10:00:00Z' }),
        video('b', 'channel', '2026', { watched: true, watched_at: null })]
    const result = paginateFeed(rows, 1, 20)
    assert.equal(result.videos.find(video => video.video_id === 'a')?.watched_at, '2026-11-29T10:00:00Z')
    assert.equal(result.videos.find(video => video.video_id === 'b')?.watched_at, null)
})

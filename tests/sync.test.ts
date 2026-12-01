import assert from 'node:assert/strict'
import test from 'node:test'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Source } from '../src/lib/supabase'

process.env.YOUTUBE_API_KEY = 'local-test-key'
const syncModule = import('../src/lib/sync')

function database(failInsert = false, previous: Record<string, unknown>[] = []) {
    const inserted = new Map<string, Record<string, unknown>>()
    const sourceUpdates: Record<string, unknown>[] = []
    const logs: Record<string, unknown>[] = []
    const videoUpdates: { values: Record<string, unknown>, filters: Record<string, unknown> }[] = []
    const upsertBatches: number[] = []
    const client = {
        from(table: string) {
            let operation = 'select'
            let payload: Record<string, unknown> | Record<string, unknown>[] = {}
            const filters: Record<string, unknown> = {}
            let selectedIds: unknown[] | undefined
            let offset = 0
            let end = Infinity
            const query = {
                insert(value: Record<string, unknown>) { operation = 'insert'
                    payload = value
                    return query },
                upsert(value: Record<string, unknown>[]) { operation = 'upsert'
                    upsertBatches.push(value.length)
                    payload = value
                    return query },
                update(value: Record<string, unknown>) { operation = 'update'
                    payload = value
                    return query },
                select() { return query },
                eq(column: string, value: unknown) { filters[column] = value
                    return query },
                in(_column: string, values: unknown[]) { selectedIds = values
                    return query },
                order() { return query },
                range(start: number, stop: number) { offset = start
                    end = stop
                    return query },
                single() { return Promise.resolve({ data: { id: 'log' }, error: null }) },
                then(resolve: (value: unknown) => unknown) {
                    if (table === 'video_items' && operation === 'select') return Promise.resolve(resolve({
                        data: [...previous, ...inserted.values()].filter(row => !selectedIds || selectedIds.includes(row.video_id)).slice(offset, end + 1), error: null }))
                    if (table === 'source_categories') return Promise.resolve(resolve({ data: [{ category: { id: 'tech', exclude_shorts: true } }], error: null }))
                    if (table === 'sources' && operation === 'update') sourceUpdates.push(payload as Record<string, unknown>)
                    if (table === 'sync_logs' && operation === 'update') logs.push(payload as Record<string, unknown>)
                    if (table === 'video_items' && operation === 'update') {
                        videoUpdates.push({ values: payload as Record<string, unknown>, filters })
                        for (const row of previous) if (row.source_id === filters.source_id && row.video_id === filters.video_id) Object.assign(row, payload)
                    }
                    if (table === 'video_items' && operation === 'upsert') {
                        if (failInsert) return Promise.resolve(resolve({ data: null, error: new Error('insert failed') }))
                        const rows = (payload as Record<string, unknown>[]).filter(row => !inserted.has(String(row.video_id))
                            && !previous.some(existing => existing.source_id === row.source_id && existing.video_id === row.video_id))
                        rows.forEach(row => inserted.set(String(row.video_id), row))
                        return Promise.resolve(resolve({ data: rows, error: null }))
                    }
                    return Promise.resolve(resolve({ data: [], error: null }))
                },
            }
            return query
        },
    } as unknown as SupabaseClient
    return { client, inserted, sourceUpdates, logs, videoUpdates, upsertBatches }
}

const source = { id: 'source', user_id: 'user', type: 'channel', external_id: 'channel', title: 'Channel',
    exclude_shorts: null, last_seen_published_at: '2027-01-01T00:00:00Z', error_count: 0 } as Source

function upstream(input: string | URL | Request) {
    if (String(input).includes('/feeds/')) return Promise.resolve(new Response(`<feed>
        <entry><yt:videoId>long</yt:videoId><title>Full video</title><yt:channelId>channel</yt:channelId><published>2026-11-23T00:00:00Z</published></entry>
        <entry><yt:videoId>short</yt:videoId><title>Quick clip</title><yt:channelId>channel</yt:channelId><published>2026-11-23T01:00:00Z</published></entry>
        </feed>`))
    return Promise.resolve(Response.json({ items: [{ id: 'long', contentDetails: { duration: 'PT10M' } },
        { id: 'short', contentDetails: { duration: 'PT3M' } }] }))
}

test('sync excludes Shorts before import, rechecks old entries, and counts only actual inserts', async context => {
    const { syncSource } = await syncModule
    context.mock.method(globalThis, 'fetch', upstream)
    const db = database()
    const first = await syncSource(db.client, source)
    const second = await syncSource(db.client, source)
    assert.equal(first.videosNew, 1)
    assert.equal(first.shortsSkipped, 1)
    assert.equal(second.videosNew, 0)
    assert.deepEqual([...db.inserted.keys()], ['long'])
    assert.equal('watched' in db.inserted.get('long')!, false)
    assert.equal(db.sourceUpdates[0].last_seen_published_at, '2027-01-01T00:00:00Z')
})

test('a channel override imports Shorts even when its category excludes them', async context => {
    const { syncSource } = await syncModule
    context.mock.method(globalThis, 'fetch', upstream)
    const db = database()
    assert.equal((await syncSource(db.client, { ...source, exclude_shorts: false })).videosNew, 2)
})

test('failed imports do not advance the source watermark or claim success', async context => {
    const { syncSource } = await syncModule
    context.mock.method(globalThis, 'fetch', upstream)
    const db = database(true)
    await assert.rejects(syncSource(db.client, source), /insert failed/)
    assert.ok(db.sourceUpdates.every(update => !('last_sync_at' in update)))
    assert.equal(db.logs.at(-1)?.status, 'error')
})

test('manual refresh bypasses cached YouTube feeds while automatic sync can reuse the cache', async context => {
    const { syncSource } = await syncModule
    const calls: RequestInit[] = []
    context.mock.method(globalThis, 'fetch', (input: string | URL | Request, options?: RequestInit) => {
        if (String(input).includes('/feeds/')) calls.push(options || {})
        return upstream(input)
    })
    const db = database()
    await syncSource(db.client, source, true)
    await syncSource(db.client, source)
    assert.equal(calls[0].cache, 'no-store')
    assert.equal(calls[1].cache, undefined)
})

test('new imports from another source inherit the watched timestamp and saved state', async context => {
    const { syncSource } = await syncModule
    context.mock.method(globalThis, 'fetch', upstream)
    const db = database(false, [{ video_id: 'long', watched: true, watched_at: '2026-11-29T12:00:00Z', bookmarked: true, hidden: false }])
    await syncSource(db.client, { ...source, id: 'another-source' })
    assert.equal(db.inserted.get('long')?.watched, true)
    assert.equal(db.inserted.get('long')?.watched_at, '2026-11-29T12:00:00Z')
    assert.equal(db.inserted.get('long')?.bookmarked, true)
})

test('single and multiple title rules are applied before import without overwriting viewing state', async context => {
    const { syncSource } = await syncModule
    context.mock.method(globalThis, 'fetch', (input: string | URL | Request) => {
        if (String(input).includes('/feeds/')) return Promise.resolve(new Response(`<feed>
            <entry><yt:videoId>evening</yt:videoId><title>tagesschau 20:00\u202fUHR, 30.11.2026</title><published>2026-11-30T19:00:00Z</published></entry>
            <entry><yt:videoId>afternoon</yt:videoId><title>tagesschau 18:00 Uhr, 30.11.2026</title><published>2026-11-30T17:00:00Z</published></entry>
            <entry><yt:videoId>night</yt:videoId><title>tagesthemen 22:15 Uhr, 30.11.2026</title><published>2026-11-30T21:15:00Z</published></entry>
            </feed>`))
        return Promise.resolve(Response.json({ items: ['evening', 'afternoon', 'night'].map(id => ({ id, contentDetails: { duration: 'PT20M' } })) }))
    })
    const oldAfternoon = { video_id: 'afternoon', source_id: source.id, title: 'Alter Titel', duration: 'PT20M',
        watched: true, watched_at: '2026-11-30T18:00:00Z', bookmarked: true }
    const db = database(false, [{ video_id: 'evening', watched: true, watched_at: '2026-11-30T20:00:00Z', bookmarked: true }, oldAfternoon])
    const result = await syncSource(db.client, { ...source, title_filter: ' 20:00   Uhr ' }, true)
    assert.equal(result.videosNew, 1)
    assert.deepEqual([...db.inserted.keys()], ['evening'])
    assert.equal(db.inserted.get('evening')?.watched_at, '2026-11-30T20:00:00Z')
    assert.equal(db.inserted.get('evening')?.bookmarked, true)
    assert.ok(db.videoUpdates.some(update => update.filters.video_id === 'afternoon' && String(update.values.title).includes('18:00')))
    assert.ok(db.videoUpdates.every(update => update.filters.user_id === source.user_id && update.filters.source_id === source.id))
    assert.ok(db.videoUpdates.every(update => !['watched', 'watched_at', 'bookmarked', 'hidden'].some(key => key in update.values)))
    const expanded = await syncSource(db.client, { ...source, title_filter: '20:00 Uhr\n18:00 Uhr' }, true)
    assert.equal(expanded.videosNew, 0)
    assert.deepEqual([...db.inserted.keys()], ['evening'])
    assert.equal(oldAfternoon.title, 'tagesschau 18:00 Uhr, 30.11.2026')
    assert.equal(oldAfternoon.watched_at, '2026-11-30T18:00:00Z')
    assert.equal(db.inserted.get('evening')?.watched_at, '2026-11-30T20:00:00Z')
    assert.equal(db.inserted.get('evening')?.bookmarked, true)
})

test('larger channel imports reach matching older videos, apply both filters and preserve saved state', async context => {
    const { syncSource } = await syncModule
    const requests: number[] = []
    context.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
        const url = new URL(String(input))
        if (url.pathname.endsWith('/playlistItems')) {
            assert.equal(url.searchParams.get('playlistId'), 'uploads')
            const start = Number(url.searchParams.get('pageToken') || 0)
            const size = Number(url.searchParams.get('maxResults'))
            requests.push(start)
            return Response.json({ items: Array.from({ length: Math.min(size, 140 - start) }, (_, index) => {
                const position = start + index
                return { snippet: { resourceId: { videoId: `archive-${position}` },
                    title: position === 80 || position === 95 ? 'tagesschau 20:00 Uhr' : position === 90 ? 'tagesschau 18:00 Uhr' : 'Andere Ausgabe',
                    publishedAt: '2026-11-01T00:00:00Z', thumbnails: {} } }
            }), nextPageToken: start + size < 140 ? String(start + size) : undefined })
        }
        assert.ok(url.pathname.endsWith('/videos'))
        return Response.json({ items: url.searchParams.get('id')!.split(',').map(id => ({ id,
            contentDetails: { duration: id === 'archive-95' ? 'PT45S' : 'PT20M' } })) })
    })
    const db = database(false, [{ video_id: 'archive-80', watched: true, watched_at: '2026-11-30T20:00:00Z', bookmarked: true }])
    const result = await syncSource(db.client, { ...source, uploads_playlist_id: 'uploads', import_limit: 100,
        title_filter: '20:00 Uhr\n18:00 Uhr' }, true)
    assert.deepEqual(requests, [0, 50])
    assert.equal(result.videosFound, 100)
    assert.equal(result.videosNew, 2)
    assert.deepEqual([...db.inserted.keys()], ['archive-80', 'archive-90'])
    assert.equal(db.inserted.get('archive-80')?.watched_at, '2026-11-30T20:00:00Z')
    assert.equal(db.inserted.get('archive-80')?.bookmarked, true)
    assert.equal(db.videoUpdates.length, 0)
})

test('one thousand videos are written in batches and repeated imports do not rewrite unchanged metadata', async context => {
    const { syncSource } = await syncModule
    context.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
        const url = new URL(String(input))
        if (url.pathname.endsWith('/playlistItems')) {
            const start = Number(url.searchParams.get('pageToken') || 0)
            return Response.json({ items: Array.from({ length: 50 }, (_, index) => ({ snippet: {
                resourceId: { videoId: `bulk-${start + index}` }, title: `Archiv ${start + index}`,
                publishedAt: '2026-01-01T00:00:00Z', thumbnails: {},
            } })), nextPageToken: String(start + 50) })
        }
        return Response.json({ items: url.searchParams.get('id')!.split(',').map(id => ({ id,
            contentDetails: { duration: 'PT20M' } })) })
    })
    const db = database(false, [{ video_id: 'bulk-999', source_id: 'other-source', watched: true,
        watched_at: '2026-11-30T20:00:00Z', bookmarked: true }])
    const bulkSource = { ...source, uploads_playlist_id: 'uploads', import_limit: 1000 }
    assert.equal((await syncSource(db.client, bulkSource)).videosNew, 1000)
    assert.equal(db.inserted.size, 1000)
    assert.deepEqual(db.upsertBatches, Array(10).fill(100))
    assert.equal(db.inserted.get('bulk-999')?.watched_at, '2026-11-30T20:00:00Z')
    assert.equal((await syncSource(db.client, bulkSource)).videosNew, 0)
    assert.equal(db.videoUpdates.length, 0)
})

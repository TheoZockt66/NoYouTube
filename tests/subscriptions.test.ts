import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { createClient } from '@supabase/supabase-js'
import { loadSubscriptionVideos, saveSubscription } from '../src/lib/subscriptions'
import type { SourceCandidate } from '../src/lib/source-discovery'

const userId = '10000000-0000-4000-8000-000000000001'
const sourceId = '30000000-0000-4000-8000-000000000001'
const categoryId = '20000000-0000-4000-8000-000000000001'
const candidate: SourceCandidate = { type: 'channel', externalId: `UC${'a'.repeat(22)}`, title: 'Wissen mit Anna',
    description: 'Wissenschaft erklärt.', thumbnailUrl: 'https://yt3.ggpht.com/local-anna', uploadsPlaylistId: `UU${'a'.repeat(22)}` }

function database(context: TestContext, options: { assignmentFails?: boolean, rollbackFails?: boolean, race?: boolean, missingImportLimit?: boolean } = {}) {
    let rows: Record<string, unknown>[] = [
        { id: 'foreign', user_id: 'somebody-else', external_id: candidate.externalId },
        { id: 'unrelated', user_id: userId, external_id: 'another-channel' },
    ]
    const links: Record<string, unknown>[] = []
    const writes: { table: string, method: string }[] = []
    context.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : String(input))
        const table = url.pathname.split('/').pop()!
        const method = init?.method || 'GET'
        const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })
        const body = JSON.parse(String(init?.body || '{}'))
        if (method === 'GET') {
            if (options.missingImportLimit) return json({ code: '42703', message: 'column import_limit does not exist' }, 400)
            assert.equal(table, 'sources')
            assert.equal(url.searchParams.get('user_id'), `eq.${userId}`)
            return json(rows.filter(row => row.user_id === userId && row.external_id === url.searchParams.get('external_id')?.slice(3)))
        }
        writes.push({ table, method })
        if (method === 'POST' && table === 'sources') {
            const source = { id: sourceId, ...body }
            rows.push(source)
            if (options.race) return json({ code: '23505', message: 'A concurrent tab subscribed first' }, 409)
            return json(source)
        }
        if (method === 'POST' && table === 'source_categories') {
            if (options.assignmentFails) return json({ code: '42501', message: 'Category is unavailable' }, 403)
            links.push(...body)
            return json(null)
        }
        if (method === 'DELETE') {
            assert.equal(url.searchParams.get('id'), `eq.${sourceId}`)
            assert.equal(url.searchParams.get('user_id'), `eq.${userId}`)
            if (options.rollbackFails) return json({ message: 'Temporarily unavailable' }, 503)
            rows = rows.filter(row => row.id !== sourceId || row.user_id !== userId)
            return json(null)
        }
        throw new Error('Unexpected database operation')
    })
    const client = createClient('http://noyoutube.test', 'local-test-publishable-key', { auth: { persistSession: false, autoRefreshToken: false } })
    return { client, rows: () => rows, links, writes }
}

test('subscribing saves the selected categories and inherited Shorts preference for the authenticated owner', async context => {
    const db = database(context)
    const saved = await saveSubscription(db.client, userId, candidate, [categoryId, categoryId], 'inherit', ' 20:00\u00a0  Uhr ')
    assert.equal(saved.source.id, sourceId)
    assert.equal(saved.alreadySubscribed, false)
    const row = db.rows().find(row => row.id === sourceId)!
    assert.equal(row.user_id, userId)
    assert.equal(row.exclude_shorts, null)
    assert.equal(row.uploads_playlist_id, candidate.uploadsPlaylistId)
    assert.equal(row.import_limit, 15)
    assert.equal(row.title_filter, '20:00 Uhr')
    assert.equal(saved.source.title_filter, '20:00 Uhr')
    assert.deepEqual(db.links, [{ source_id: sourceId, category_id: categoryId }])
    const repeated = await saveSubscription(db.client, userId, candidate, ['different-category'], 'include')
    assert.equal(repeated.alreadySubscribed, true)
    assert.equal(db.writes.filter(write => write.table === 'sources').length, 1)
    assert.equal(db.rows().find(row => row.id === sourceId)?.exclude_shorts, null)
    assert.equal(db.rows().find(row => row.id === sourceId)?.title_filter, '20:00 Uhr')
    assert.deepEqual(db.links, [{ source_id: sourceId, category_id: categoryId }])
})

test('a subscription created concurrently is opened without overwriting its categories', async context => {
    const db = database(context, { race: true })
    const result = await saveSubscription(db.client, userId, candidate, [categoryId], 'exclude')
    assert.equal(result.alreadySubscribed, true)
    assert.equal(result.source.id, sourceId)
    assert.equal(db.writes.some(write => write.table === 'source_categories'), false)
})

test('multiple title filters are saved before import and subscribing again preserves every existing filter', async context => {
    const db = database(context)
    const saved = await saveSubscription(db.client, userId, candidate, [], 'include', [' 20:00\u00a0 Uhr ', '18:00 Uhr', '', '20:00 UHR'], 100)
    assert.equal(saved.source.import_limit, 100)
    assert.equal(saved.source.title_filter, '20:00 Uhr\n18:00 Uhr')
    assert.equal(db.rows().find(row => row.id === sourceId)?.title_filter, '20:00 Uhr\n18:00 Uhr')
    const repeated = await saveSubscription(db.client, userId, candidate, [], 'include', ['22:15 Uhr'], 500)
    assert.equal(repeated.alreadySubscribed, true)
    assert.equal(repeated.source.title_filter, '20:00 Uhr\n18:00 Uhr')
    assert.equal(repeated.source.import_limit, 100)
    assert.equal(db.writes.filter(write => write.table === 'sources').length, 1)
})

test('playlists retain their full import by default and accept an explicit smaller limit', async context => {
    const db = database(context)
    const playlist = { ...candidate, type: 'playlist' as const }
    const saved = await saveSubscription(db.client, userId, playlist, [], 'inherit')
    assert.equal(saved.source.import_limit, null)
    const limited = await saveSubscription(db.client, userId, { ...playlist, externalId: 'another-playlist' }, [], 'inherit', [], 250)
    assert.equal(limited.source.import_limit, 250)
})

test('invalid import limits cannot create a subscription', async context => {
    const db = database(context)
    await assert.rejects(saveSubscription(db.client, userId, candidate, [], 'inherit', [], 27), /gültigen Importumfang/)
    assert.equal(db.writes.length, 0)
})

test('a missing database upgrade is explained without writing a partial subscription', async context => {
    const db = database(context, { missingImportLimit: true })
    await assert.rejects(saveSubscription(db.client, userId, candidate, [], 'inherit', [], 100), /fehlt noch das Datenbankupdate/)
    assert.equal(db.writes.length, 0)
})

test('failed category assignments roll back only the new subscription and preserve other users data', async context => {
    const db = database(context, { assignmentFails: true })
    await assert.rejects(saveSubscription(db.client, userId, candidate, [categoryId], 'exclude'), /Kategorien konnten nicht gespeichert/)
    assert.deepEqual(db.rows().map(row => row.id), ['foreign', 'unrelated'])
    assert.equal(db.links.length, 0)
})

test('a rollback outage reports the retained subscription instead of pretending that nothing was saved', async context => {
    const db = database(context, { assignmentFails: true, rollbackFails: true })
    await assert.rejects(saveSubscription(db.client, userId, candidate, [categoryId], 'include'), /Abo wurde gespeichert/)
    assert.equal(db.rows().find(row => row.id === sourceId)?.exclude_shorts, false)
    assert.equal(db.rows().length, 3)
})

test('retrying a video import never recreates the saved subscription and rejects partial failure even with HTTP 200', async context => {
    const requests: { url: string, body: Record<string, unknown> }[] = []
    context.mock.method(globalThis, 'fetch', async (url: string, init: RequestInit) => {
        requests.push({ url, body: JSON.parse(String(init.body)) })
        return new Response(JSON.stringify(requests.length === 1
            ? { results: [{ sourceId, status: 'error' }], error: 'Import failed' }
            : { results: [{ sourceId, status: 'success', videosNew: 7 }] }), { status: 200 })
    })
    await assert.rejects(loadSubscriptionVideos(sourceId, 'test-session'), /Abo bleibt gespeichert/)
    assert.equal(await loadSubscriptionVideos(sourceId, 'test-session'), 7)
    assert.equal(requests.length, 2)
    assert.ok(requests.every(request => request.url === '/api/sync'))
    assert.ok(requests.every(request => request.body.sourceId === sourceId && request.body.force === true))
})

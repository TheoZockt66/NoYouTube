import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { createClient } from '@supabase/supabase-js'
import type { Source } from '../src/lib/supabase'

process.env.YOUTUBE_API_KEY = 'local-test-key'
const scheduledModule = import('../src/lib/scheduled-sync')

function fixture(context: TestContext, sources: Source[] = [], subscriptions: { id: string, user_id: string }[] = []) {
    const previous = Object.fromEntries(['NEXT_PUBLIC_VAPID_PUBLIC_KEY', 'VAPID_PRIVATE_KEY', 'VAPID_SUBJECT'].map(key => [key, process.env[key]]))
    for (const key of Object.keys(previous)) delete process.env[key]
    context.after(() => {
        for (const [key, value] of Object.entries(previous)) {
            if (value === undefined) delete process.env[key]
            else process.env[key] = value
        }
    })
    const sourcePages: number[] = []
    const subscriptionPages: number[] = []
    const notified: string[] = []
    const fetched: string[] = []
    const control = { sourcesFail: false, failedChannel: '', expireFirstAccountDevices: false }
    context.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : String(input))
        if (url.hostname === 'www.googleapis.com') return new Response(null, { status: 503 })
        if (url.hostname === 'www.youtube.com') {
            const channel = url.searchParams.get('channel_id')!
            fetched.push(channel)
            assert.equal(init?.cache, 'no-store')
            return new Response('<feed></feed>', { status: channel === control.failedChannel ? 503 : 200 })
        }
        assert.equal(new Headers(init?.headers).get('authorization'), 'Bearer local-service-key')
        const json = (value: unknown, status = 200) => Response.json(value, { status })
        const table = url.pathname.split('/').pop()
        if (init?.method === 'PATCH') return json(null)
        if (table === 'sync_logs') return json({ id: 'local-log' })
        if (table === 'source_categories' || table === 'categories') return json([])
        const offset = Number(url.searchParams.get('offset') || 0)
        const limit = Number(url.searchParams.get('limit') || 1000)
        if (table === 'sources') {
            assert.equal(url.searchParams.get('active'), 'eq.true')
            assert.equal(url.searchParams.get('order'), 'id.asc')
            sourcePages.push(offset)
            return control.sourcesFail ? json({ code: 'XX000' }, 503)
                : json(sources.filter(source => source.active).slice(offset, offset + limit))
        }
        if (table === 'push_subscriptions') {
            const user = url.searchParams.get('user_id')
            if (user) { notified.push(user.slice(3))
                if (control.expireFirstAccountDevices && user === 'eq.alice') subscriptions.splice(0, 500)
                return json([]) }
            assert.equal(url.searchParams.get('order'), 'id.asc')
            subscriptionPages.push(offset)
            return json(subscriptions.slice(offset, offset + limit))
        }
        throw new Error('Unexpected request in scheduled sync test')
    })
    const client = createClient('http://noyoutube.test', 'local-service-key', { auth: { persistSession: false, autoRefreshToken: false } })
    return { client, sourcePages, subscriptionPages, notified, fetched, control }
}

test('daily synchronization fetches every active subscription beyond one database page and continues after an individual failure', async context => {
    const { syncAllSources } = await scheduledModule
    const sources = Array.from({ length: 501 }, (_, index) => ({
        id: `source-${String(index).padStart(4, '0')}`, user_id: 'user', active: true, type: 'channel', external_id: `channel-${index}`,
        title: `Channel ${index}`, import_limit: 15, exclude_shorts: null, error_count: 0,
    } as Source))
    const db = fixture(context, [...sources, { ...sources[0], id: 'inactive', external_id: 'inactive', active: false }])
    db.control.failedChannel = 'channel-1'
    const result = await syncAllSources(db.client)
    assert.deepEqual(db.sourcePages, [0, 500])
    assert.equal(result.results.length, 501)
    assert.deepEqual(db.fetched, sources.flatMap(({ external_id }) =>
        external_id === db.control.failedChannel ? [external_id, external_id] : [external_id]))
    assert.equal(result.results[1].status, 'error')
    assert.equal(result.results.at(-1)?.status, 'success')
    assert.equal(result.results.filter(source => source.status === 'success').length, 500)
    assert.equal(result.notificationFailures, 0)
    assert.deepEqual(db.subscriptionPages, [])
})

test('daily notifications reach every account once even when expired devices are removed during delivery', async context => {
    const { syncAllSources } = await scheduledModule
    const subscriptions = Array.from({ length: 501 }, (_, index) => ({ id: `device-${index}`, user_id: index < 500 ? 'alice' : 'bob' }))
    const db = fixture(context, [], subscriptions)
    db.control.expireFirstAccountDevices = true
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = 'local-public-key'
    process.env.VAPID_PRIVATE_KEY = 'local-private-key'
    process.env.VAPID_SUBJECT = 'mailto:test@noyoutube.local'
    const result = await syncAllSources(db.client)
    assert.deepEqual(db.subscriptionPages, [0, 500])
    assert.deepEqual(db.notified, ['alice', 'bob'])
    assert.equal(result.notificationFailures, 0)
})

test('a failed source listing fails the scheduled run without pretending that no subscriptions exist', async context => {
    const { syncAllSources } = await scheduledModule
    const db = fixture(context)
    db.control.sourcesFail = true
    await assert.rejects(syncAllSources(db.client), /Quellen konnten nicht geladen/)
    assert.deepEqual(db.fetched, [])
})

import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { NextRequest } from 'next/server'
import { POST } from '../src/app/api/sources/search/route'
import { parseSourceInput } from '../src/lib/youtube-utils'

const userId = '10000000-0000-4000-8000-000000000001'
const channelId = `UC${'a'.repeat(22)}`
const otherChannelId = `UC${'b'.repeat(22)}`
const sourceId = '30000000-0000-4000-8000-000000000001'
const channels = [
    { id: channelId, snippet: { title: 'Wissen mit Anna', customUrl: '@wissenmitanna', description: 'Wissenschaft erklärt.',
        thumbnails: { medium: { url: 'https://yt3.ggpht.com/local-anna' } } }, contentDetails: { relatedPlaylists: { uploads: `UU${'a'.repeat(22)}` } } },
    { id: otherChannelId, snippet: { title: 'Wissen im Alltag', customUrl: '@wissenimalltag', description: 'Wissen entdecken.', thumbnails: {} } },
]

function upstream(context: TestContext, options: { noKey?: boolean, quota?: boolean } = {}) {
    const previous = { url: process.env.NEXT_PUBLIC_SUPABASE_URL, key: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY, youtube: process.env.YOUTUBE_API_KEY }
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://noyoutube.test'
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'local-test-publishable-key'
    process.env.YOUTUBE_API_KEY = options.noKey ? '' : 'local-test-key'
    context.after(() => {
        for (const [key, value] of Object.entries({ NEXT_PUBLIC_SUPABASE_URL: previous.url, NEXT_PUBLIC_SUPABASE_ANON_KEY: previous.key, YOUTUBE_API_KEY: previous.youtube })) {
            if (value === undefined) delete process.env[key]
            else process.env[key] = value
        }
    })
    const calls: URL[] = []
    context.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
        const url = new URL(input instanceof Request ? input.url : String(input))
        calls.push(url)
        const json = (value: unknown, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })
        if (url.pathname === '/auth/v1/user') return json({ id: userId, aud: 'authenticated', role: 'authenticated' })
        if (url.pathname === '/rest/v1/sources') {
            assert.equal(url.searchParams.get('user_id'), `eq.${userId}`)
            return json([{ id: sourceId, external_id: channelId }])
        }
        if (url.pathname.endsWith('/search')) {
            assert.equal(url.searchParams.get('type'), 'channel')
            if (options.quota) return json({ error: { errors: [{ reason: 'quotaExceeded' }] } }, 403)
            return json({ items: [otherChannelId, channelId, otherChannelId].map(channelId => ({ id: { channelId } })) })
        }
        if (url.pathname.endsWith('/channels')) {
            if (url.searchParams.has('forHandle')) return json({ items: [channels[0]] })
            const ids = (url.searchParams.get('id') || '').split(',')
            return json({ items: channels.filter(channel => ids.includes(channel.id)) })
        }
        if (url.pathname.endsWith('/playlists')) return json({ items: [{ id: 'PLtest', snippet: { title: 'Wissensplaylist', thumbnails: {} } }] })
        if (url.pathname === '/feeds/videos.xml') return new Response('<feed><title>Wissen &amp; Alltag</title></feed>')
        throw new Error(`Unexpected request to ${url.hostname}${url.pathname}`)
    })
    return calls
}

const search = (input: unknown) => POST(new NextRequest('http://localhost/api/sources/search', {
    method: 'POST', headers: { Authorization: 'Bearer local-test-session' }, body: JSON.stringify({ input, userId: 'somebody-else' }),
}))

test('channel name search returns distinct choices, preserves ranking and marks only the current users subscriptions', async context => {
    const calls = upstream(context)
    const response = await search('Wissen')
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('cache-control'), 'private, no-store')
    const data = await response.json()
    assert.equal(data.direct, false)
    assert.deepEqual(data.results.map((item: { externalId: string }) => item.externalId), [otherChannelId, channelId])
    assert.equal(data.results[0].subscriptionId, undefined)
    assert.equal(data.results[1].subscriptionId, sourceId)
    assert.equal(data.results[1].handle, '@wissenmitanna')
    assert.equal(data.results[1].thumbnailUrl, 'https://yt3.ggpht.com/local-anna')
    assert.equal(data.results[1].uploadsPlaylistId, `UU${'a'.repeat(22)}`)
    assert.equal(calls.filter(call => call.pathname.endsWith('/search')).length, 1)
})

test('handles and links resolve directly without spending a channel search request', async context => {
    const calls = upstream(context)
    for (const input of ['@wissenmitanna', 'https://www.youtube.com/@wissenmitanna', 'youtube.com/channel/' + channelId]) {
        const data = await (await search(input)).json()
        assert.equal(data.direct, true)
        assert.equal(data.results[0].externalId, channelId)
    }
    const playlist = await (await search('https://www.youtube.com/playlist?list=PLtest')).json()
    assert.equal(playlist.direct, true)
    assert.equal(playlist.results[0].type, 'playlist')
    assert.equal(calls.some(call => call.pathname.endsWith('/search')), false)
    assert.equal(parseSourceInput('https://youtube.com/@%C3%9CberWissen')?.value, 'ÜberWissen')
    assert.equal(parseSourceInput('PLAY')?.type, 'search')
})

test('invalid input and missing authentication cannot trigger YouTube requests', async context => {
    const calls = upstream(context)
    assert.equal((await POST(new NextRequest('http://localhost/api/sources/search', { method: 'POST', body: JSON.stringify({ input: 'Wissen' }) }))).status, 401)
    for (const input of ['', 'a'.repeat(501), 'https://example.com/@someone', '@', null, { query: 'Wissen' }]) {
        assert.equal((await search(input)).status, 400)
    }
    assert.equal(calls.some(call => call.hostname !== 'noyoutube.test'), false)
})

test('a configured search limit is reported separately from an empty result set', async context => {
    upstream(context, { quota: true })
    const response = await search('Wissen')
    assert.equal(response.status, 429)
    assert.match((await response.json()).error, /Anfragelimit/)
})

test('channel ID links remain usable without an API key while name search explains the missing setup', async context => {
    upstream(context, { noKey: true })
    const direct = await search(`https://youtube.com/channel/${channelId}`)
    assert.equal(direct.status, 200)
    assert.equal((await direct.json()).results[0].title, 'Wissen & Alltag')
    const named = await search('Wissen')
    assert.equal(named.status, 503)
    assert.match((await named.json()).error, /nicht eingerichtet/)
})

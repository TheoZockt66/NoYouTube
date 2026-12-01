import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'
import { NextRequest } from 'next/server'
import { GET } from '../src/app/api/feed/route'

const userId = '10000000-0000-4000-8000-000000000001'
const otherUserId = '10000000-0000-4000-8000-000000000002'
const channelId = '30000000-0000-4000-8000-000000000001'
const playlistId = '30000000-0000-4000-8000-000000000002'
const privateChannelId = '30000000-0000-4000-8000-000000000003'
const category = { id: '20000000-0000-4000-8000-000000000001', user_id: userId, name: 'Technik', exclude_shorts: true }
const sources = [
    { id: channelId, user_id: userId, active: true, type: 'channel', title: 'Eigener Kanal', exclude_shorts: null,
        source_categories: [{ category_id: category.id, category }] },
    { id: playlistId, user_id: userId, active: true, type: 'playlist', title: 'Eigene Playlist', exclude_shorts: null, source_categories: [] },
    { id: privateChannelId, user_id: otherUserId, active: true, type: 'channel', title: 'Privates Abo', exclude_shorts: false, source_categories: [] },
]
const video = (id: string, sourceIndex: number, extra = {}) => ({
    id: `${sourceIndex}:${id}`, video_id: id, source_id: sources[sourceIndex].id, source: sources[sourceIndex],
    user_id: sources[sourceIndex].user_id, title: id, channel_title: 'Kanal', duration: 'PT10M',
    published_at: '2026-11-30T12:00:00Z', hidden: false, watched: false, watched_at: null, bookmarked: false, ...extra,
})

function database(context: TestContext, titleFilter: string | null = null) {
    const sourceRows = sources.map(source => ({ ...source, title_filter: source.id === channelId ? titleFilter : null }))
    const previousUrl = process.env.NEXT_PUBLIC_SUPABASE_URL
    const previousKey = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    process.env.NEXT_PUBLIC_SUPABASE_URL = 'http://noyoutube.test'
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = 'local-test-publishable-key'
    context.after(() => {
        if (previousUrl === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_URL
        else process.env.NEXT_PUBLIC_SUPABASE_URL = previousUrl
        if (previousKey === undefined) delete process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
        else process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY = previousKey
    })
    const videos = [video('Video eins', 0), video('Video zwei', 0, { bookmarked: true }), video('Kurz #shorts', 0, { duration: 'PT45S' }),
        video('Video eins', 1), video('Nur in der Playlist', 1), video('Privates Video', 2)]
        .map(row => ({ ...row, source: sourceRows.find(source => source.id === row.source_id)! }))

    context.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
        const url = new URL(input instanceof Request ? input.url : String(input))
        const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } })
        if (url.pathname === '/auth/v1/user') return json({ id: userId, aud: 'authenticated', role: 'authenticated' })
        const table = url.pathname.split('/').pop()
        const selectedVideos = videos.map(row => ({ ...row, source: { ...row.source,
            title_filter: url.searchParams.get('select')?.includes('title_filter') ? row.source.title_filter : undefined } }))
        const data = table === 'sources' ? sourceRows : table === 'categories' ? [category] : table === 'video_items' ? selectedVideos : null
        assert.ok(data, `Unexpected database request: ${url.pathname}`)
        const filtered = data.filter(row => [...url.searchParams].every(([key, value]) => {
            if (!value.startsWith('eq.')) return true
            const field = key.split('.').reduce<unknown>((object, part) =>
                object && typeof object === 'object' ? (object as Record<string, unknown>)[part] : undefined, row)
            return String(field) === value.slice(3)
        })).filter(row => {
            const search = url.searchParams.get('or')?.match(/title\.ilike\.%(.+?)%,/)?.[1]
            return !search || ('title' in row && String(row.title).includes(search))
        })
        const offset = Number(url.searchParams.get('offset') || 0)
        const limit = Number(url.searchParams.get('limit') || filtered.length)
        return json(filtered.slice(offset, offset + limit))
    })
    return { sources: sourceRows, videos }
}

const request = (query: string) => new NextRequest(`http://localhost/api/feed?${query}`, {
    headers: { Authorization: 'Bearer local-test-session' },
})

test('a channel view contains only its own videos and applies the category Shorts setting', async context => {
    database(context)
    const response = await GET(request(`sourceId=${channelId}`))
    assert.equal(response.status, 200)
    assert.equal(response.headers.get('cache-control'), 'private, no-store')
    const data = await response.json()
    assert.equal(data.source.title, 'Eigener Kanal')
    assert.equal(data.source.categories[0].name, 'Technik')
    assert.deepEqual(data.videos.map((item: { title: string }) => item.title), ['Video eins', 'Video zwei'])
    assert.equal(data.total, 2)
    assert.ok(data.videos.every((item: { source_id: string }) => item.source_id === channelId))
    const emptySearch = await GET(request(`sourceId=${channelId}&q=%25`))
    assert.equal(emptySearch.headers.get('cache-control'), 'private, no-store')
    const emptyData = await emptySearch.json()
    assert.equal(emptyData.source.id, channelId)
    assert.equal(emptyData.total, 0)
})

test('pagination, search and watch later stay within the selected subscription', async context => {
    database(context)
    const first = await (await GET(request(`sourceId=${channelId}&limit=1`))).json()
    const second = await (await GET(request(`sourceId=${channelId}&limit=1&page=2`))).json()
    assert.equal(first.hasMore, true)
    assert.equal(second.hasMore, false)
    assert.notEqual(first.videos[0].video_id, second.videos[0].video_id)
    const saved = await (await GET(request(`sourceId=${channelId}&bookmarked=true`))).json()
    assert.deepEqual(saved.videos.map((item: { title: string }) => item.title), ['Video zwei'])
    const search = await (await GET(request(`sourceId=${channelId}&q=Playlist`))).json()
    assert.equal(search.total, 0)
    assert.equal(search.source.id, channelId)
    const playlist = await (await GET(request(`sourceId=${playlistId}`))).json()
    assert.equal(playlist.source.type, 'playlist')
    assert.equal(playlist.total, 2)
    assert.ok(playlist.videos.every((item: { source_id: string }) => item.source_id === playlistId))
})

test('foreign, unknown and malformed subscription IDs never expose source details or videos', async context => {
    database(context)
    for (const sourceId of [privateChannelId, '30000000-0000-4000-8000-000000000099']) {
        const response = await GET(request(`sourceId=${sourceId}&q=%25`))
        assert.equal(response.status, 404)
        const data = await response.json()
        assert.equal(data.source, undefined)
        assert.equal(data.videos, undefined)
    }
    for (const sourceId of ['', 'invalid', `${channelId},${privateChannelId}`]) {
        assert.equal((await GET(request(`sourceId=${sourceId}`))).status, 400)
    }
    assert.equal((await GET(new NextRequest(`http://localhost/api/feed?sourceId=${channelId}`))).status, 401)
})

test('changing a title rule immediately filters old imports in channel views, search, watch later and suggestions', async context => {
    const db = database(context, '  VIDEO   ZWEI  ')
    Object.assign(db.videos[0], { watched: true, watched_at: '2026-11-30T12:15:00Z', bookmarked: true })
    const page = await (await GET(request(`sourceId=${channelId}&limit=1`))).json()
    assert.equal(page.total, 1)
    assert.equal(page.hasMore, false)
    assert.equal(page.videos[0].title, 'Video zwei')
    for (const query of ['bookmarked=true', 'sort=random&seed=title-rule']) {
        const result = await (await GET(request(`sourceId=${channelId}&${query}`))).json()
        assert.deepEqual(result.videos.map((item: { title: string }) => item.title), ['Video zwei'])
    }
    const search = await (await GET(request(`sourceId=${channelId}&q=eins`))).json()
    assert.equal(search.total, 0)
    db.sources[0].title_filter = null
    const restored = await (await GET(request(`sourceId=${channelId}`))).json()
    const saved = restored.videos.find((item: { title: string }) => item.title === 'Video eins')
    assert.equal(saved.watched, true)
    assert.equal(saved.bookmarked, true)
    assert.equal(saved.watched_at, '2026-11-30T12:15:00Z')
})

test('a channels title rule does not hide matching copies imported through another subscription', async context => {
    database(context, 'Video zwei')
    const all = await (await GET(request('limit=100'))).json()
    assert.equal(all.videos.find((item: { title: string }) => item.title === 'Video eins').source_id, playlistId)
    assert.ok(all.videos.some((item: { title: string }) => item.title === 'Video zwei'))
})

test('multiple filters allow either phrase before pagination and apply immediately when one is removed', async context => {
    const db = database(context, 'Video eins\nVIDEO ZWEI')
    db.videos.push({ ...video('Video drei', 0), source: db.sources[0] })
    const first = await (await GET(request(`sourceId=${channelId}&limit=1`))).json()
    const second = await (await GET(request(`sourceId=${channelId}&limit=1&page=2`))).json()
    assert.equal(first.total, 2)
    assert.equal(first.hasMore, true)
    assert.equal(second.hasMore, false)
    assert.deepEqual([first.videos[0].title, second.videos[0].title].sort(), ['Video eins', 'Video zwei'])
    const search = await (await GET(request(`sourceId=${channelId}&q=zwei`))).json()
    assert.equal(search.videos[0].title, 'Video zwei')
    const suggestions = await (await GET(request(`sourceId=${channelId}&sort=random&seed=multiple-filters`))).json()
    assert.equal(suggestions.total, 2)
    const saved = await (await GET(request(`sourceId=${channelId}&bookmarked=true`))).json()
    assert.equal(saved.videos[0].title, 'Video zwei')
    db.sources[0].title_filter = 'Video eins'
    const changed = await (await GET(request(`sourceId=${channelId}`))).json()
    assert.deepEqual(changed.videos.map((item: { title: string }) => item.title), ['Video eins'])
    assert.equal(db.videos.find(item => item.title === 'Video zwei')?.bookmarked, true)
})

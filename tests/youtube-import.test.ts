import assert from 'node:assert/strict'
import test, { type TestContext } from 'node:test'

process.env.YOUTUBE_API_KEY = 'local-test-key'
const youtube = import('../src/lib/youtube-api')
const source = { type: 'channel' as const, external_id: `UC${'a'.repeat(22)}`, uploads_playlist_id: 'uploads', import_limit: 100 }

function archive(context: TestContext, total: number, failAt?: number) {
    const requests: { resource: string, max: number, cache: unknown }[] = []
    context.mock.method(globalThis, 'fetch', async (input: string | URL | Request, options?: RequestInit) => {
        const url = new URL(String(input))
        const resource = url.pathname.split('/').pop()!
        const max = Number(url.searchParams.get('maxResults'))
        requests.push({ resource, max, cache: options?.cache })
        if (resource === 'channels') return Response.json({ items: [{ id: source.external_id, snippet: { title: 'Testkanal', thumbnails: {} },
            contentDetails: { relatedPlaylists: { uploads: source.uploads_playlist_id } } }] })
        assert.equal(resource, 'playlistItems')
        assert.ok(url.searchParams.get('part')?.includes('contentDetails'))
        assert.ok(max <= 50)
        const start = Number(url.searchParams.get('pageToken') || 0)
        if (start === failAt) return Response.json({ error: 'Quota exhausted' }, { status: 403 })
        return Response.json({ items: Array.from({ length: Math.min(max, total - start) }, (_, index) => ({
            snippet: { resourceId: { videoId: `video-${start + index}` }, title: `Video ${start + index}`, thumbnails: {},
                publishedAt: '2026-12-01T00:00:00Z', videoOwnerChannelTitle: 'Originalkanal', videoOwnerChannelId: 'owner' },
            contentDetails: { videoPublishedAt: '2025-01-01T00:00:00Z' },
        })), nextPageToken: start + max < total ? String(start + max) : undefined })
    })
    return requests
}

test('a configured channel import follows all required pages and stops at the requested count', async context => {
    const requests = archive(context, 180)
    const videos = await (await youtube).fetchSourceVideos(source, true)
    assert.equal(videos.length, 100)
    assert.equal(videos.at(-1)?.videoId, 'video-99')
    assert.deepEqual(requests.map(request => request.max), [50, 50])
    assert.ok(requests.every(request => request.cache === 'no-store'))
    assert.equal(videos[0].publishedAt, '2025-01-01T00:00:00Z')
    assert.equal(videos[0].channelTitle, 'Originalkanal')
})

test('a short channel archive returns its available entries without inventing more pages', async context => {
    const requests = archive(context, 57)
    assert.equal((await (await youtube).fetchSourceVideos(source)).length, 57)
    assert.equal(requests.length, 2)
})

test('older subscriptions can resolve their missing uploads playlist before a larger import', async context => {
    const requests = archive(context, 80)
    assert.equal((await (await youtube).fetchSourceVideos({ ...source, uploads_playlist_id: null })).length, 80)
    assert.equal(requests[0].resource, 'channels')
})

test('a failed archive page never silently claims a complete larger import through RSS', async context => {
    const requests = archive(context, 180, 50)
    await assert.rejects((await youtube).fetchSourceVideos(source), /nicht vollständig abgerufen/)
    assert.equal(requests.length, 2)
    assert.ok(requests.every(request => request.resource === 'playlistItems'))
})

test('the default channel setting uses RSS and limits the entries before applying title filters', async context => {
    context.mock.method(globalThis, 'fetch', async (input: string | URL | Request) => {
        assert.ok(String(input).includes('/feeds/videos.xml'))
        return new Response(`<feed>${Array.from({ length: 20 }, (_, index) =>
            `<entry><yt:videoId>video-${index}</yt:videoId><title>Video ${index}</title><published>2026-12-01T00:00:00Z</published></entry>`).join('')}</feed>`)
    })
    assert.equal((await (await youtube).fetchSourceVideos({ ...source, import_limit: null })).length, 15)
})

test('playlists retain the complete import by default and can use a smaller configured scope', async context => {
    const requests = archive(context, 120)
    const playlist = { ...source, type: 'playlist' as const, import_limit: null }
    assert.equal((await (await youtube).fetchSourceVideos(playlist)).length, 120)
    assert.equal(requests.length, 3)
    requests.length = 0
    assert.equal((await (await youtube).fetchSourceVideos({ ...playlist, import_limit: 15 })).length, 15)
    assert.equal(requests.length, 1)
    assert.equal(requests[0].max, 15)
})

test('automatic refresh bypasses stale RSS and falls back to uploads on RSS failure', async context => {
    const paths: string[] = []
    context.mock.method(globalThis, 'fetch', async (input: string, options: RequestInit) => {
        paths.push(new URL(input).pathname)
        assert.equal(options.cache, 'no-store')
        if (paths.length === 1) return new Response('', { status: 503 })
        return Response.json({ items: [] })
    })
    await (await youtube).fetchSourceVideos({ ...source, import_limit: 15 })
    assert.deepEqual(paths, ['/feeds/videos.xml', '/youtube/v3/playlistItems'])
})

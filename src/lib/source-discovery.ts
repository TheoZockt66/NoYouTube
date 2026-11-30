import { parseSourceInput } from './youtube-utils'
import { decodeXmlEntities } from './youtube-api'

export interface SourceCandidate {
    type: 'channel' | 'playlist'
    externalId: string
    title: string
    description: string
    thumbnailUrl: string
    handle?: string
    uploadsPlaylistId?: string
    subscriptionId?: string
}

export class SourceDiscoveryError extends Error {
    constructor(message: string, public status = 503) { super(message) }
}

interface YouTubeItem {
    id: string | { channelId?: string }
    snippet?: {
        title?: string
        description?: string
        customUrl?: string
        thumbnails?: Record<string, { url?: string }>
    }
    contentDetails?: { relatedPlaylists?: { uploads?: string } }
}

async function youtube(resource: string, parameters: Record<string, string>): Promise<YouTubeItem[]> {
    const key = process.env.YOUTUBE_API_KEY?.trim()
    if (!key || key === 'your-youtube-api-key') {
        throw new SourceDiscoveryError('Die Kanalsuche ist auf dieser Installation noch nicht eingerichtet. Kanaladressen mit einer Kanal ID funktionieren weiterhin.')
    }
    const query = new URLSearchParams({ ...parameters, key })
    const response = await fetch(`https://www.googleapis.com/youtube/v3/${resource}?${query}`, {
        cache: 'no-store', signal: AbortSignal.timeout(15000),
    })
    if (!response.ok) {
        const data = await response.json().catch(() => null)
        const quota = response.status === 429 || data?.error?.errors?.some((error: { reason?: string }) =>
            ['quotaExceeded', 'dailyLimitExceeded', 'rateLimitExceeded'].includes(error.reason || ''))
        throw new SourceDiscoveryError(quota
            ? 'Die YouTube Suche hat ihr Anfragelimit erreicht. Versuche es später erneut oder füge eine Kanaladresse ein.'
            : 'YouTube konnte gerade nicht erreicht werden. Bitte versuche es erneut.', quota ? 429 : 503)
    }
    const data = await response.json()
    return Array.isArray(data.items) ? data.items : []
}

function candidate(item: YouTubeItem, type: SourceCandidate['type']): SourceCandidate | null {
    if (typeof item.id !== 'string' || !item.snippet?.title) return null
    if (type === 'channel' && !/^UC[\w-]{22}$/.test(item.id)) return null
    const thumbnails = item.snippet.thumbnails
    return {
        type, externalId: item.id, title: item.snippet.title,
        description: item.snippet.description || '',
        thumbnailUrl: thumbnails?.medium?.url || thumbnails?.default?.url || '',
        handle: item.snippet.customUrl,
        uploadsPlaylistId: item.contentDetails?.relatedPlaylists?.uploads,
    }
}

async function rss(type: SourceCandidate['type'], id: string): Promise<SourceCandidate[]> {
    const query = new URLSearchParams({ [type === 'channel' ? 'channel_id' : 'playlist_id']: id })
    const response = await fetch(`https://www.youtube.com/feeds/videos.xml?${query}`, {
        cache: 'no-store', signal: AbortSignal.timeout(15000),
    })
    if (!response.ok) throw new SourceDiscoveryError('Diese Adresse konnte auf YouTube nicht bestätigt werden. Bitte prüfe den Link.', 422)
    const xml = await response.text()
    const title = xml.match(/<title>([\s\S]*?)<\/title>/)?.[1]?.trim()
    if (!/<feed\b/.test(xml) || !title) throw new SourceDiscoveryError('YouTube hat keine Kanalinformationen geliefert. Bitte versuche es erneut.')
    return [{ type, externalId: id, title: decodeXmlEntities(title), description: '', thumbnailUrl: '' }]
}

export async function discoverSources(input: string) {
    const parsed = parseSourceInput(input)
    if (!parsed) throw new SourceDiscoveryError('Gib einen Kanalnamen, einen @Namen oder eine gültige Kanaladresse ein. Playlistlinks werden ebenfalls unterstützt.', 400)
    if (parsed.type === 'playlist') {
        try {
            const items = await youtube('playlists', { part: 'snippet', id: parsed.value })
            return { direct: true, results: items.map(item => candidate(item, 'playlist')).filter((item): item is SourceCandidate => !!item) }
        } catch { return { direct: true, results: await rss('playlist', parsed.value) } }
    }
    if (parsed.type === 'channel' && parsed.lookup !== 'customUrl') {
        try {
            const items = await youtube('channels', { part: 'snippet,contentDetails',
                [parsed.lookup === 'handle' ? 'forHandle' : 'id']: parsed.value })
            return { direct: true, results: items.map(item => candidate(item, 'channel')).filter((item): item is SourceCandidate => !!item) }
        } catch (error) {
            if (parsed.lookup !== 'channelId') throw error
            return { direct: true, results: await rss('channel', parsed.value) }
        }
    }
    const matches = await youtube('search', { part: 'snippet', type: 'channel', q: parsed.value, maxResults: '8' })
    const ids = [...new Set(matches.flatMap(item => typeof item.id === 'object' && item.id.channelId ? [item.id.channelId] : []))]
    if (!ids.length) return { direct: false, results: [] as SourceCandidate[] }
    const details = await youtube('channels', { part: 'snippet,contentDetails', id: ids.join(',') })
    const channels = new Map(details.map(item => [item.id, candidate(item, 'channel')]))
    return { direct: false, results: ids.map(id => channels.get(id)).filter((item): item is SourceCandidate => !!item) }
}

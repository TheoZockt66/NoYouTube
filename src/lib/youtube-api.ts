/* eslint-disable @typescript-eslint/no-unused-vars */
// YouTube Data API v3 helper (server-side)

import type { Source } from './supabase'
import { getImportLimit, isImportLimit } from './import-limit'

const YOUTUBE_API_KEY = process.env.YOUTUBE_API_KEY || '';
const YOUTUBE_API_BASE = 'https://www.googleapis.com/youtube/v3';

// RSS Feed base URL for channels
const YOUTUBE_RSS_BASE = 'https://www.youtube.com/feeds/videos.xml';

interface YouTubeChannelInfo {
    channelId: string;
    title: string;
    description: string;
    thumbnailUrl: string;
    uploadsPlaylistId: string;
}

interface YouTubePlaylistInfo {
    playlistId: string;
    title: string;
    description: string;
    thumbnailUrl: string;
    channelTitle: string;
    itemCount: number;
}

interface YouTubeVideoInfo {
    videoId: string;
    title: string;
    description: string;
    channelTitle: string;
    channelId: string;
    publishedAt: string;
    thumbnailUrl: string;
    thumbnailMediumUrl: string;
    thumbnailHighUrl: string;
}

// ==========================================
// RSS Feed Fetching (quota-free!)
// ==========================================

export async function fetchChannelRSS(channelId: string, force = false): Promise<YouTubeVideoInfo[]> {
    const url = `${YOUTUBE_RSS_BASE}?channel_id=${channelId}`;
    let res = await fetch(url, { ...(force ? { cache: 'no-store' as const } : { next: { revalidate: 300 } }), signal: AbortSignal.timeout(15000) })
    if (res.status >= 500 && !res.headers.has('retry-after')) {
        await new Promise(resolve => setTimeout(resolve, 750))
        res = await fetch(url, { cache: 'no-store', signal: AbortSignal.timeout(5000) })
    }
    if (!res.ok) throw new Error(`RSS fetch failed for channel ${channelId}: ${res.status}`);

    const xml = await res.text();
    return parseAtomFeed(xml);
}

export async function fetchPlaylistRSS(playlistId: string, force = false): Promise<YouTubeVideoInfo[]> {
    const url = `${YOUTUBE_RSS_BASE}?playlist_id=${playlistId}`;
    const res = await fetch(url, { ...(force ? { cache: 'no-store' as const } : { next: { revalidate: 300 } }), signal: AbortSignal.timeout(15000) })
    if (!res.ok) throw new Error(`RSS fetch failed for playlist ${playlistId}: ${res.status}`);

    const xml = await res.text();
    return parseAtomFeed(xml);
}

function parseAtomFeed(xml: string): YouTubeVideoInfo[] {
    const videos: YouTubeVideoInfo[] = [];

    // Simple XML parsing for Atom feed entries
    const entryRegex = /<entry>([\s\S]*?)<\/entry>/g;
    let match;

    while ((match = entryRegex.exec(xml)) !== null) {
        const entry = match[1];

        const videoId = extractTag(entry, 'yt:videoId');
        const title = extractTag(entry, 'title');
        const channelId = extractTag(entry, 'yt:channelId');
        const published = extractTag(entry, 'published');

        // Extract author name
        const authorMatch = entry.match(/<author>\s*<name>(.*?)<\/name>/);
        const channelTitle = authorMatch ? authorMatch[1] : '';

        // Extract media:group thumbnail (not used directly, we construct URLs from videoId)
        const thumbMatch = entry.match(/url="(https:\/\/i[\d]*.ytimg\.com\/vi\/[^"]+)"/);
        const _thumbnailFromFeed = thumbMatch ? thumbMatch[1] : null;

        if (videoId && title) {
            videos.push({
                videoId,
                title: decodeXmlEntities(title),
                description: extractTag(entry, 'media:description') || '',
                channelTitle: decodeXmlEntities(channelTitle),
                channelId: channelId || '',
                publishedAt: published || new Date().toISOString(),
                thumbnailUrl: `https://i.ytimg.com/vi/${videoId}/default.jpg`,
                thumbnailMediumUrl: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
                thumbnailHighUrl: `https://i.ytimg.com/vi/${videoId}/hqdefault.jpg`,
            });
        }
    }

    return videos;
}

function extractTag(xml: string, tag: string): string {
    const regex = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`);
    const match = xml.match(regex);
    return match ? match[1].trim() : '';
}

export function decodeXmlEntities(text: string): string {
    return text
        .replace(/&amp;/g, '&')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&quot;/g, '"')
        .replace(/&#39;/g, "'")
        .replace(/&apos;/g, "'");
}

// ==========================================
// Duration fetching (for Shorts filtering)
// ==========================================

/**
 * Batch-fetch video durations from YouTube Data API v3.
 * Returns a map of videoId → ISO 8601 duration string (e.g. "PT1M30S").
 * Handles up to 50 IDs per call.
 */
export async function fetchVideoDurations(videoIds: string[]): Promise<Map<string, string>> {
    const durations = new Map<string, string>();
    if (!YOUTUBE_API_KEY || YOUTUBE_API_KEY === 'your-youtube-api-key') return durations;
    if (videoIds.length === 0) return durations;

    // YouTube API allows max 50 IDs per request
    const chunks = [];
    for (let i = 0; i < videoIds.length; i += 50) {
        chunks.push(videoIds.slice(i, i + 50));
    }

    for (const chunk of chunks) {
        try {
            const ids = chunk.join(',');
            const url = `${YOUTUBE_API_BASE}/videos?part=contentDetails&id=${ids}&key=${YOUTUBE_API_KEY}`;
            const res = await fetch(url, { signal: AbortSignal.timeout(15000) })
            if (!res.ok) continue;

            const data = await res.json();
            for (const item of (data.items || [])) {
                const duration = item.contentDetails?.duration;
                if (duration) {
                    durations.set(item.id, duration);
                }
            }
        } catch {
            // Silently continue if API call fails
        }
    }

    return durations;
}

/**
 * Parse ISO 8601 duration (e.g. "PT1M30S") to total seconds.
 */
export function parseDurationToSeconds(iso: string): number {
    const match = iso.match(/PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?/);
    if (!match) return 0;
    const hours = parseInt(match[1] || '0');
    const minutes = parseInt(match[2] || '0');
    const seconds = parseInt(match[3] || '0');
    return hours * 3600 + minutes * 60 + seconds;
}

// ==========================================
// YouTube Data API v3 (for validation/metadata)
// ==========================================

export async function resolveChannel(input: string): Promise<YouTubeChannelInfo | null> {
    if (!YOUTUBE_API_KEY) return null;

    // Try searching by handle or custom URL
    let url: string;

    if (input.startsWith('UC') && input.length === 24) {
        // Direct channelId
        url = `${YOUTUBE_API_BASE}/channels?part=snippet,contentDetails&id=${input}&key=${YOUTUBE_API_KEY}`;
    } else if (input.startsWith('@')) {
        // Handle
        url = `${YOUTUBE_API_BASE}/channels?part=snippet,contentDetails&forHandle=${input.slice(1)}&key=${YOUTUBE_API_KEY}`;
    } else {
        // Search
        url = `${YOUTUBE_API_BASE}/search?part=snippet&type=channel&q=${encodeURIComponent(input)}&maxResults=1&key=${YOUTUBE_API_KEY}`;
        const res = await fetch(url, { signal: AbortSignal.timeout(15000) })
        if (!res.ok) return null;
        const data = await res.json();
        if (!data.items?.length) return null;

        const channelId = data.items[0].snippet.channelId || data.items[0].id.channelId;
        // Re-fetch with channel details
        url = `${YOUTUBE_API_BASE}/channels?part=snippet,contentDetails&id=${channelId}&key=${YOUTUBE_API_KEY}`;
    }

    const res = await fetch(url, { signal: AbortSignal.timeout(15000) })
    if (!res.ok) return null;

    const data = await res.json();
    if (!data.items?.length) return null;

    const item = data.items[0];
    return {
        channelId: item.id,
        title: item.snippet.title,
        description: item.snippet.description,
        thumbnailUrl: item.snippet.thumbnails?.default?.url || '',
        uploadsPlaylistId: item.contentDetails?.relatedPlaylists?.uploads || '',
    };
}

export async function resolvePlaylist(playlistId: string): Promise<YouTubePlaylistInfo | null> {
    if (!YOUTUBE_API_KEY) return null;

    const url = `${YOUTUBE_API_BASE}/playlists?part=snippet,contentDetails&id=${playlistId}&key=${YOUTUBE_API_KEY}`;
    const res = await fetch(url, { signal: AbortSignal.timeout(15000) })
    if (!res.ok) return null;

    const data = await res.json();
    if (!data.items?.length) return null;

    const item = data.items[0];
    return {
        playlistId: item.id,
        title: item.snippet.title,
        description: item.snippet.description || '',
        thumbnailUrl: item.snippet.thumbnails?.default?.url || '',
        channelTitle: item.snippet.channelTitle || '',
        itemCount: item.contentDetails?.itemCount || 0,
    };
}

export async function fetchPlaylistItems(
    playlistId: string,
    maxResults: number = 20,
    pageToken?: string,
    force = false
): Promise<{ videos: YouTubeVideoInfo[]; nextPageToken?: string }> {
    if (!YOUTUBE_API_KEY) return { videos: [] };

    let url = `${YOUTUBE_API_BASE}/playlistItems?part=snippet,contentDetails&playlistId=${encodeURIComponent(playlistId)}&maxResults=${maxResults}&key=${YOUTUBE_API_KEY}`;
    if (pageToken) url += `&pageToken=${encodeURIComponent(pageToken)}`;

    const res = await fetch(url, { ...(force ? { cache: 'no-store' as const } : { next: { revalidate: 300 } }), signal: AbortSignal.timeout(15000) })
    if (!res.ok) throw new Error(`API fetch failed: ${res.status}`);

    const data = await res.json();

    const videos: YouTubeVideoInfo[] = (data.items || []).map((item: Record<string, unknown>) => {
        const snippet = item.snippet as Record<string, unknown>;
        const resourceId = snippet.resourceId as Record<string, string>;
        const thumbnails = snippet.thumbnails as Record<string, Record<string, string>>;
        const contentDetails = item.contentDetails as { videoPublishedAt?: string } | undefined
        return {
            videoId: resourceId.videoId,
            title: snippet.title as string,
            description: (snippet.description as string) || '',
            channelTitle: (snippet.videoOwnerChannelTitle as string) || (snippet.channelTitle as string) || '',
            channelId: (snippet.videoOwnerChannelId as string) || (snippet.channelId as string) || '',
            publishedAt: contentDetails?.videoPublishedAt || snippet.publishedAt as string,
            thumbnailUrl: thumbnails?.default?.url || '',
            thumbnailMediumUrl: thumbnails?.medium?.url || '',
            thumbnailHighUrl: thumbnails?.high?.url || '',
        };
    });

    return {
        videos,
        nextPageToken: data.nextPageToken,
    };
}

/**
 * Fetch a playlist up to its configured limit, or all entries for an unlimited playlist.
 * Larger requested imports fail explicitly instead of silently falling back to 15 RSS entries.
 */
export async function fetchAllPlaylistItems(playlistId: string, force = false, limit: number | null = null): Promise<YouTubeVideoInfo[]> {
    if (!isImportLimit(limit)) throw new Error('Ungültiger Importumfang.')
    const fallback = async () => {
        const videos = await fetchPlaylistRSS(playlistId, force)
        return limit === null ? videos : videos.slice(0, limit)
    }
    if (!YOUTUBE_API_KEY.trim() || YOUTUBE_API_KEY === 'your-youtube-api-key') {
        if (limit !== null && limit > 15) throw new Error('Für diesen Importumfang muss die YouTube Schnittstelle auf dem Server eingerichtet sein.')
        return fallback()
    }

    try {
        const allVideos: YouTubeVideoInfo[] = [];
        let pageToken: string | undefined;
        const seenTokens = new Set<string>()

        do {
            const result = await fetchPlaylistItems(playlistId, Math.min(50, limit === null ? 50 : limit - allVideos.length), pageToken, force);
            allVideos.push(...result.videos);
            pageToken = result.nextPageToken;
            if (pageToken && seenTokens.has(pageToken)) throw new Error('YouTube hat eine ungültige Seiteneinteilung geliefert.')
            if (pageToken) seenTokens.add(pageToken)
        } while (pageToken && (limit === null || allVideos.length < limit));

        return limit === null ? allVideos : allVideos.slice(0, limit)
    } catch (error) {
        if (limit !== null && limit > 15) throw new Error('Der gewählte Importumfang konnte bei YouTube nicht vollständig abgerufen werden. Bitte aktualisiere das Abo später erneut.')
        console.warn('YouTube API fetch failed (invalid key or quota exceeded). Falling back to RSS feed.', error);
        return fallback()
    }
}

export async function fetchSourceVideos(source: Pick<Source, 'type' | 'external_id' | 'uploads_playlist_id' | 'import_limit'>,
    force = false): Promise<YouTubeVideoInfo[]> {
    const limit = getImportLimit(source)
    if (!isImportLimit(limit)) throw new Error('Ungültiger Importumfang.')
    if (source.type === 'channel' && limit === 15) {
        try {
            return (await fetchChannelRSS(source.external_id, force)).slice(0, limit)
        } catch (rssError) {
            if (!YOUTUBE_API_KEY.trim() || YOUTUBE_API_KEY === 'your-youtube-api-key') throw rssError
            const playlistId = source.uploads_playlist_id || (await resolveChannel(source.external_id))?.uploadsPlaylistId
            if (!playlistId) throw rssError
            const result = await fetchPlaylistItems(playlistId, limit, undefined, force)
            return result.videos.slice(0, limit)
        }
    }
    if (source.type === 'playlist') return fetchAllPlaylistItems(source.external_id, force, limit)
    if (!YOUTUBE_API_KEY.trim() || YOUTUBE_API_KEY === 'your-youtube-api-key') {
        throw new Error('Für diesen Importumfang muss die YouTube Schnittstelle auf dem Server eingerichtet sein.')
    }
    const playlistId = source.uploads_playlist_id || (await resolveChannel(source.external_id))?.uploadsPlaylistId
    if (!playlistId) throw new Error('Die Videoliste dieses Kanals konnte nicht ermittelt werden. Bitte aktualisiere das Abo erneut.')
    return fetchAllPlaylistItems(playlistId, force, limit)
}

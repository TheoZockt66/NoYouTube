import type { SupabaseClient } from '@supabase/supabase-js'
import type { Source } from './supabase'
import { fetchSourceVideos, fetchVideoDurations } from './youtube-api'
import { isLikelyShort, shouldExcludeShorts } from './shorts'
import { mergeVideoState, type VideoState } from './video-state'
import { matchesTitleFilter } from './title-filter'

export async function syncSource(client: SupabaseClient, source: Source, force = false) {
    const { data: log } = await client.from('sync_logs').insert({
        user_id: source.user_id, source_id: source.id, status: 'started',
    }).select('id').single()

    try {
        const fetched = await fetchSourceVideos(source, force)
        const { data: links, error: categoryError } = await client.from('source_categories')
            .select('category:categories!inner(id, exclude_shorts)').eq('source_id', source.id)
        if (categoryError) throw categoryError
        const categories = (links || []).map(link => link.category) as unknown as { id: string, exclude_shorts: boolean }[]
        const excludeShorts = shouldExcludeShorts(source, categories)
        const durations = await fetchVideoDurations(fetched.map(video => video.videoId))
        const videos = fetched.filter(video =>
            matchesTitleFilter(video.title, source.title_filter)
            && (!excludeShorts || !isLikelyShort({ title: video.title, duration: durations.get(video.videoId) }))
        )
        let inserted = 0
        const known = new Map<string, VideoState>()
        const existing = new Map<string, { title: string, duration: string | null }>()
        if (fetched.length) {
            const ids = [...new Set(fetched.map(video => video.videoId))]
            let start = 0
            while (start < ids.length) {
                let offset = 0
                while (true) {
                    const { data, error } = await client.from('video_items').select('video_id, source_id, title, duration, watched, watched_at, bookmarked, hidden')
                        .eq('user_id', source.user_id).in('video_id', ids.slice(start, start + 100)).order('id').range(offset, offset + 499)
                    if (error) throw error
                    for (const row of data || []) {
                        known.set(row.video_id, mergeVideoState(known.get(row.video_id) || {}, row))
                        if (row.source_id === source.id) existing.set(row.video_id, { title: row.title, duration: row.duration })
                    }
                    if (data.length < 500) break
                    offset += 500
                }
                start += 100
            }
        }
        for (let start = 0; start < videos.length; start += 100) {
            const { data, error } = await client.from('video_items').upsert(videos.slice(start, start + 100).map(video => ({
                user_id: source.user_id, source_id: source.id, video_id: video.videoId,
                title: video.title, description: video.description, channel_title: video.channelTitle,
                channel_id: video.channelId, published_at: video.publishedAt,
                thumbnail_url: video.thumbnailUrl, thumbnail_medium_url: video.thumbnailMediumUrl,
                thumbnail_high_url: video.thumbnailHighUrl, duration: durations.get(video.videoId) || null,
                ...known.get(video.videoId),
            })), { onConflict: 'user_id,video_id,source_id', ignoreDuplicates: true }).select('id')
            if (error) throw error
            inserted += data?.length || 0
        }

        // Refresh titles on existing rows without changing saved viewing state.
        for (const video of fetched) {
            const duration = durations.get(video.videoId)
            const previous = existing.get(video.videoId)
            if (!previous || previous.title === video.title && (!duration || previous.duration === duration)) continue
            const { error } = await client.from('video_items').update({ title: video.title, ...(duration ? { duration } : {}) })
                .eq('user_id', source.user_id).eq('source_id', source.id).eq('video_id', video.videoId)
            if (error) throw error
        }
        const latest = fetched.reduce<string | null>((date, video) =>
            !date || video.publishedAt > date ? video.publishedAt : date, source.last_seen_published_at)
        const { error } = await client.from('sources').update({
            last_sync_at: new Date().toISOString(), last_seen_published_at: latest,
            last_video_id: fetched[0]?.videoId || source.last_video_id,
            error_count: 0, last_error: null, updated_at: new Date().toISOString(),
        }).eq('id', source.id).eq('user_id', source.user_id)
        if (error) throw error
        if (log) await client.from('sync_logs').update({
            status: 'success', videos_found: fetched.length, videos_new: inserted, completed_at: new Date().toISOString(),
        }).eq('id', log.id)

        return { sourceId: source.id, title: source.title, videosFound: fetched.length,
            videosNew: inserted, shortsSkipped: fetched.filter(video => excludeShorts && isLikelyShort({
                title: video.title, duration: durations.get(video.videoId),
            })).length, status: 'success' as const }
    } catch (error) {
        const message = error instanceof Error ? error.message : 'Die Synchronisierung ist fehlgeschlagen.'
        await client.from('sources').update({ error_count: (source.error_count || 0) + 1,
            last_error: message, updated_at: new Date().toISOString() }).eq('id', source.id).eq('user_id', source.user_id)
        if (log) await client.from('sync_logs').update({ status: 'error', error_message: message,
            completed_at: new Date().toISOString() }).eq('id', log.id)
        throw new Error(message)
    }
}

import type { VideoItem } from './supabase'
import { mergeVideoState } from './video-state'

export interface FeedOrder {
    sort?: 'newest' | 'random'
    seed?: string
}

function randomRank(videoId: string, seed: string) {
    let rank = 2166136261
    for (const character of `${seed}:${videoId}`) {
        rank = Math.imul(rank ^ character.charCodeAt(0), 16777619)
    }
    rank ^= rank >>> 16
    rank = Math.imul(rank, 0x7feb352d)
    rank ^= rank >>> 15
    return rank >>> 0
}

export function paginateFeed(rows: VideoItem[], page: number, limit: number, order: FeedOrder = {}) {
    const unique = new Map<string, VideoItem>()
    for (const row of rows) {
        const existing = unique.get(row.video_id)
        if (existing) {
            Object.assign(existing, mergeVideoState(existing, row))
        } else {
            unique.set(row.video_id, { ...row })
        }
    }
    const videos = [...unique.values()].sort((a, b) => order.sort === 'random'
        ? randomRank(a.video_id, order.seed || '') - randomRank(b.video_id, order.seed || '') || a.video_id.localeCompare(b.video_id)
        : b.published_at.localeCompare(a.published_at) || a.video_id.localeCompare(b.video_id))
    const offset = (page - 1) * limit
    return { videos: videos.slice(offset, offset + limit), total: videos.length, page, limit, hasMore: offset + limit < videos.length }
}

export function searchPattern(search: string) {
    const words = search.replace(/[^\p{L}\p{N}\s]/gu, ' ').trim().split(/\s+/).filter(Boolean)
    return words.length ? `%${words.join('%')}%` : null
}

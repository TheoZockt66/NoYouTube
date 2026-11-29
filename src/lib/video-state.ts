import type { VideoItem } from './supabase'

export type VideoState = Pick<VideoItem, 'watched' | 'watched_at' | 'bookmarked' | 'hidden'>

export function mergeVideoState(previous: Partial<VideoState>, next: Partial<VideoState>): VideoState {
    const times = [previous, next].filter(state => state.watched && state.watched_at).map(state => state.watched_at!)
        .sort((a, b) => Date.parse(b) - Date.parse(a))
    return {
        watched: !!(previous.watched || next.watched), watched_at: times[0] || null,
        bookmarked: !!(previous.bookmarked || next.bookmarked), hidden: !!(previous.hidden || next.hidden),
    }
}

export function watchedState(watched: boolean) {
    return { watched, watched_at: watched ? new Date().toISOString() : null }
}

export function formatWatchedAt(value: string | null | undefined) {
    if (!value) return 'Gesehen'
    return `Gesehen am ${new Date(value).toLocaleString('de-DE', {
        day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
    })}`
}

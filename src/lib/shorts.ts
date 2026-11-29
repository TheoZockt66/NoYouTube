export interface ShortsSource {
    exclude_shorts?: boolean | null
}

export interface ShortsCategory {
    id: string
    exclude_shorts?: boolean
}

export function shouldExcludeShorts(source: ShortsSource, categories: ShortsCategory[], activeCategory?: string | null) {
    if (typeof source.exclude_shorts === 'boolean') return source.exclude_shorts
    const relevant = activeCategory ? categories.filter(category => category.id === activeCategory) : categories
    return !relevant.some(category => category.exclude_shorts === false)
}

export function isLikelyShort(video: { title: string, duration?: string | null }) {
    if (/#shorts?\b/i.test(video.title)) return true
    const match = video.duration?.match(/^PT(?:(\d+)H)?(?:(\d+)M)?(?:(\d+(?:\.\d+)?)S)?$/)
    if (!match) return false
    const seconds = Number(match[1] || 0) * 3600 + Number(match[2] || 0) * 60 + Number(match[3] || 0)
    return seconds > 0 && seconds <= 180
}

export const shortsDetectionDescription = 'Erkennung über #shorts und bekannte Videolängen bis 3 Minuten. Dabei können auch normale kurze Videos ausgeblendet werden. Ohne Videolänge werden nur gekennzeichnete Shorts erkannt.'

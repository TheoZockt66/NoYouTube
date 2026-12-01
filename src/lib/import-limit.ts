export const IMPORT_LIMITS = [15, 50, 100, 250, 500, 1000] as const

type ImportSource = { type: 'channel' | 'playlist', import_limit?: number | null }

export function getImportLimit(source: ImportSource) {
    return source.import_limit ?? (source.type === 'channel' ? 15 : null)
}

export function isImportLimit(value: unknown): value is number | null {
    return value === null || typeof value === 'number' && IMPORT_LIMITS.some(limit => limit === value)
}

export function importLimitLabel(source: ImportSource) {
    const limit = getImportLimit(source)
    return limit === null ? 'Gesamte Playlist' : `${limit} ${source.type === 'channel' ? 'Veröffentlichungen' : 'Einträge'}`
}

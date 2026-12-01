export function normalizeTitleFilter(value?: string | null) {
    return (value || '').normalize('NFKC').replace(/\s+/gu, ' ').trim()
}

export function parseTitleFilters(value?: string | readonly string[] | null) {
    const entries = typeof value === 'string' ? value.split(/\r\n?|\n/u) : value || []
    const filters = new Map<string, string>()
    for (const entry of entries) {
        const filter = normalizeTitleFilter(entry)
        const key = filter.toLowerCase()
        if (filter && !filters.has(key)) filters.set(key, filter)
    }
    return [...filters.values()]
}

export function serializeTitleFilters(filters: readonly string[]) {
    return parseTitleFilters(filters).join('\n') || null
}

export function matchesTitleFilter(title: string, filter?: string | null) {
    const filters = parseTitleFilters(filter)
    const normalizedTitle = normalizeTitleFilter(title).toLowerCase()
    return !filters.length || filters.some(expected => normalizedTitle.includes(expected.toLowerCase()))
}

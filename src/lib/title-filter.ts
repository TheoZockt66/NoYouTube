export function normalizeTitleFilter(value?: string | null) {
    return (value || '').normalize('NFKC').replace(/\s+/gu, ' ').trim()
}

export function matchesTitleFilter(title: string, filter?: string | null) {
    const expected = normalizeTitleFilter(filter).toLowerCase()
    return !expected || normalizeTitleFilter(title).toLowerCase().includes(expected)
}

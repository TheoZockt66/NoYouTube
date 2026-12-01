import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest } from '@/lib/server-auth'
import { paginateFeed, searchPattern } from '@/lib/feed'
import type { Category, Source, VideoItem } from '@/lib/supabase'
import { isLikelyShort, shouldExcludeShorts } from '@/lib/shorts'
import { matchesTitleFilter } from '@/lib/title-filter'

export async function GET(request: NextRequest) {
    const auth = await authenticateRequest(request)
    if (auth instanceof NextResponse) return auth

    const params = request.nextUrl.searchParams
    const page = Number(params.get('page') || 1)
    const limit = Number(params.get('limit') || 20)
    const filter = params.get('filter') || 'all'
    const category = params.get('categoryId')
    const sourceId = params.get('sourceId')
    const search = (params.get('q') || '').trim()
    const sort = params.get('sort') || 'newest'
    const seed = params.get('seed') || ''
    const bookmarks = params.get('bookmarked') === 'true' || category === 'bookmarks'

    if (!Number.isSafeInteger(page) || page < 1 || !Number.isSafeInteger(limit) || limit < 1 || limit > 100
        || !['all', 'channel', 'playlist'].includes(filter) || search.length > 200
        || !['newest', 'random'].includes(sort) || seed.length > 100 || (sort === 'random' && !/^[\w-]{1,100}$/.test(seed))
        || (sourceId !== null && !/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(sourceId))
        || (category && !['all', 'bookmarks'].includes(category) && !/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(category))) {
        return NextResponse.json({ error: 'Ungültige Filter oder Seitennummer.' }, { status: 400 })
    }

    try {
        let source: Source | undefined
        if (sourceId) {
            const { data, error } = await auth.client.from('sources')
                .select('*, source_categories(category:categories(*))')
                .eq('id', sourceId).eq('user_id', auth.user.id).eq('active', true).maybeSingle()
            if (error) throw error
            if (!data) return NextResponse.json({ error: 'Dieses Abo wurde nicht gefunden.' }, { status: 404 })
            source = { ...data, categories: (data.source_categories || [])
                .map((link: { category: Category | null }) => link.category).filter(Boolean) }
        }
        const rows: VideoItem[] = []
        const categorySelected = category && !['all', 'bookmarks'].includes(category)
        const pattern = searchPattern(search)
        if (search && !pattern) return NextResponse.json({ ...paginateFeed([], page, limit), source }, {
            headers: { 'Cache-Control': 'private, no-store' },
        })
        const { data: categoryRows, error: categoryError } = await auth.client.from('categories')
            .select('id, exclude_shorts').eq('user_id', auth.user.id)
        if (categoryError) throw categoryError
        const categories = new Map((categoryRows || []).map(category => [category.id, category]))

        // Fetch complete matching batches so duplicates never consume page slots.
        let offset = 0
        while (true) {
            let query = auth.client.from('video_items').select(categorySelected
                ? '*, source:sources!inner(id, user_id, active, type, title, title_filter, external_id, exclude_shorts, source_categories!inner(category_id))'
                : '*, source:sources!inner(id, user_id, active, type, title, title_filter, external_id, exclude_shorts, source_categories(category_id))')
                .eq('user_id', auth.user.id)
                .eq('source.user_id', auth.user.id)
                .eq('source.active', true)
                .eq('hidden', false)

            if (categorySelected) query = query.eq('source.source_categories.category_id', category)
            if (sourceId) query = query.eq('source_id', sourceId)
            if (bookmarks) query = query.eq('bookmarked', true)
            if (filter !== 'all') query = query.eq('source.type', filter)
            if (pattern) query = query.or(`title.ilike.${pattern},channel_title.ilike.${pattern}`)

            const { data, error } = await query.order('published_at', { ascending: false })
                .order('id', { ascending: true }).range(offset, offset + 999)
            if (error) throw error
            const visible = (data || []).filter(row => {
                const source = row.source as unknown as { title_filter: string | null, exclude_shorts: boolean | null, source_categories: { category_id: string }[] }
                if (!matchesTitleFilter(row.title, source.title_filter)) return false
                const assigned = source.source_categories.map(link => categories.get(link.category_id)).filter(Boolean) as { id: string, exclude_shorts: boolean }[]
                return !shouldExcludeShorts(source, assigned, categorySelected ? category : null) || !isLikelyShort(row as unknown as VideoItem)
            })
            rows.push(...(visible as unknown as VideoItem[]))
            if (data.length < 1000) break
            offset += 1000
        }

        return NextResponse.json({ ...paginateFeed(rows, page, limit, { sort: sort as 'newest' | 'random', seed }), source }, {
            headers: { 'Cache-Control': 'private, no-store' },
        })
    } catch {
        return NextResponse.json({ error: 'Der Feed konnte nicht geladen werden. Prüfe die Datenbankverbindung.' }, { status: 503 })
    }
}

import type { SupabaseClient } from '@supabase/supabase-js'
import type { SourceCandidate } from './source-discovery'
import type { Source } from './supabase'
import { parseTitleFilters, serializeTitleFilters } from './title-filter'
import { getImportLimit, isImportLimit } from './import-limit'

export type SavedSubscription = Pick<Source, 'id' | 'title' | 'type' | 'title_filter' | 'import_limit'>
export type ShortsSetting = 'inherit' | 'exclude' | 'include'

export async function saveSubscription(client: SupabaseClient, userId: string, candidate: SourceCandidate,
    categoryIds: string[], shorts: ShortsSetting, titleFilters: string | readonly string[] = [], importLimit?: number | null) {
    const limit = getImportLimit({ type: candidate.type, import_limit: importLimit })
    if (!isImportLimit(limit)) throw new Error('Wähle einen gültigen Importumfang.')
    const existing = async () => {
        const { data, error } = await client.from('sources').select('id, title, type, title_filter, import_limit')
            .eq('user_id', userId).eq('external_id', candidate.externalId).maybeSingle()
        if (error) throw new Error(['42703', 'PGRST204'].includes(error.code)
            ? 'Für den Importumfang fehlt noch das Datenbankupdate. Bitte führe das vorbereitete SQL Skript aus.'
            : 'Deine Abos konnten nicht geprüft werden. Bitte versuche es erneut.')
        return data as SavedSubscription | null
    }
    const known = await existing()
    if (known) return { source: known, alreadySubscribed: true }
    const { data, error } = await client.from('sources').insert({
        user_id: userId, type: candidate.type, external_id: candidate.externalId, title: candidate.title,
        description: candidate.description || null, thumbnail_url: candidate.thumbnailUrl || null,
        uploads_playlist_id: candidate.uploadsPlaylistId || null,
        import_limit: limit,
        title_filter: serializeTitleFilters(parseTitleFilters(titleFilters)),
        exclude_shorts: shorts === 'inherit' ? null : shorts === 'exclude', active: true,
    }).select('id, title, type, title_filter, import_limit').single()
    if (error) {
        if (error.code === '23505') {
            const duplicate = await existing()
            if (duplicate) return { source: duplicate, alreadySubscribed: true }
        }
        throw new Error('Das Abo konnte nicht gespeichert werden. Bitte versuche es erneut.')
    }
    const source = data as SavedSubscription
    if (categoryIds.length) {
        const { error } = await client.from('source_categories').insert([...new Set(categoryIds)].map(categoryId => ({
            source_id: source.id, category_id: categoryId,
        })))
        if (error) {
            const rollback = await client.from('sources').delete().eq('id', source.id).eq('user_id', userId)
            throw new Error(rollback.error
                ? 'Das Abo wurde gespeichert, aber die Kategorien konnten nicht zugeordnet werden. Öffne das Abo unter Abos und prüfe seine Kategorien.'
                : 'Die Kategorien konnten nicht gespeichert werden. Bitte versuche das Abonnieren erneut.')
        }
    }
    return { source, alreadySubscribed: false }
}

export async function loadSubscriptionVideos(sourceId: string, accessToken: string) {
    const response = await fetch('/api/sync', {
        method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${accessToken}` },
        body: JSON.stringify({ sourceId, force: true }),
    })
    const data = await response.json()
    const result = data.results?.find((item: { sourceId: string }) => item.sourceId === sourceId)
    if (!response.ok || data.error || result?.status !== 'success') {
        throw new Error('Die Videos konnten noch nicht geladen werden. Dein Abo bleibt gespeichert.')
    }
    return Number(result.videosNew) || 0
}

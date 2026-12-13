import type { SupabaseClient } from '@supabase/supabase-js'
import type { Source } from './supabase'
import { syncSource } from './sync'
import { deliverNotifications, pushConfigured } from './push'

const PAGE_SIZE = 500

export async function syncAllSources(client: SupabaseClient) {
    const results: (Awaited<ReturnType<typeof syncSource>> | { sourceId: string, status: 'error' })[] = []
    for (let offset = 0; ; offset += PAGE_SIZE) {
        const { data, error } = await client.from('sources').select('*').eq('active', true)
            .order('id').range(offset, offset + PAGE_SIZE - 1)
        if (error) throw new Error('Die Quellen konnten nicht geladen werden.')
        for (const source of (data || []) as Source[]) {
            try { results.push(await syncSource(client, source, true)) }
            catch { results.push({ sourceId: source.id, status: 'error' }) }
        }
        if (data.length < PAGE_SIZE) break
    }

    let notificationFailures = 0
    if (pushConfigured()) {
        const users = new Set<string>()
        for (let offset = 0; ; offset += PAGE_SIZE) {
            const { data, error } = await client.from('push_subscriptions').select('user_id')
                .order('id').range(offset, offset + PAGE_SIZE - 1)
            if (error) { notificationFailures += 1
                break }
            for (const { user_id: userId } of data || []) users.add(userId)
            if (data.length < PAGE_SIZE) break
        }
        for (const userId of users) {
            try { await deliverNotifications(client, userId) }
            catch { notificationFailures += 1 }
        }
    }
    return { results, notificationFailures }
}

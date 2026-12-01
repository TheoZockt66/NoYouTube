import { sendNotification } from 'web-push'
import type { SupabaseClient } from '@supabase/supabase-js'
import { isLikelyShort, shouldExcludeShorts } from './shorts'
import { matchesTitleFilter } from './title-filter'

export function pushConfigured() {
    return !!(process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY && process.env.VAPID_PRIVATE_KEY && process.env.VAPID_SUBJECT)
}

interface SubscriptionRow {
    id: string
    endpoint: string
    p256dh: string
    auth: string
    category_ids: string[]
    created_at: string
    last_notified_at: string
}

export async function deliverNotifications(client: SupabaseClient, userId: string, notify: typeof sendNotification = sendNotification) {
    if (!pushConfigured()) return
    const { data, error } = await client.from('push_subscriptions').select('*').eq('user_id', userId)
    if (error) throw error
    const { data: categoryRows, error: categoryError } = await client.from('categories')
        .select('id, name, exclude_shorts').eq('user_id', userId)
    if (categoryError) throw categoryError
    const categories = new Map((categoryRows || []).map(category => [category.id, category]))

    for (const subscription of (data || []) as SubscriptionRow[]) {
        const cutoff = new Date().toISOString()
        const matches = new Set<string>()
        const names = new Set<string>()
        let offset = 0
        while (true) {
            const { data: rows, error: videoError } = await client.from('video_items')
                .select('video_id, title, duration, source:sources!inner(active, title_filter, exclude_shorts, source_categories(category_id))')
                .eq('user_id', userId).eq('hidden', false).eq('source.active', true)
                .gt('created_at', subscription.last_notified_at).lte('created_at', cutoff)
                .gt('published_at', subscription.created_at).order('created_at').order('id')
                .range(offset, offset + 999)
            if (videoError) throw videoError
            for (const row of rows || []) {
                const source = row.source as unknown as { title_filter: string | null, exclude_shorts: boolean | null, source_categories: { category_id: string }[] }
                if (!matchesTitleFilter(row.title, source.title_filter)) continue
                const relevant = source.source_categories.map(link => categories.get(link.category_id))
                    .filter(category => category && subscription.category_ids.includes(category.id)) as { id: string, name: string, exclude_shorts: boolean }[]
                const allowed = relevant.filter(category =>
                    !shouldExcludeShorts(source, [category], category.id) || !isLikelyShort({ title: row.title, duration: row.duration })
                )
                if (allowed.length) {
                    matches.add(row.video_id)
                    allowed.forEach(category => names.add(category.name))
                }
            }
            if ((rows || []).length < 1000) break
            offset += 1000
        }
        if (matches.size) {
            try {
                await notify({ endpoint: subscription.endpoint, keys: {
                    p256dh: subscription.p256dh, auth: subscription.auth,
                } }, JSON.stringify({
                    title: 'Neue Videos in deinen Kategorien',
                    body: `${[...names].join(', ')}: ${matches.size} ${matches.size === 1 ? 'neues Video' : 'neue Videos'}`,
                    url: subscription.category_ids.length === 1 ? `/?category=${subscription.category_ids[0]}` : '/',
                    tag: 'noyoutube-new-videos',
                }), { TTL: 86400, timeout: 10000, vapidDetails: {
                    subject: process.env.VAPID_SUBJECT!, publicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY!,
                    privateKey: process.env.VAPID_PRIVATE_KEY!,
                } })
            } catch (error) {
                const status = (error as { statusCode?: number }).statusCode
                if (status === 404 || status === 410) {
                    const { error: deleteError } = await client.from('push_subscriptions').delete().eq('id', subscription.id).eq('user_id', userId)
                    if (deleteError) throw deleteError
                    continue
                }
                throw error
            }
        }
        const { error: updateError } = await client.from('push_subscriptions').update({ last_notified_at: cutoff })
            .eq('id', subscription.id).eq('user_id', userId)
        if (updateError) throw updateError
    }
}

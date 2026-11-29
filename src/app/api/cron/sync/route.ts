import { timingSafeEqual } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { syncSource } from '@/lib/sync'
import { deliverNotifications } from '@/lib/push'
import type { Source } from '@/lib/supabase'

export const maxDuration = 300

export async function GET(request: NextRequest) {
    const secret = process.env.CRON_SECRET
    const actual = Buffer.from(request.headers.get('authorization') || '')
    const expected = Buffer.from(`Bearer ${secret}`)
    if (!secret || actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
        return NextResponse.json({ error: 'Nicht autorisiert.' }, { status: 401 })
    }
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!url || !serviceKey) return NextResponse.json({ error: 'Die Serversynchronisierung ist noch nicht eingerichtet.' }, { status: 503 })
    const client = createClient(url, serviceKey, { auth: { persistSession: false, autoRefreshToken: false } })
    const { data, error } = await client.from('sources').select('*').eq('active', true)
    if (error) return NextResponse.json({ error: 'Die Quellen konnten nicht geladen werden.' }, { status: 503 })
    const results = []
    for (const source of (data || []) as Source[]) {
        try { results.push(await syncSource(client, source)) }
        catch { results.push({ sourceId: source.id, status: 'error' }) }
    }
    const { data: subscriptions, error: subscriptionError } = await client.from('push_subscriptions').select('user_id')
    let notificationFailures = subscriptionError ? 1 : 0
    for (const userId of new Set((subscriptions || []).map(subscription => subscription.user_id as string))) {
        try { await deliverNotifications(client, userId) } catch { notificationFailures += 1 }
    }
    const failed = results.some(result => result.status === 'error') || notificationFailures > 0
    return NextResponse.json({ results, notificationFailures }, { status: failed ? 502 : 200 })
}

import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest } from '@/lib/server-auth'
import { pushConfigured } from '@/lib/push'

export async function GET(request: NextRequest) {
    const auth = await authenticateRequest(request)
    if (auth instanceof NextResponse) return auth
    const endpoint = request.nextUrl.searchParams.get('endpoint')
    if (!endpoint) return NextResponse.json({ configured: pushConfigured(), categoryIds: [] })
    const { data, error } = await auth.client.from('push_subscriptions').select('category_ids')
        .eq('user_id', auth.user.id).eq('endpoint', endpoint).maybeSingle()
    if (error) return NextResponse.json({ error: 'Die Benachrichtigungseinstellungen konnten nicht geladen werden.' }, { status: 503 })
    return NextResponse.json({ configured: pushConfigured(), categoryIds: data?.category_ids || [] })
}

export async function POST(request: NextRequest) {
    const auth = await authenticateRequest(request)
    if (auth instanceof NextResponse) return auth
    if (!pushConfigured()) return NextResponse.json({ error: 'Benachrichtigungen sind auf dem Server noch nicht eingerichtet.' }, { status: 503 })
    try {
        const { subscription, categoryIds } = await request.json()
        const endpoint = new URL(subscription.endpoint)
        const allowedHost = /^(fcm\.googleapis\.com|(?:[\w-]+\.)?push\.services\.mozilla\.com|web\.push\.apple\.com|[\w.-]+\.notify\.windows\.com)$/.test(endpoint.hostname)
        if (endpoint.protocol !== 'https:' || !allowedHost || endpoint.port || endpoint.username || endpoint.password
            || !/^[\w-]{87}=?$/.test(subscription.keys?.p256dh || '') || !/^[\w-]{22}={0,2}$/.test(subscription.keys?.auth || '')
            || !Array.isArray(categoryIds) || !categoryIds.length || categoryIds.length > 100
            || categoryIds.some((id: unknown) => typeof id !== 'string' || !/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(id))) {
            return NextResponse.json({ error: 'Ungültige Benachrichtigungseinstellungen.' }, { status: 400 })
        }
        const ids = [...new Set(categoryIds)]
        const { data: categories, error: categoryError } = await auth.client.from('categories').select('id')
            .eq('user_id', auth.user.id).in('id', ids)
        if (categoryError || categories.length !== ids.length) {
            return NextResponse.json({ error: 'Wähle Kategorien aus deinem Konto aus.' }, { status: 400 })
        }
        const { error } = await auth.client.from('push_subscriptions').upsert({
            user_id: auth.user.id, endpoint: subscription.endpoint, p256dh: subscription.keys.p256dh,
            auth: subscription.keys.auth, category_ids: ids, last_notified_at: new Date().toISOString(),
        }, { onConflict: 'endpoint' })
        if (error) throw error
        return NextResponse.json({ saved: true })
    } catch {
        return NextResponse.json({ error: 'Benachrichtigungen konnten nicht gespeichert werden.' }, { status: 400 })
    }
}

export async function DELETE(request: NextRequest) {
    const auth = await authenticateRequest(request)
    if (auth instanceof NextResponse) return auth
    try {
        const { endpoint } = await request.json()
        if (typeof endpoint !== 'string') return NextResponse.json({ error: 'Ungültige Anfrage.' }, { status: 400 })
        const { error } = await auth.client.from('push_subscriptions').delete().eq('user_id', auth.user.id).eq('endpoint', endpoint)
        if (error) throw error
        return NextResponse.json({ removed: true })
    } catch {
        return NextResponse.json({ error: 'Benachrichtigungen konnten nicht deaktiviert werden.' }, { status: 503 })
    }
}

import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest } from '@/lib/server-auth'
import { syncSource } from '@/lib/sync'
import { deliverNotifications } from '@/lib/push'
import type { Source } from '@/lib/supabase'

export const maxDuration = 300

export async function POST(request: NextRequest) {
    const auth = await authenticateRequest(request)
    if (auth instanceof NextResponse) return auth

    let sourceId: string | undefined
    let force = false
    try {
        const body = await request.json()
        sourceId = body.sourceId
        if (body.force !== undefined && typeof body.force !== 'boolean') return NextResponse.json({ error: 'Ungültige Anfrage.' }, { status: 400 })
        force = body.force === true
        if (sourceId !== undefined && (typeof sourceId !== 'string' || !/^[\da-f]{8}(-[\da-f]{4}){3}-[\da-f]{12}$/i.test(sourceId))) {
            return NextResponse.json({ error: 'Ungültige Kanalkennung.' }, { status: 400 })
        }
    } catch {
        return NextResponse.json({ error: 'Ungültige Anfrage.' }, { status: 400 })
    }

    let query = auth.client.from('sources').select('*').eq('user_id', auth.user.id).eq('active', true)
    if (sourceId) query = query.eq('id', sourceId)
    const { data: sources, error } = await query
    if (error) return NextResponse.json({ error: 'Die abonnierten Kanäle konnten nicht geladen werden.' }, { status: 503 })
    if (sourceId && !sources?.length) return NextResponse.json({ error: 'Quelle nicht gefunden.' }, { status: 404 })

    const results = []
    for (const source of (sources || []) as Source[]) {
        try {
            results.push(await syncSource(auth.client, source, force))
        } catch (error) {
            results.push({ sourceId: source.id, title: source.title, status: 'error',
                error: error instanceof Error ? error.message : 'Synchronisierung fehlgeschlagen.' })
        }
    }
    let notificationWarning: string | undefined
    try { await deliverNotifications(auth.client, auth.user.id) }
    catch { notificationWarning = 'Benachrichtigungen konnten nicht zugestellt werden.' }

    const failures = results.filter(result => result.status === 'error')
    return NextResponse.json({
        results, notificationWarning,
        ...(failures.length ? { error: `${failures.length} Quellen konnten nicht synchronisiert werden.` } : {}),
    }, { status: failures.length === results.length && failures.length > 0 ? 502 : 200 })
}

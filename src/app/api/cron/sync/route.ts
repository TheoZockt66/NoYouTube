import { timingSafeEqual } from 'node:crypto'
import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'
import { syncAllSources } from '@/lib/scheduled-sync'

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
    try {
        const result = await syncAllSources(client)
        const failed = result.results.some(source => source.status === 'error') || result.notificationFailures > 0
        return NextResponse.json(result, { status: failed ? 502 : 200 })
    } catch { return NextResponse.json({ error: 'Die Quellen konnten nicht geladen werden.' }, { status: 503 }) }
}

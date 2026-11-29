import { createClient } from '@supabase/supabase-js'
import { NextRequest, NextResponse } from 'next/server'

export async function authenticateRequest(request: NextRequest) {
    const token = request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1]
    if (!token) {
        return NextResponse.json({ error: 'Bitte melde dich an.' }, { status: 401 })
    }
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY
    if (!url || !key) {
        return NextResponse.json({ error: 'Die Datenbankverbindung ist noch nicht eingerichtet.' }, { status: 503 })
    }
    const client = createClient(url, key, {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false, autoRefreshToken: false },
    })
    try {
        const { data, error } = await client.auth.getUser(token)
        if (error && (!error.status || error.status >= 500)) {
            return NextResponse.json({ error: 'Die Datenbank ist gerade nicht erreichbar.' }, { status: 503 })
        }
        if (error || !data.user) {
            return NextResponse.json({ error: 'Die Sitzung ist abgelaufen. Bitte melde dich erneut an.' }, { status: 401 })
        }
        return { client, user: data.user }
    } catch {
        return NextResponse.json({ error: 'Die Datenbank ist gerade nicht erreichbar.' }, { status: 503 })
    }
}

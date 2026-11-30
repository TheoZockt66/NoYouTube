import { NextRequest, NextResponse } from 'next/server'
import { authenticateRequest } from '@/lib/server-auth'
import { discoverSources, SourceDiscoveryError } from '@/lib/source-discovery'

export async function POST(request: NextRequest) {
    const auth = await authenticateRequest(request)
    if (auth instanceof NextResponse) return auth
    let input: unknown
    try { input = (await request.json()).input }
    catch { return NextResponse.json({ error: 'Die Suchanfrage ist ungültig.' }, { status: 400 }) }
    if (typeof input !== 'string' || !input.trim() || input.length > 500) {
        return NextResponse.json({ error: 'Gib einen Kanalnamen, einen @Namen oder einen Link ein.' }, { status: 400 })
    }
    try {
        const discovery = await discoverSources(input)
        if (discovery.results.length) {
            const { data, error } = await auth.client.from('sources').select('id, external_id')
                .eq('user_id', auth.user.id).in('external_id', discovery.results.map(result => result.externalId))
            if (error) throw new Error()
            const subscribed = new Map((data || []).map(source => [source.external_id, source.id]))
            discovery.results = discovery.results.map(result => ({ ...result, subscriptionId: subscribed.get(result.externalId) }))
        }
        return NextResponse.json(discovery, { headers: { 'Cache-Control': 'private, no-store' } })
    } catch (error) {
        return NextResponse.json({ error: error instanceof SourceDiscoveryError ? error.message
            : 'Die Kanalsuche ist gerade nicht verfügbar. Bitte versuche es erneut.' }, {
            status: error instanceof SourceDiscoveryError ? error.status : 503,
        })
    }
}

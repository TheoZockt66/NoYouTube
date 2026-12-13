import { createClient } from '@supabase/supabase-js'
import { syncAllSources } from '../src/lib/scheduled-sync'

async function main() {
    const url = process.env.NEXT_PUBLIC_SUPABASE_URL
    const key = process.env.SUPABASE_SERVICE_ROLE_KEY
    if (!url || !key || !process.env.YOUTUBE_API_KEY) {
        throw new Error('Für den täglichen Abruf fehlen NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY oder YOUTUBE_API_KEY.')
    }
    const client = createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } })
    const { results, notificationFailures } = await syncAllSources(client)
    const failed = results.filter(result => result.status === 'error').length
    console.log(JSON.stringify({ sources: results.length, successful: results.length - failed, failed,
        videosFound: results.reduce((total, result) => total + ('videosFound' in result ? result.videosFound : 0), 0),
        videosNew: results.reduce((total, result) => total + ('videosNew' in result ? result.videosNew : 0), 0),
        notificationFailures }, null, 2))
    if (failed || notificationFailures) process.exitCode = 1
}

void main().catch(() => {
    console.error('Der tägliche Abruf ist fehlgeschlagen. Prüfe die hinterlegten Zugangsdaten und die Synchronisierungsprotokolle der App.')
    process.exitCode = 1
})

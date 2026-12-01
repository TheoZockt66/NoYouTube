import assert from 'node:assert/strict'
import test from 'node:test'
import { createClient } from '@supabase/supabase-js'
import type { sendNotification } from 'web-push'
import { deliverNotifications } from '../src/lib/push'

test('category notifications apply the current title rule to previously imported videos', async context => {
    const userId = '10000000-0000-4000-8000-000000000001'
    const categoryId = '20000000-0000-4000-8000-000000000001'
    const previous = { publicKey: process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY, privateKey: process.env.VAPID_PRIVATE_KEY, subject: process.env.VAPID_SUBJECT }
    process.env.NEXT_PUBLIC_VAPID_PUBLIC_KEY = 'local-test-public-key'
    process.env.VAPID_PRIVATE_KEY = 'local-test-private-key'
    process.env.VAPID_SUBJECT = 'mailto:test@noyoutube.local'
    context.after(() => {
        for (const [key, value] of Object.entries({ NEXT_PUBLIC_VAPID_PUBLIC_KEY: previous.publicKey, VAPID_PRIVATE_KEY: previous.privateKey, VAPID_SUBJECT: previous.subject })) {
            if (value === undefined) delete process.env[key]
            else process.env[key] = value
        }
    })
    const sent: { body: string }[] = []
    const updates: unknown[] = []
    let includeBroadcast = false
    let titleFilter = '20:00 Uhr'
    const notify: typeof sendNotification = async (_subscription, payload) => {
        sent.push(JSON.parse(String(payload)))
        return { statusCode: 201, body: '', headers: {} }
    }
    context.mock.method(globalThis, 'fetch', async (input: string | URL | Request, init?: RequestInit) => {
        const url = new URL(input instanceof Request ? input.url : String(input))
        const json = (value: unknown) => new Response(JSON.stringify(value), { headers: { 'Content-Type': 'application/json' } })
        assert.equal(url.searchParams.get('user_id'), `eq.${userId}`)
        if (init?.method === 'PATCH') {
            updates.push(JSON.parse(String(init.body)))
            return json(null)
        }
        if (url.pathname.endsWith('/push_subscriptions')) return json([{ id: 'device', endpoint: 'https://push.example.test/device',
            p256dh: 'local-key', auth: 'local-auth', category_ids: [categoryId], created_at: '2026-01-01', last_notified_at: '2026-11-29' }])
        if (url.pathname.endsWith('/categories')) return json([{ id: categoryId, name: 'Nachrichten', exclude_shorts: true }])
        if (url.pathname.endsWith('/video_items')) {
            const source = { active: true, exclude_shorts: null,
                title_filter: url.searchParams.get('select')?.includes('title_filter') ? titleFilter : null,
                source_categories: [{ category_id: categoryId }] }
            return json([{ video_id: 'afternoon', title: 'tagesschau 18:00 Uhr', duration: 'PT20M', source },
                ...(includeBroadcast ? [{ video_id: 'evening', title: 'tagesschau 20:00\u202fUHR', duration: 'PT20M', source }] : [])])
        }
        throw new Error('Unexpected database request')
    })
    const client = createClient('http://noyoutube.test', 'local-test-publishable-key', { auth: { persistSession: false, autoRefreshToken: false } })
    await deliverNotifications(client, userId, notify)
    assert.equal(sent.length, 0)
    includeBroadcast = true
    await deliverNotifications(client, userId, notify)
    assert.equal(sent.length, 1)
    assert.match(sent[0].body, /Nachrichten: 1 neues Video/)
    assert.equal(updates.length, 2)
    titleFilter = '20:00 Uhr\n18:00 Uhr'
    await deliverNotifications(client, userId, notify)
    assert.equal(sent.length, 2)
    assert.match(sent[1].body, /Nachrichten: 2 neue Videos/)
    assert.equal(updates.length, 3)
})

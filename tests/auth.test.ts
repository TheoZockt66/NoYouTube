import assert from 'node:assert/strict'
import test from 'node:test'
import { NextRequest } from 'next/server'
import { GET as feed } from '../src/app/api/feed/route'
import { POST as sync } from '../src/app/api/sync/route'
import { POST as resolve } from '../src/app/api/sources/resolve/route'
import { POST as push } from '../src/app/api/push/route'
import { GET as cron } from '../src/app/api/cron/sync/route'

test('user IDs in a URL or request body never replace an authenticated session', async () => {
    assert.equal((await feed(new NextRequest('http://localhost/api/feed?userId=somebody'))).status, 401)
    for (const handler of [sync, resolve, push]) {
        const response = await handler(new NextRequest('http://localhost/api/test', {
            method: 'POST', body: JSON.stringify({ userId: 'somebody' }),
        }))
        assert.equal(response.status, 401)
    }
})

test('scheduled synchronization rejects missing or wrong credentials before accessing data', async () => {
    const previous = process.env.CRON_SECRET
    process.env.CRON_SECRET = 'local-test-secret'
    try {
        assert.equal((await cron(new NextRequest('http://localhost/api/cron/sync'))).status, 401)
        assert.equal((await cron(new NextRequest('http://localhost/api/cron/sync', { headers: { Authorization: 'Bearer wrong' } }))).status, 401)
    } finally {
        if (previous === undefined) delete process.env.CRON_SECRET
        else process.env.CRON_SECRET = previous
    }
})

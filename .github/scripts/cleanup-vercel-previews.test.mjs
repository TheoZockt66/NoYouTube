import assert from 'node:assert/strict'
import test from 'node:test'
import { cleanup } from './cleanup-vercel-previews.mjs'

const env = { VERCEL_TEAM: 'team', VERCEL_PROJECT: 'app', VERCEL_TOKEN: 'vercel', GH_TOKEN: 'github' }
const repository = { id: 123, full_name: 'owner/app' }
const project = {
  id: 'prj_1', name: 'app', link: { type: 'github', repoId: 123, productionBranch: 'main' },
  targets: { production: { id: 'dpl_live' } },
}
const pr = {
  number: 42, merged: true, merged_at: '2026-01-02T00:00:00Z', commits: 2,
  head: { repo: repository, ref: 'fix/a&b', sha: 'last' }, base: { ref: 'main' },
}
const event = { action: 'closed', repository, pull_request: pr }
const gitSource = { type: 'github', repoId: 123, ref: pr.head.ref, sha: 'last', prId: 42 }
const preview = { projectId: project.id, target: null, createdAt: Date.parse(pr.merged_at) - 100, readyState: 'READY', gitSource }

function mockApi(t, builds, linkedProject = project) {
  const deleted = []
  const ids = Object.keys(builds)
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    const { method, headers } = options
    const params = url.searchParams
    if (url.host === 'api.github.com') {
      assert.equal(headers.Authorization, 'Bearer github')
      assert.equal(url.pathname, '/repos/owner/app/pulls/42/commits')
      return Response.json([{ sha: 'first' }, { sha: 'last' }])
    }
    assert.equal(url.origin, 'https://api.vercel.com')
    assert.equal(headers.Authorization, 'Bearer vercel')
    assert.equal(params.get('slug'), 'team')
    if (url.pathname === '/v9/projects/app') return Response.json(linkedProject)
    if (url.pathname === '/v7/deployments') {
      assert.equal(params.get('projectId'), project.id)
      assert.equal(params.get('branch'), pr.head.ref)
      const secondPage = params.get('until') === String(preview.createdAt)
      return Response.json({
        deployments: (secondPage ? ids.slice(1) : ids.slice(0, 1)).map(uid => ({ uid, target: null })),
        pagination: { next: secondPage ? null : preview.createdAt },
      })
    }
    const id = url.pathname.split('/').pop()
    assert.equal(url.pathname, '/v13/deployments/' + id)
    if (method === 'DELETE') {
      deleted.push(id)
      return Response.json({ state: 'DELETED' })
    }
    assert.equal(params.get('withGitRepoInfo'), 'true')
    if (builds[id] instanceof Response) return builds[id]
    return Response.json({ ...preview, id, ...builds[id] })
  })
  return deleted
}

test('removes only verified PR previews across pages, including builds before PR creation', async t => {
  const deleted = mockApi(t, {
    dpl_first: { gitSource: { ...gitSource, sha: 'first', prId: undefined } },
    dpl_last: {},
    dpl_live: {},
    dpl_production: { target: 'production' },
    dpl_promoted: { readySubstate: 'PROMOTED' },
    dpl_custom: { customEnvironmentId: 'staging' },
    dpl_unknown: { target: undefined },
    dpl_project: { projectId: 'another' },
    dpl_branch: { gitSource: { ...gitSource, ref: 'main' } },
    dpl_otherPR: { gitSource: { ...gitSource, prId: 41 } },
    dpl_otherRepo: { gitSource: { ...gitSource, repoId: 456 } },
    dpl_otherCommit: { gitSource: { ...gitSource, sha: 'unknown' } },
    dpl_new: { createdAt: Date.parse(pr.merged_at) + 1 },
    dpl_missing: new Response(null, { status: 404 }),
  })
  assert.equal(await cleanup(event, env), 2)
  assert.deepEqual(deleted, ['dpl_first', 'dpl_last'])
})

test('ignores unmerged, fork, main, other base and missing credentials without API access', async t => {
  t.mock.method(console, 'warn', () => {})
  t.mock.method(globalThis, 'fetch', () => assert.fail('Unexpected request'))
  for (const change of [{ merged: false }, { head: { repo: { id: 456 } } },
    { head: { ...pr.head, ref: 'main' } }, { base: { ref: 'develop' } }]) {
    assert.equal(await cleanup({ ...event, pull_request: { ...pr, ...change } }, env), 0)
  }
  assert.equal(await cleanup(event, { ...env, VERCEL_TOKEN: '' }), 0)
})

test('rejects a project with an unexpected production branch', async t => {
  const deleted = mockApi(t, {}, { ...project, link: { ...project.link, productionBranch: 'release' } })
  await assert.rejects(cleanup(event, env), /production branch/)
  assert.deepEqual(deleted, [])
})

test('waits for builds and rechecks promotion before removal', async t => {
  const builds = { dpl_busy: { readyState: 'BUILDING' }, dpl_promoted: { readyState: 'QUEUED' } }
  const deleted = mockApi(t, builds)
  await cleanup(event, env, async () => {
    builds.dpl_busy = { readyState: 'READY' }
    builds.dpl_promoted = { target: 'production' }
  })
  assert.deepEqual(deleted, ['dpl_busy'])
})

test('reports API permission errors', async t => {
  const deleted = mockApi(t, { dpl_denied: new Response(null, { status: 403 }) })
  await assert.rejects(cleanup(event, env), /403/)
  assert.deepEqual(deleted, [])
})

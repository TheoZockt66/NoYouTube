import { readFileSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'

async function request(url, token, method = 'GET', allowMissing = false) {
  const response = await fetch(url, {
    method,
    headers: { Authorization: `Bearer ${token}` },
    redirect: 'error',
    signal: AbortSignal.timeout(30_000),
  })
  if (allowMissing && response.status === 404) return null
  if (!response.ok) throw new Error(`${method} ${url.host} returned HTTP ${response.status}`)
  if (method === 'DELETE') return true
  return response.json()
}

// Earlier pushes can predate PR creation and have no PR number in Vercel.
async function commitSet(repo, pr, token) {
  const commits = new Set([pr.head.sha])
  if (pr.commits === 1) return commits
  for (let page = 1; page <= 3; page++) {
    const url = new URL(`https://api.github.com/repos/${repo}/pulls/${pr.number}/commits`)
    url.search = new URLSearchParams({ per_page: 100, page })
    const rows = await request(url, token)
    for (const { sha } of rows) commits.add(sha)
    if (rows.length < 100) break
  }
  if (pr.commits > 250) console.warn('::warning::GitHub only lists 250 PR commits. Unconfirmed builds are retained.')
  return commits
}

function matchesPreview(d, project, pr, commits) {
  if (d.projectId !== project.id || d.id === project.targets?.production?.id) return false
  if (d.target !== null || d.customEnvironment || d.customEnvironmentId || d.readySubstate === 'PROMOTED') return false
  if (!(Number(d.createdAt) > 0 && Number(d.createdAt) <= Date.parse(pr.merged_at))) return false

  const git = d.gitSource
  const meta = d.meta ?? {}
  if (git?.type && git.type !== 'github') return false
  const repoId = git?.repoId ?? meta.githubCommitRepoId ?? meta.githubRepoId
  const ref = git?.ref ?? meta.githubCommitRef
  const sha = git?.sha ?? meta.githubCommitSha
  if (String(repoId) !== String(pr.head.repo.id) || ref !== pr.head.ref || !commits.has(sha)) return false
  return [git?.prId, meta.githubPrId].every(id => id == null || String(id) === String(pr.number))
}

export async function cleanup(event, env, wait = delay) {
  const { pull_request: pr, repository } = event
  if (event.action !== 'closed' || pr?.merged !== true || pr.base.ref !== 'main' ||
      pr.head.repo?.id !== repository.id || !pr.head.ref || pr.head.ref === 'main') return 0
  const { VERCEL_TOKEN: token, VERCEL_TEAM: team, VERCEL_PROJECT: name, GH_TOKEN } = env
  if (!token) {
    console.warn('::warning::Set the VERCEL_TOKEN Actions secret to enable preview cleanup.')
    return 0
  }
  if (!team || !name || !GH_TOKEN || !Number.isFinite(Date.parse(pr.merged_at))) {
    throw new Error('Missing configuration or merge time')
  }

  function vercel(path, params = {}, method = 'GET', allowMissing = false) {
    const url = new URL(path, 'https://api.vercel.com')
    url.search = new URLSearchParams({ slug: team, ...params })
    return request(url, token, method, allowMissing)
  }

  const project = await vercel(`/v9/projects/${encodeURIComponent(name)}`)
  if (!project.id || project.name !== name || project.link?.type !== 'github' ||
      String(project.link.repoId) !== String(repository.id) ||
      project.link.productionBranch !== 'main') {
    throw new Error('Unexpected Vercel project, repository or production branch')
  }

  const commits = await commitSet(repository.full_name, pr, GH_TOKEN)
  const pending = new Set()
  let until = Date.parse(pr.merged_at) + 1
  // Collect all pages before deleting so the result set stays stable.
  while (true) {
    const { deployments, pagination } = await vercel('/v7/deployments', {
      projectId: project.id, branch: pr.head.ref, until, limit: 100,
    })
    for (const d of deployments) {
      if (/^dpl_[a-zA-Z0-9]+$/.test(d.uid) && d.target === null && !d.customEnvironment) pending.add(d.uid)
    }
    if (pagination.next == null) break
    const next = Number(pagination.next)
    if (!(next > 0 && next < until)) throw new Error('Invalid Vercel pagination cursor')
    until = next
  }

  let deleted = 0
  for (let attempt = 0; pending.size && attempt < 9; attempt++) {
    if (attempt) await wait(30_000)
    for (const id of pending) {
      // Recheck the individual deployment immediately before deleting by immutable ID.
      const path = `/v13/deployments/${id}`
      const d = await vercel(path, { withGitRepoInfo: true }, 'GET', true)
      if (d?.id === id && matchesPreview(d, project, pr, commits)) {
        if (['QUEUED', 'INITIALIZING', 'BUILDING'].includes(d.readyState)) continue
        if (['READY', 'ERROR', 'CANCELED'].includes(d.readyState) &&
            await vercel(path, {}, 'DELETE', true)) deleted++
      }
      pending.delete(id)
    }
  }
  console.log(`Removed ${deleted} preview deployment(s) for PR #${pr.number}.`)
  if (pending.size) throw new Error('Builds still running. Re-run this job once they finish.')
  return deleted
}

if (import.meta.main) {
  await cleanup(JSON.parse(readFileSync(process.env.GITHUB_EVENT_PATH, 'utf8')), process.env)
}

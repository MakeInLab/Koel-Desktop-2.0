import assert from 'node:assert/strict'
import { test } from 'node:test'
import { loadSource } from './helpers/load-source.mjs'

const release = tag => ({ tag_name: tag, draft: false, prerelease: false })

function createService(installed, response) {
  const requests = []
  const opened = []
  const service = loadSource('src/main/services/app-updates.ts', {
    electron: {
      app: { getVersion: () => installed },
      net: {
        async fetch(url, options) {
          requests.push({ url, options })
          return response instanceof Response ? response : Response.json(response)
        }
      },
      shell: { async openExternal(url) { opened.push(url) } }
    }
  })
  return { service, requests, opened }
}

test('a newer stable Koel Desktop release is detected using numeric comparison', async () => {
  const { service, requests } = createService('0.8.9', release('v0.8.10'))
  assert.deepEqual(await service.checkAppUpdate(), { latestVersion: '0.8.10', status: 'available' })
  assert.equal(requests.length, 1)
  assert.equal(requests[0].url, 'https://api.github.com/repos/MakeInLab/Koel-Desktop-2.0/releases/latest')
  assert.equal(requests[0].options.credentials, 'omit')
})

test('the installed release can be equal, newer, or a prerelease of the published version', async () => {
  for (const [installed, tag, status] of [
    ['0.8.0+build.2', 'v0.8.0', 'up-to-date'],
    ['0.8.0', 'v0.7.9', 'ahead'],
    ['0.8.0-beta.1', 'v0.8.0', 'available']
  ]) {
    const { service } = createService(installed, release(tag))
    assert.equal((await service.checkAppUpdate()).status, status)
  }
})

test('drafts, prereleases, and invalid tags are rejected', async () => {
  for (const response of [
    { ...release('v0.9.0'), draft: true },
    { ...release('v0.9.0'), prerelease: true },
    release('v0.9.0-beta.1'),
    release('another-repository')
  ]) {
    const { service } = createService('0.8.0', response)
    await assert.rejects(service.checkAppUpdate(), /version stable valide/)
  }
})

test('GitHub errors do not report the client as up to date', async () => {
  const { service } = createService('0.8.0', new Response(null, { status: 503 }))
  await assert.rejects(service.checkAppUpdate(), /HTTP 503/)
})

test('the download button opens the official release page', async () => {
  const { service, opened } = createService('0.8.0', release('v0.9.0'))
  await service.openLatestAppRelease()
  assert.deepEqual(opened, ['https://github.com/MakeInLab/Koel-Desktop-2.0/releases/latest'])
})

import { app, net, shell } from 'electron'
import type { AppUpdateResult } from '../../shared/desktop'

const REPOSITORY = 'MakeInLab/Koel-Desktop-2.0'
const LATEST_RELEASE_API = `https://api.github.com/repos/${REPOSITORY}/releases/latest`
const LATEST_RELEASE_PAGE = `https://github.com/${REPOSITORY}/releases/latest`

function parseVersion(value: unknown) {
  if (typeof value !== 'string') return null
  const match = /^v?(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})\.(0|[1-9]\d{0,8})(-[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/.exec(value)
  if (!match) return null
  return {
    major: Number(match[1]),
    minor: Number(match[2]),
    patch: Number(match[3]),
    prerelease: Boolean(match[4]),
    label: value.replace(/^v/, '')
  }
}

export async function checkAppUpdate(): Promise<AppUpdateResult> {
  const installed = parseVersion(app.getVersion())
  if (!installed) throw new Error('La version installée de Koel Desktop est illisible.')

  const response = await net.fetch(LATEST_RELEASE_API, {
    headers: { Accept: 'application/vnd.github+json', 'Cache-Control': 'no-cache' },
    credentials: 'omit',
    redirect: 'error',
    signal: AbortSignal.timeout(10000)
  })
  if (response.status === 404) throw new Error('Aucune version publique de Koel Desktop n’a été trouvée sur GitHub.')
  if (!response.ok) throw new Error(`GitHub n’a pas pu vérifier les versions de Koel Desktop (HTTP ${response.status}).`)

  const release = await response.json() as { tag_name?: unknown; draft?: unknown; prerelease?: unknown } | null
  const latest = parseVersion(release?.tag_name)
  if (!latest || latest.prerelease || release?.draft !== false || release.prerelease !== false) {
    throw new Error('GitHub n’a pas renvoyé de version stable valide de Koel Desktop.')
  }
  const order = latest.major - installed.major || latest.minor - installed.minor || latest.patch - installed.patch
  return {
    latestVersion: latest.label,
    status: order > 0 || (order === 0 && installed.prerelease) ? 'available' : order < 0 ? 'ahead' : 'up-to-date'
  }
}

export function openLatestAppRelease(): Promise<void> {
  return shell.openExternal(LATEST_RELEASE_PAGE)
}

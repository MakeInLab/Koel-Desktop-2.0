import { copyFileSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { execFileSync } from 'node:child_process'
import { join } from 'node:path'

const { version } = JSON.parse(readFileSync('package.json', 'utf8'))
const platform = process.argv[2]
const release = 'src-tauri/target/release'
const output = 'artifacts'
const checksums = []
function installer(folder, suffix) {
  const dir = join(release, 'bundle', folder)
  const files = readdirSync(dir).filter(name => name.endsWith(suffix))
  if (files.length !== 1) throw new Error('Un seul installateur attendu dans ' + dir)
  return join(dir, files[0])
}
function collect(path, name) {
  if (!statSync(path).size) throw new Error('Fichier vide ' + path)
  const data = readFileSync(path)
  if (name.endsWith('.exe') && data.toString('ascii', 0, 2) !== 'MZ') throw new Error('Exécutable invalide')
  copyFileSync(path, join(output, name))
  checksums.push(createHash('sha256').update(data).digest('hex') + '  ' + name)
}
mkdirSync(output)
if (platform === 'linux') {
  const deb = installer('deb', '_' + version + '_amd64.deb')
  const field = key => execFileSync('dpkg-deb', ['-f', deb, key], {encoding:'utf8'}).trim()
  if (field('Package') !== 'koel-desktop-native' || field('Architecture') !== 'amd64' || field('Version') !== version) {
    throw new Error('Métadonnées Debian incorrectes')
  }
  collect(deb, 'koel-desktop-native_' + version + '_amd64.deb')
} else if (platform === 'win') {
  const prefix = 'Koel-Desktop-Native-' + version + '-x64'
  collect(installer('nsis', '_x64-setup.exe'), prefix + '-setup.exe')
  collect(join(release, 'koel-desktop-native.exe'), prefix + '.exe')
} else throw new Error('Plateforme inconnue')
writeFileSync(join(output,'SHA256SUMS.txt'), checksums.join('\n') + '\n')

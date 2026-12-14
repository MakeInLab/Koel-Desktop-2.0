import { readFileSync, writeFileSync } from 'node:fs'
const read = file => readFileSync(file, 'utf8')
const version = read('src/shared/version.ts').match(/APP_VERSION = '(\d+\.\d+\.\d+(?:-[\w.-]+)?)'/)?.[1]
if (!version) throw new Error('Version invalide')
function save(file, content) {
  if (read(file) !== content) writeFileSync(file, content)
}
for (const file of ['package.json','package-lock.json','src-tauri/tauri.conf.json']) {
  const item = JSON.parse(read(file))
  item.version = version
  if (item.packages) item.packages[''].version = version
  save(file, JSON.stringify(item, null, 2)+'\n')
}
for (const dir of ['engine','src-tauri']) {
  const manifest = dir+'/Cargo.toml'
  save(manifest, read(manifest).replace(/^version = ".*"$/m, 'version = "'+version+'"'))
  const lock = dir+'/Cargo.lock'
  save(lock, read(lock).replace(/(name = "koel-(?:desktop-native|engine)"\nversion = ")[^"]+"/g, (_, prefix) => prefix+version+'"'))
}

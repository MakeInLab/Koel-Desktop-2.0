import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import ts from 'typescript'

const require = createRequire(import.meta.url)

export function loadSource(path, dependencies = {}) {
  const root = new URL('../../', import.meta.url)
  const { outputText } = ts.transpileModule(readFileSync(new URL(path, root), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  })
  const exports = {}
  const requireDependency = name => Object.hasOwn(dependencies, name) ? dependencies[name] : require(name)
  new Function('require', 'exports', outputText)(requireDependency, exports)
  return exports
}

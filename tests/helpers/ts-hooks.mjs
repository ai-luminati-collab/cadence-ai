import fs from 'node:fs'
import path from 'node:path'
import module from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'

const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
const EXTS = ['.ts', '.tsx', '.js', '/index.ts']

// Lets Node's TypeScript runner resolve extensionless relative imports and '@/...' aliases
module.registerHooks({
  resolve(specifier, context, nextResolve) {
    if (['next/headers', 'next/server', 'next/script'].includes(specifier)) return nextResolve(specifier + '.js', context)
    const base = specifier.startsWith('@/')
      ? path.join(repoRoot, 'src', specifier.slice(2))
      : /^\.\.?\//.test(specifier) && context.parentURL?.startsWith('file://')
        ? path.resolve(path.dirname(fileURLToPath(context.parentURL)), specifier)
        : null
    if (base && (!fs.existsSync(base) || fs.statSync(base).isDirectory())) {
      for (const ext of EXTS) {
        if (fs.existsSync(base + ext)) return { url: pathToFileURL(base + ext).href, shortCircuit: true }
      }
    }
    return nextResolve(specifier, context)
  },
})

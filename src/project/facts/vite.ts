// oxlint-disable node/no-sync -- Read member configs without executing them.
import { readFileSync } from 'node:fs'

import { findViteConfig } from '../config-file.ts'
import { analyzeReactCompiler } from '../react-compiler.ts'

export function detectViteReactCompiler(directory: string) {
  const path = findViteConfig(directory)
  return path ? analyzeReactCompiler(path, readFileSync(path, 'utf8')) : {}
}

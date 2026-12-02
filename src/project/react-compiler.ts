import { parseSync, Visitor } from 'vite-plus'
import type { ESTree } from 'vite-plus'

type CompilerOption = boolean | 'options' | undefined

const compilerImports = [
  ['@vitejs/plugin-react', 'default', 'react'],
  ['@vitejs/plugin-react-swc', 'default', 'react'],
  ['@void/react/plugin', 'voidReact', 'voidReact'],
  ['@rolldown/plugin-babel', 'default', 'babel'],
  ['@vitejs/plugin-react', 'reactCompilerPreset', 'preset']
] as const

type CompilerImports = Map<string, (typeof compilerImports)[number][2]>

function collectImports(program: ESTree.Program): CompilerImports {
  const imports: CompilerImports = new Map()
  for (const node of program.body) {
    if (node.type !== 'ImportDeclaration' || node.importKind === 'type') {
      continue
    }
    for (const specifier of node.specifiers) {
      let name: string
      if (specifier.type === 'ImportDefaultSpecifier') {
        name = 'default'
      } else if (specifier.type === 'ImportSpecifier' && specifier.importKind !== 'type') {
        const imported = specifier.imported
        name = imported.type === 'Identifier' ? imported.name : imported.value
      } else {
        continue
      }
      const match = compilerImports.find(
        ([id, entry]) => id === node.source.value && entry === name
      )
      if (match) {
        imports.set(specifier.local.name, match[2])
      }
    }
  }
  return imports
}

// A later spread or computed key can overwrite an earlier literal option.
function option(object: ESTree.Node | 'dynamic' | null | undefined, name: string) {
  if (!object) {
    return null
  }
  if (object === 'dynamic' || object.type !== 'ObjectExpression') {
    return 'dynamic'
  }
  for (const field of object.properties.toReversed()) {
    if (field.type === 'SpreadElement' || field.computed) {
      return 'dynamic'
    }
    const key = field.key
    if ((key.type === 'Identifier' ? key.name : key.type === 'Literal' && key.value) === name) {
      return field.value
    }
  }
  return null
}

function usesBabelCompiler(options: ESTree.ObjectExpression, imports: CompilerImports): boolean {
  for (const key of ['plugins', 'presets']) {
    const entries = option(options, key)
    if (!entries || entries === 'dynamic' || entries.type !== 'ArrayExpression') {
      continue
    }
    for (const entry of entries.elements) {
      const plugin = entry?.type === 'ArrayExpression' ? entry.elements.at(0) : entry
      if (
        key === 'plugins' &&
        plugin?.type === 'Literal' &&
        plugin.value === 'babel-plugin-react-compiler'
      ) {
        return true
      }
      if (
        key === 'presets' &&
        plugin?.type === 'CallExpression' &&
        plugin.callee.type === 'Identifier' &&
        imports.get(plugin.callee.name) === 'preset'
      ) {
        return true
      }
    }
  }
  return false
}

function compilerOption(
  entry: ESTree.ArrayExpression['elements'][number],
  imports: CompilerImports
): CompilerOption {
  const plugin = entry?.type === 'SpreadElement' ? entry.argument : entry
  if (plugin?.type !== 'CallExpression' || plugin.callee.type !== 'Identifier') {
    return undefined
  }
  const kind = imports.get(plugin.callee.name)
  if (!kind || kind === 'preset') {
    return undefined
  }
  const options = plugin.arguments.at(0)
  if (!options) {
    return false
  }
  if (kind === 'babel') {
    return (options.type === 'ObjectExpression' && usesBabelCompiler(options, imports)) || undefined
  }
  const react = kind === 'voidReact' ? option(options, 'react') : options
  const babel = option(react, 'babel')
  if (
    babel &&
    babel !== 'dynamic' &&
    babel.type === 'ObjectExpression' &&
    usesBabelCompiler(babel, imports)
  ) {
    return true
  }
  const compiler = option(react, 'compiler')
  if (!compiler) {
    return false
  }
  if (compiler === 'dynamic') {
    return undefined
  }
  if (compiler.type === 'ObjectExpression') {
    return 'options'
  }
  return compiler.type === 'Literal' && typeof compiler.value === 'boolean'
    ? compiler.value
    : undefined
}

export function analyzeReactCompiler(
  path: string,
  source: string
): { viteReactCompiler?: CompilerOption } {
  if (!compilerImports.some(([id]) => source.includes(id))) {
    return {}
  }

  // oxlint-disable-next-line node/no-sync -- Project facts are collected synchronously during config loading.
  const { program } = parseSync(path, source)
  const imports = collectImports(program)

  // An opaque sibling (such as lazyPlugins()) may supply another compiler path.
  const settings: CompilerOption[] = []
  new Visitor({
    Property(node) {
      if (
        node.computed ||
        node.key.type !== 'Identifier' ||
        node.key.name !== 'plugins' ||
        node.value.type !== 'ArrayExpression'
      ) {
        return
      }
      const entries = node.value.elements.map(entry => compilerOption(entry, imports))
      if (entries.some(entry => entry !== undefined)) {
        settings.push(...entries)
      }
    }
  }).visit(program)
  const enabled = settings.find(entry => entry === true || entry === 'options')
  if (enabled) {
    return { viteReactCompiler: enabled }
  }
  return settings.length > 0 && settings.every(entry => entry === false)
    ? { viteReactCompiler: false }
    : {}
}

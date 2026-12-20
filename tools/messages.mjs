import { Glob, file as readFile } from 'bun'
import { parameters } from '../frontend/app/shared/i18n.ts'
import { AST, parse } from 'vue-eslint-parser'
import tseslint from 'typescript-eslint'
import en from '../frontend/app/shared/en.json'

export function checkCatalog(catalog) {
  for (const key of Object.keys(parameters))
    if (!Object.hasOwn(catalog, key)) throw Error(key + ': missing message')
  for (const [key, message] of Object.entries(catalog)) {
    if (typeof message !== 'string' || !message.trim()) throw Error(key + ': empty message')
    if (/<\/?[a-z][^>]*>/i.test(message)) throw Error(key + ': use plain text')
    const names = new Set(Array.from(message.matchAll(/\{(\w+)\}/g), (match) => match[1]))
    const expected = parameters[key] ?? []
    if (
      names.size !== expected.length ||
      expected.some((name) => !names.has(name)) ||
      /[{}]/.test(message.replace(/\{\w+\}/g, ''))
    )
      throw Error(key + ': expected parameters ' + expected.join(', '))
  }
}

const labels = new Set([
  'title',
  'aria-label',
  'aria-description',
  'aria-valuetext',
  'aria-roledescription',
  'placeholder',
  'alt',
  'label',
  'hint',
  'error',
])

function literal(node) {
  if (!node) return false
  switch (node.type) {
    case 'Literal':
      return typeof node.value === 'string' && node.value.trim()
    case 'TemplateLiteral':
      return node.quasis.some((part) => part.value.raw.trim()) || node.expressions.some(literal)
    case 'ConditionalExpression':
      return literal(node.consequent) || literal(node.alternate)
    case 'LogicalExpression':
    case 'BinaryExpression':
      return literal(node.left) || literal(node.right)
    case 'TSAsExpression':
      return literal(node.expression)
    default:
      return false
  }
}

export function checkTemplate(source, path = 'template.vue') {
  const { templateBody } = parse(source, { parser: tseslint.parser, filePath: path })
  if (!templateBody) return
  AST.traverseNodes(templateBody, {
    enterNode(node) {
      let direct = node.type === 'VText' && node.value.trim()
      if (node.type === 'VExpressionContainer' && node.parent.type === 'VElement')
        direct = literal(node.expression)
      if (node.type === 'VAttribute') {
        if (!node.directive) direct = labels.has(node.key.name) && node.value?.value.trim()
        else if (
          node.key.name.name === 'text' ||
          (node.key.name.name === 'bind' && labels.has(node.key.argument?.name))
        )
          direct = literal(node.value?.expression)
      }
      if (direct) throw Error(path + ':' + node.loc.start.line + ': move UI text to the catalog')
    },
    leaveNode() {},
  })
}

if (import.meta.main) {
  checkCatalog(en)
  for (const file of new Glob('frontend/app/**/*.vue').scanSync())
    checkTemplate(await readFile(file).text(), file)
}

#!/usr/bin/env node
/**
 * Registers the git clean filter that keeps Pi's runtime bookkeeping out of
 * settings.json, then renormalizes the index once.
 *
 * Usage: node scripts/setup-git-filter.mts [--dry-run] [--jq <path>]
 */

import { execFileSync } from 'node:child_process'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

const REPO_ROOT = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const SETTINGS_FILE = 'settings.json'
const FILTER = 'piSettingsState'
const JQ_HINT =
  'install it (winget install jqlang.jq, brew install jq) or pass --jq <path>'

/** Places jq hides when the installer keeps it off PATH. */
const JQ_PATH_FALLBACKS = [
  '/opt/homebrew/bin/jq',
  '/usr/local/bin/jq',
  '/opt/local/bin/jq',
]

/** Keys Pi rewrites on its own; none of them belongs in the index. */
const BOOKKEEPING_KEYS = [
  'lastChangelogVersion',
  'extensionChangelogVersions',
  'radiusIntroShown',
]

const dryRun = process.argv.includes('--dry-run')
const jqOptionIndex = process.argv.indexOf('--jq')
const jqFromArgument =
  jqOptionIndex === -1 ? undefined : process.argv[jqOptionIndex + 1]

/** The clean command runs under git's own shell, so quote for sh, not cmd. */
function quoteForShell(value: string): string {
  if (!/[\s"'\\]/.test(value)) return value
  return `"${value.replaceAll('\\', '/')}"`
}

function cleanCommand(jq: string): string {
  const program = `del(${BOOKKEEPING_KEYS.map((key) => `.${key}`).join(', ')})`
  return `${quoteForShell(jq)} -b "${program}"`
}

function canRunJq(candidate: string): boolean {
  try {
    execFileSync(candidate, ['--version'], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

/** WinGet does not always add jq to PATH, so look in its package directory. */
function wingetCandidates(): string[] {
  const localAppData = process.env.LOCALAPPDATA
  if (!localAppData) return []
  const packages = path.join(localAppData, 'Microsoft', 'WinGet', 'Packages')
  if (!existsSync(packages)) return []
  const found: string[] = []
  for (const entry of readdirSync(packages)) {
    if (!entry.startsWith('jqlang.jq')) continue
    const packageDir = path.join(packages, entry)
    const direct = path.join(packageDir, 'jq.exe')
    if (existsSync(direct)) {
      found.push(direct)
      continue
    }
    // Some installs nest the executable one directory deeper.
    for (const inner of readdirSync(packageDir)) {
      const nested = path.join(packageDir, inner, 'jq.exe')
      if (existsSync(nested)) found.push(nested)
    }
  }
  return found
}

/**
 * Homebrew and MacPorts can keep jq outside PATH, so ask brew for its prefix
 * and fall back to the usual install locations.
 */
function brewCandidates(): string[] {
  try {
    const prefix = execFileSync('brew', ['--prefix', 'jq'], {
      encoding: 'utf8',
    }).trim()
    return [`${prefix}/bin/jq`]
  } catch {
    return []
  }
}

function findJqOutsidePath(): string[] {
  return [
    ...wingetCandidates(),
    ...brewCandidates(),
    ...JQ_PATH_FALLBACKS.filter((candidate) => existsSync(candidate)),
  ]
}

function resolveJq(): string | undefined {
  const candidates = [jqFromArgument, 'jq', ...findJqOutsidePath()]
  for (const candidate of candidates) {
    if (candidate && canRunJq(candidate)) return candidate
  }
  return undefined
}

function git(args: string[]): string {
  return execFileSync('git', args, {
    cwd: REPO_ROOT,
    encoding: 'utf8',
  }).trim()
}

function runGitConfig(name: string, value: string): void {
  if (dryRun) {
    console.log(`git config --local --replace-all ${name} '${value}'`)
    return
  }
  git(['config', '--local', '--replace-all', name, value])
}

function fail(message: string): never {
  console.error(`error: ${message}`)
  process.exit(1)
}

function assertGitattributesBinding(): void {
  const attributesPath = path.join(REPO_ROOT, '.gitattributes')
  const expected = `${SETTINGS_FILE} filter=${FILTER}`
  const attributes = existsSync(attributesPath)
    ? readFileSync(attributesPath, 'utf8')
    : ''
  if (!attributes.includes(expected)) {
    fail(`.gitattributes must contain "${expected}"`)
  }
}

function main(): void {
  assertGitattributesBinding()
  const jq = resolveJq()
  if (!jq) {
    fail(`no working jq found; ${JQ_HINT}`)
  }
  const filterSettings: Array<[string, string]> = [
    [`filter.${FILTER}.clean`, cleanCommand(jq)],
    [`filter.${FILTER}.smudge`, 'cat'],
    [`filter.${FILTER}.required`, 'true'],
  ]
  for (const [name, value] of filterSettings) {
    runGitConfig(name, value)
  }
  if (dryRun) {
    console.log(`git add --renormalize ${SETTINGS_FILE}`)
    console.log('dry run: nothing was written')
    return
  }
  git(['add', '--renormalize', SETTINGS_FILE])
  console.log(`registered the ${FILTER} filter via ${jq}`)
  console.log(`renormalized ${SETTINGS_FILE}`)
}

main()

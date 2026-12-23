import { constants } from 'node:fs'
import { copyFile, mkdir, readFile, readdir, rename, stat, unlink, utimes, writeFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { SUPPORT_DIR } from '../shared/protocol'

export const TITLE_BACKUP_DIR = join(SUPPORT_DIR, 'title-backups')

// Corral starts Claude with `--name <agent name>`. Claude Code then names every session that
// process creates, /clear included:
//   {"type":"agent-name","agentName":…}      in the transcript: the @name tag
//   {"type":"custom-title","customTitle":…}  in the transcript: the /resume title
//   <sessionId>/custom-title.json            sidecar /resume reads first; on /clear the title
//                                            is copied to the new session ("by":"carried")
// After many /clears every old session in /resume carries the same title, so none can be told
// apart. Once a session has ended, drop its titles: /resume then falls back to the session's
// own description, while agent-name (the tag) stays.

const BACKUP_KEEP_MS = 14 * 24 * 60 * 60 * 1000
/** a transcript written to this recently may still be in use */
export const QUIET_MS = 5 * 60 * 1000
/** bump to make the startup sweep look at every session again */
export const TITLE_SWEEP_VERSION = 2
const MARKER = '"type":"custom-title"'

interface TitleEntry {
  type?: string
  customTitle?: string
  agentName?: string
  by?: string
}

function parse(line: string): TitleEntry | null {
  try {
    const v = JSON.parse(line) as unknown
    return v && typeof v === 'object' ? (v as TitleEntry) : null
  } catch {
    return null
  }
}

async function backup(file: string, backupDir: string, name: string): Promise<void> {
  await mkdir(backupDir, { recursive: true })
  try {
    await copyFile(file, join(backupDir, name), constants.COPYFILE_EXCL)
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code !== 'EEXIST') throw e // an older backup is the true original
  }
}

export type StripResult = 'stripped' | 'none' | 'kept' | 'busy'

/**
 * Removes the /resume title of one ended session, if `--name` set it: transcript custom-title
 * entries whose title equals the session's agent name, and the custom-title.json sidecar when
 * its title was carried over by /clear or equals the agent name. A title the user set to
 * something else is left alone. The transcript keeps its modified time, so the session keeps
 * its place in /resume; originals are copied to backupDir first.
 */
export async function stripCustomTitle(path: string, backupDir: string, quietMs = 0): Promise<StripResult> {
  const before = await stat(path)
  if (Date.now() - before.mtimeMs < quietMs) return 'busy'
  const id = basename(path, '.jsonl')
  const sidecarPath = join(dirname(path), id, 'custom-title.json')
  let sidecar: TitleEntry | null = null
  try {
    sidecar = parse(await readFile(sidecarPath, 'utf8'))
  } catch {
    /* no sidecar */
  }
  const text = await readFile(path, 'utf8')
  if (!sidecar && !text.includes(MARKER)) return 'none'

  const lines = text.split('\n')
  const agentNames = new Set<string>()
  const titleLines: number[] = []
  const titles = new Set<string>()
  lines.forEach((line, i) => {
    // cheap substring checks first; only real top-level entries count, not message text
    if (line.includes('"type":"agent-name"')) {
      const e = parse(line)
      if (e?.type === 'agent-name' && typeof e.agentName === 'string') agentNames.add(e.agentName)
    } else if (line.includes(MARKER)) {
      const e = parse(line)
      if (e?.type === 'custom-title') {
        titleLines.push(i)
        titles.add(String(e.customTitle))
      }
    }
  })
  const stripLines = titleLines.length > 0 && [...titles].every((t) => agentNames.has(t))
  const dropSidecar =
    !!sidecar && (sidecar.by === 'carried' || agentNames.has(String(sidecar.customTitle)))
  if (!stripLines && !dropSidecar) return titleLines.length || sidecar ? 'kept' : 'none'

  // Abort if the session wrote to the file while we read it.
  const now = await stat(path)
  if (now.size !== before.size || now.mtimeMs !== before.mtimeMs) return 'busy'

  if (stripLines) {
    await backup(path, backupDir, basename(path))
    const drop = new Set(titleLines)
    const tmp = join(dirname(path), `.${basename(path)}.corral-tmp`)
    await writeFile(tmp, lines.filter((_, i) => !drop.has(i)).join('\n'), { mode: before.mode })
    await rename(tmp, path) // atomic replace
    await utimes(path, before.atime, before.mtime)
  }
  if (dropSidecar) {
    await backup(sidecarPath, backupDir, `${id}.custom-title.json`)
    await unlink(sidecarPath)
  }
  return 'stripped'
}

/** Deletes backups older than two weeks. */
export async function pruneBackups(backupDir: string): Promise<void> {
  let names: string[]
  try {
    names = await readdir(backupDir)
  } catch {
    return
  }
  for (const name of names) {
    const file = join(backupDir, name)
    try {
      if (Date.now() - (await stat(file)).mtimeMs > BACKUP_KEEP_MS) await unlink(file)
    } catch {
      /* gone already */
    }
  }
}

/** Session ids of Claude processes running now, from <configDir>/sessions/<pid>.json. */
async function liveSessionIds(configDir: string): Promise<Set<string>> {
  const ids = new Set<string>()
  let names: string[] = []
  try {
    names = await readdir(join(configDir, 'sessions'))
  } catch {
    return ids
  }
  for (const name of names.filter((n) => n.endsWith('.json'))) {
    try {
      const f = JSON.parse(await readFile(join(configDir, 'sessions', name), 'utf8')) as { sessionId?: string }
      if (f.sessionId) ids.add(f.sessionId)
    } catch {
      /* being rewritten */
    }
  }
  return ids
}

/**
 * One pass over the ended sessions of a Claude config dir (projects/<slug>/<id>.jsonl) changed
 * since `sinceMs`. Skips running sessions and any transcript written to in the last few minutes.
 */
export async function sweepConfigDir(configDir: string, backupDir: string, sinceMs = 0): Promise<number> {
  const live = await liveSessionIds(configDir)
  const root = join(configDir, 'projects')
  let projects: string[] = []
  try {
    projects = await readdir(root)
  } catch {
    return 0
  }
  let count = 0
  for (const project of projects) {
    let files: string[] = []
    try {
      files = await readdir(join(root, project))
    } catch {
      continue
    }
    for (const f of files) {
      if (!f.endsWith('.jsonl') || live.has(f.slice(0, -'.jsonl'.length))) continue
      const file = join(root, project, f)
      try {
        if ((await stat(file)).mtimeMs < sinceMs) continue
        if ((await stripCustomTitle(file, backupDir, QUIET_MS)) === 'stripped') count++
      } catch {
        /* unreadable; leave it */
      }
    }
  }
  return count
}

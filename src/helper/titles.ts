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
// apart. Once a newer session holds the title, drop it from the older one: /resume then shows
// that session's own description, while agent-name (the tag) stays. The newest session keeps
// its title, since Claude restores the name from it on --resume and carries it on /clear.

const BACKUP_KEEP_MS = 14 * 24 * 60 * 60 * 1000
/** a transcript written to this recently may still be in use */
export const QUIET_MS = 5 * 60 * 1000
/** bump to make the startup sweep look at every session again */
export const TITLE_SWEEP_VERSION = 3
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

/** The /resume title a session has now: its sidecar, else its last custom-title entry. */
export async function readTitle(path: string): Promise<string | null> {
  try {
    const side = parse(await readFile(join(dirname(path), basename(path, '.jsonl'), 'custom-title.json'), 'utf8'))
    if (typeof side?.customTitle === 'string') return side.customTitle
  } catch {
    /* no sidecar */
  }
  let text: string
  try {
    text = await readFile(path, 'utf8')
  } catch {
    return null
  }
  let title: string | null = null
  for (const line of text.split('\n')) {
    if (!line.includes(MARKER)) continue
    const e = parse(line)
    if (e?.type === 'custom-title' && typeof e.customTitle === 'string') title = e.customTitle
  }
  return title
}

/**
 * Claude carries a session's title to the next one on /clear, and restores the agent name from
 * it on --resume, so only a title that a newer session already holds may go. Strips `prev`
 * once `next` has the same title; returns whether it did.
 */
export async function stripIfSuperseded(prev: string, next: string, backupDir: string): Promise<boolean> {
  const [a, b] = await Promise.all([readTitle(prev), readTitle(next)])
  if (!a || a !== b) return false
  return (await stripCustomTitle(prev, backupDir)) === 'stripped'
}

/** Titles Corral removed earlier, from the backups: session id -> title. */
async function backedUpTitles(backupDir: string): Promise<Map<string, string>> {
  const out = new Map<string, string>()
  let names: string[] = []
  try {
    names = await readdir(backupDir)
  } catch {
    return out
  }
  for (const name of names) {
    const file = join(backupDir, name)
    if (name.endsWith('.custom-title.json')) {
      try {
        const e = parse(await readFile(file, 'utf8'))
        if (typeof e?.customTitle === 'string') out.set(name.slice(0, -'.custom-title.json'.length), e.customTitle)
      } catch {
        /* unreadable */
      }
    } else if (name.endsWith('.jsonl')) {
      const id = name.slice(0, -'.jsonl'.length)
      if (out.has(id)) continue // the sidecar wins, as in /resume
      const title = await readTitle(file)
      if (title) out.set(id, title)
    }
  }
  return out
}

/**
 * One pass over a Claude config dir (projects/<slug>/<id>.jsonl). Per project and title, the
 * newest session keeps the title (a running one counts as newest) and older ones lose it.
 * A newest session whose title Corral removed before, running or not, gets it back as a
 * sidecar. Older running sessions and transcripts written to in the last few minutes are not
 * stripped.
 */
export async function sweepConfigDir(configDir: string, backupDir: string): Promise<{ stripped: number; restored: number }> {
  const live = await liveSessionIds(configDir)
  const removed = await backedUpTitles(backupDir)
  const root = join(configDir, 'projects')
  const result = { stripped: 0, restored: 0 }
  let projects: string[] = []
  try {
    projects = await readdir(root)
  } catch {
    return result
  }
  for (const project of projects) {
    let files: string[] = []
    try {
      files = (await readdir(join(root, project))).filter((f) => f.endsWith('.jsonl'))
    } catch {
      continue
    }
    // title -> sessions that hold it now or held it before Corral removed it
    const groups = new Map<string, { file: string; id: string; mtime: number; live: boolean; has: boolean }[]>()
    for (const f of files) {
      const id = f.slice(0, -'.jsonl'.length)
      const file = join(root, project, f)
      try {
        const now = await readTitle(file)
        const title = now ?? removed.get(id)
        if (!title) continue
        const list = groups.get(title) ?? []
        list.push({ file, id, mtime: (await stat(file)).mtimeMs, live: live.has(id), has: !!now })
        groups.set(title, list)
      } catch {
        /* unreadable; leave it */
      }
    }
    for (const [title, list] of groups) {
      list.sort((x, y) => Number(y.live) - Number(x.live) || y.mtime - x.mtime)
      const [keeper, ...older] = list
      if (!keeper.has && removed.get(keeper.id) === title) {
        try {
          const dir = join(root, project, keeper.id)
          await mkdir(dir, { recursive: true })
          await writeFile(join(dir, 'custom-title.json'), JSON.stringify({ customTitle: title }), { flag: 'wx' })
          result.restored++
        } catch {
          /* a sidecar appeared meanwhile */
        }
      }
      if ((await readTitle(keeper.file)) !== title) continue
      for (const s of older) {
        if (s.live || !s.has) continue
        try {
          if ((await stripCustomTitle(s.file, backupDir, QUIET_MS)) === 'stripped') result.stripped++
        } catch {
          /* unreadable; leave it */
        }
      }
    }
  }
  return result
}

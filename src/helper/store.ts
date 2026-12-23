import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { STORE_PATH, SUPPORT_DIR } from '../shared/protocol'
import { DEFAULT_TERMINAL_PROFILE } from '../shared/terminalProfiles'
import type { Account, AgentAppearance, Workspace } from '../shared/types'

export interface StoreData {
  accounts: Account[]
  workspaces: Workspace[]
  /** display-name overrides keyed by agent session id (else agent id) */
  renames: Record<string, string>
  archived: string[]
  /** icon/colour choices keyed like renames (session id, else agent id) */
  appearances: Record<string, AgentAppearance>
  /** sessions changed before this time were already swept for --name titles (titles.ts) */
  titlesSweptAt?: number
  /** TITLE_SWEEP_VERSION of that sweep; a newer version sweeps everything again */
  titlesSweepVersion?: number
  settings: {
    hideDock: boolean
    editor: string // app name passed to `open -a`
    paletteShortcut: string
    /** TerminalProfile id for embedded terminals */
    terminalProfile: string
  }
}

const home = homedir()

export const DEFAULT_ACCOUNTS: Account[] = [
  { id: 'claudeo', kind: 'claude', label: 'claudeo', configDir: join(home, '.claudeo') },
  { id: 'claudep', kind: 'claude', label: 'claudep', configDir: join(home, '.claudep') },
  { id: 'codex', kind: 'codex', label: 'codex', configDir: join(home, '.codex') }
]

function defaults(): StoreData {
  return {
    accounts: DEFAULT_ACCOUNTS,
    workspaces: [],
    renames: {},
    archived: [],
    appearances: {},
    settings: {
      hideDock: false,
      editor: 'Visual Studio Code',
      paletteShortcut: 'Alt+Space',
      terminalProfile: DEFAULT_TERMINAL_PROFILE
    }
  }
}

export class Store {
  data: StoreData

  constructor() {
    mkdirSync(SUPPORT_DIR, { recursive: true })
    try {
      // shellDefs/hiddenShells: left over from the removed Shells feature
      const { shellDefs: _d, hiddenShells: _h, ...saved } = JSON.parse(readFileSync(STORE_PATH, 'utf8')) as Partial<StoreData> & {
        shellDefs?: unknown
        hiddenShells?: unknown
      }
      const base = defaults()
      // settings merge per key so fields added later get their defaults in older stores
      this.data = { ...base, ...saved, settings: { ...base.settings, ...saved.settings } }
    } catch {
      this.data = defaults()
    }
  }

  save(): void {
    const tmp = STORE_PATH + '.tmp'
    writeFileSync(tmp, JSON.stringify(this.data, null, 2))
    renameSync(tmp, STORE_PATH) // atomic replace
  }

  account(id: string | null | undefined): Account | undefined {
    return this.data.accounts.find((a) => a.id === id)
  }
}

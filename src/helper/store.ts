import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { STORE_PATH, SUPPORT_DIR } from '../shared/protocol'
import type { Account, AgentAppearance, ShellDefinition, Workspace } from '../shared/types'

export interface StoreData {
  accounts: Account[]
  workspaces: Workspace[]
  shellDefs: ShellDefinition[]
  /** display-name overrides keyed by agent session id or shell key */
  renames: Record<string, string>
  archived: string[]
  /** icon/colour choices keyed like renames (session id, else agent id) */
  appearances: Record<string, AgentAppearance>
  /** shell ids (compose:<project>, detected:...) hidden from the list; unhide in Settings */
  hiddenShells: string[]
  settings: {
    hideDock: boolean
    editor: string // app name passed to `open -a`
    paletteShortcut: string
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
    shellDefs: [],
    renames: {},
    archived: [],
    appearances: {},
    hiddenShells: [],
    settings: { hideDock: false, editor: 'Visual Studio Code', paletteShortcut: 'Alt+Space' }
  }
}

export class Store {
  data: StoreData

  constructor() {
    mkdirSync(SUPPORT_DIR, { recursive: true })
    try {
      this.data = { ...defaults(), ...JSON.parse(readFileSync(STORE_PATH, 'utf8')) }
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

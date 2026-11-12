// In dev, Corral runs inside node_modules/electron/dist/Electron.app, so macOS shows it as
// "Electron" with Electron's icon in the Dock, menu bar and Cmd+Tab: easy to mistake for another
// Electron app and quit. Turn that bundle into Corral.app with Corral's icon.
// The Dock label comes from the bundle's folder name, so the folder itself is renamed and
// node_modules/electron/path.txt (what `require('electron')` resolves) is pointed at it.
// Idempotent; runs on postinstall and before `npm run dev`. Reinstalling electron restores
// Electron.app, and postinstall rebrands it again.
import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

if (process.platform !== 'darwin') process.exit(0)

const NAME = 'Corral'
const root = join(import.meta.dirname, '..')
const pkg = join(root, 'node_modules', 'electron')
const dist = join(pkg, 'dist')
const original = join(dist, 'Electron.app')
const branded = join(dist, `${NAME}.app`)
const pathTxt = join(pkg, 'path.txt')
const icon = join(root, 'resources', 'icon.icns')

if (!existsSync(pathTxt)) process.exit(0)

let changed = false

// A fresh electron install brings back Electron.app; it wins over a stale Corral.app.
if (existsSync(original)) {
  if (existsSync(branded)) rmSync(branded, { recursive: true, force: true })
  renameSync(original, branded)
  changed = true
}
if (!existsSync(branded)) process.exit(0)

const exe = `${NAME}.app/Contents/MacOS/Electron`
if (readFileSync(pathTxt, 'utf8').trim() !== exe) {
  writeFileSync(pathTxt, exe)
  changed = true
}

const plist = join(branded, 'Contents', 'Info.plist')
const buddy = (cmd) => execFileSync('/usr/libexec/PlistBuddy', ['-c', cmd, plist], { encoding: 'utf8' }).trim()
const get = (key) => {
  try {
    return buddy(`Print :${key}`)
  } catch {
    return undefined
  }
}
for (const key of ['CFBundleName', 'CFBundleDisplayName']) {
  const current = get(key)
  if (current === NAME) continue
  buddy(current === undefined ? `Add :${key} string ${NAME}` : `Set :${key} ${NAME}`)
  changed = true
}

if (existsSync(icon)) {
  const target = join(branded, 'Contents', 'Resources', get('CFBundleIconFile') || 'electron.icns')
  if (!existsSync(target) || !readFileSync(target).equals(readFileSync(icon))) {
    copyFileSync(icon, target)
    changed = true
  }
}

if (changed) {
  // Dock and Cmd+Tab cache names and icons in LaunchServices; make it re-read the bundle.
  const lsregister =
    '/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister'
  try {
    execFileSync('/usr/bin/touch', [branded])
    execFileSync(lsregister, ['-f', branded])
  } catch {
    /* cosmetic only */
  }
  console.log(`dev Electron bundle branded as ${NAME}.app`)
}

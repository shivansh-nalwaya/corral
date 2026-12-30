// Menu bar status: logo, running count, waiting count. Drawn rather than set as title text,
// because symbol characters come from fallback fonts with uneven widths and baselines.
// The main process marks it as a template image, so macOS colours it for the menu bar.

/** SVG path data on a 24-unit grid, like the icons in components/ui.tsx. */
interface Glyph {
  size: number
  left: number // first and last inked unit, so that gaps are measured from what is seen
  right: number
  stroke?: string
  fill?: string
}

/** The app icon: a round fence with its gate at the bottom, three agents inside.
 * One dot above two: the other way round it reads as a face at this size. */
const LOGO: Glyph = {
  size: 17,
  left: 1,
  right: 23,
  stroke: 'M7.5 20.9A10 10 0 1 1 16.5 20.9',
  fill: 'M9.6 7.8a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0-4.8 0M6 14a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0-4.8 0M13.2 14a2.4 2.4 0 1 0 4.8 0a2.4 2.4 0 1 0-4.8 0'
}
const BOLT: Glyph = { size: 15, left: 4, right: 19, stroke: 'M13 3 5 14h6l-1 7 8-11h-6z', fill: 'M13 3 5 14h6l-1 7 8-11h-6z' }
/** Speech bubble: waiting for the user's reply. */
const BUBBLE: Glyph = {
  size: 15,
  left: 2,
  right: 22,
  stroke: 'M6 4h12a3 3 0 0 1 3 3v7a3 3 0 0 1-3 3h-6l-5 4v-4H6a3 3 0 0 1-3-3V7a3 3 0 0 1 3-3z'
}

const HEIGHT = 18
const GROUP_GAP = 9 // between logo, running and waiting
const ICON_GAP = 3 // between an icon and its number
const FONT = '500 13px "Geist Variable", system-ui, sans-serif'

const widthOf = (g: Glyph) => ((g.right - g.left) * g.size) / 24

function draw(running: number, waiting: number, scale: number): string {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')!
  const groups = [
    { glyph: BOLT, label: String(running) },
    { glyph: BUBBLE, label: String(waiting) }
  ]
  ctx.font = FONT
  const labelWidth = (label: string) => ctx.measureText(label).width
  const width = Math.ceil(
    groups.reduce((sum, g) => sum + GROUP_GAP + widthOf(g.glyph) + ICON_GAP + labelWidth(g.label), widthOf(LOGO))
  )

  canvas.width = width * scale
  canvas.height = HEIGHT * scale
  ctx.scale(scale, scale) // resizing the canvas reset its state, font included
  ctx.font = FONT
  const digit = ctx.measureText('0')
  const baseline = (HEIGHT + digit.actualBoundingBoxAscent - digit.actualBoundingBoxDescent) / 2

  let x = 0
  const icon = (g: Glyph) => {
    const unit = g.size / 24
    ctx.save()
    ctx.translate(x - g.left * unit, (HEIGHT - g.size) / 2)
    ctx.scale(unit, unit)
    ctx.lineWidth = 2
    ctx.lineCap = ctx.lineJoin = 'round'
    if (g.fill) ctx.fill(new Path2D(g.fill))
    if (g.stroke) ctx.stroke(new Path2D(g.stroke))
    ctx.restore()
    x += widthOf(g)
  }

  icon(LOGO)
  for (const { glyph, label } of groups) {
    x += GROUP_GAP
    icon(glyph)
    x += ICON_GAP
    ctx.fillText(label, x, baseline)
    x += labelWidth(label)
  }
  return canvas.toDataURL('image/png')
}

/** One PNG per display scale: 1x for ordinary monitors, 2x for Retina. */
export async function trayImages(running: number, waiting: number): Promise<{ x1: string; x2: string }> {
  await document.fonts.load(FONT)
  return { x1: draw(running, waiting, 1), x2: draw(running, waiting, 2) }
}

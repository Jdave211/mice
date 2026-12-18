/**
 * Pixel-art mouse rendered in the interactive Mice startup banner. The same
 * grid defines the brand mark: transparent cells are spaces, and ANSI 24-bit
 * half-blocks pack two pixel rows into one terminal line.
 * @module @deepseek-ai/dsh-local-tui/mouse-art
 */

/** One RGB color in the mouse pixel palette. */
export type MouseColor = readonly [red: number, green: number, blue: number]

/** Pixel grid for the Mice mark, one character per pixel, `.` transparent. */
export const MOUSE_LOGO_ROWS: readonly string[] = [
  '........KK.......KKKKK..........',
  '.......KKBKK....KKBBDKK.........',
  '.......KBBKK...KDBBBBDK.........',
  '......KDPBDK...DBLPPPLD.........',
  '......KPPBDK..KDLPPPPLD.........',
  '......KPPBBD..DLPPPPPLD.........',
  '......KPPBBD.KDLPPPPPLK.........',
  '......KDPBBD.KLPPPPPPDK.........',
  '.......KPBDKKKLPPPPBDKK.........',
  '.......KKBDKDBLPPPBBKK..........',
  '.......DBBBDDLPLBBKKK...........',
  '......DBDDBBBBBKKKK.............',
  '..K..DBDWKDBDKKDDDDKK...........',
  '....KBBKDKKBBBDDDDDDDK..........',
  '...KDBBDKKDBBBDDBBBDDDK.........',
  '..KKDPPBBBBBBDDBBBBBDDK.........',
  'KD..KDHHHHBBDDBBBBBBBDK.........',
  '.....KKKKHHPDBBBBBBBDDK.....KKK.',
  '.........KKHPBBLPLBDDDLD...KDBBK',
  '.......KKKHKDBBDPLBDDKKLDKKDBBBK',
  '......KDHHLKDDKKLPLBDK..LHPLDDKK',
  '......KBDLKKK..KDDLL.....KKKKKK.',
  '..............KBBLBD............',
  '..............KKKKK.............',
]

/** Symbol-to-color table for {@link MOUSE_LOGO_ROWS}. */
export const MOUSE_LOGO_COLORS: Readonly<Record<string, MouseColor>> = {
  K: [34, 21, 16],
  D: [97, 65, 45],
  B: [144, 98, 67],
  L: [172, 123, 83],
  P: [218, 152, 100],
  H: [231, 179, 126],
  W: [244, 240, 234],
}

/** Width of the rendered mouse mark in terminal columns. */
export const MOUSE_LOGO_WIDTH = MOUSE_LOGO_ROWS.reduce((width, row) => Math.max(width, row.length), 0)

function pixelAt(row: number, column: number): MouseColor | undefined {
  if (row < 0 || row >= MOUSE_LOGO_ROWS.length) return undefined
  const symbol = MOUSE_LOGO_ROWS[row]?.[column]
  if (symbol === undefined || symbol === '.') return undefined
  return MOUSE_LOGO_COLORS[symbol]
}

function colorCell(top: MouseColor | undefined, bottom: MouseColor | undefined): string {
  if (top === undefined && bottom === undefined) return ' '
  if (top !== undefined && bottom !== undefined) {
    return `\x1b[38;2;${top[0]};${top[1]};${top[2]};48;2;${bottom[0]};${bottom[1]};${bottom[2]}m▀`
  }
  if (top !== undefined) return `\x1b[49;38;2;${top[0]};${top[1]};${top[2]}m▀`
  const solid = bottom as MouseColor
  return `\x1b[49;38;2;${solid[0]};${solid[1]};${solid[2]}m▄`
}

function plainCell(top: MouseColor | undefined, bottom: MouseColor | undefined): string {
  if (top === undefined && bottom === undefined) return ' '
  if (top !== undefined && bottom !== undefined) return '█'
  if (top !== undefined) return '▀'
  return '▄'
}

/**
 * Render the pixel mouse as terminal lines.
 * @param color - whether to emit 24-bit ANSI color escapes.
 * @returns half-block lines, one per pixel-row pair.
 */
export function renderMouseArt(color: boolean): string[] {
  const lines: string[] = []
  for (let row = 0; row < MOUSE_LOGO_ROWS.length; row += 2) {
    let line = ''
    for (let column = 0; column < MOUSE_LOGO_WIDTH; column += 1) {
      const top = pixelAt(row, column)
      const bottom = pixelAt(row + 1, column)
      line += color ? colorCell(top, bottom) : plainCell(top, bottom)
    }
    lines.push(color ? `${line}\x1b[0m` : line)
  }
  return lines
}

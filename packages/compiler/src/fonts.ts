import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { basename, extname, join } from 'node:path'
import type { FontFamily, OutputFile } from '@getcortexlabs/mavis-compiler-ir'

interface Face {
  names: Set<string>
  weight: number
  bytes: Buffer
  extension: string
  asset?: OutputFile
}

/** The sfnt table directory is shared by TrueType and OpenType. Read only the names and weight. */
function face(file: string, bytes: Buffer): Face | undefined {
  if (bytes.length < 12 || ![0x00010000, 0x4f54544f, 0x74727565].includes(bytes.readUInt32BE(0)))
    return
  const tables = new Map<string, Buffer>()
  const count = bytes.readUInt16BE(4)
  if (12 + count * 16 > bytes.length) return
  for (let i = 0; i < count; i++) {
    const at = 12 + i * 16
    const offset = bytes.readUInt32BE(at + 8)
    const end = offset + bytes.readUInt32BE(at + 12)
    if (end > bytes.length) return
    tables.set(bytes.toString('ascii', at, at + 4), bytes.subarray(offset, end))
  }
  const table = tables.get('name')
  if (!table || table.length < 6 || !tables.has('cmap') || !tables.has('head')) return
  const records = table.readUInt16BE(2)
  const storage = table.readUInt16BE(4)
  if (6 + records * 12 > storage || storage >= table.length) return
  const names = new Set<string>()
  for (let i = 0; i < records; i++) {
    const at = 6 + i * 12
    const platform = table.readUInt16BE(at)
    // Family, full name, PostScript name and typographic family.
    if (![1, 4, 6, 16].includes(table.readUInt16BE(at + 6))) continue
    const length = table.readUInt16BE(at + 8)
    const start = storage + table.readUInt16BE(at + 10)
    if (!length || start + length > table.length) continue
    if ((platform === 0 || platform === 3) && length % 2 === 0)
      names.add(
        Buffer.from(table.subarray(start, start + length))
          .swap16()
          .toString('utf16le')
          .toLowerCase(),
      )
    else if (platform === 1)
      names.add(table.toString('latin1', start, start + length).toLowerCase())
  }
  if (!names.size) return
  const extension = extname(file).toLowerCase()
  names.add(file.slice(0, -extension.length).toLowerCase())
  names.add(file.toLowerCase())
  const os = tables.get('OS/2')
  return { names, extension, bytes, weight: os && os.length >= 6 ? os.readUInt16BE(4) : 400 }
}

const asset = (bytes: Buffer, extension: string): OutputFile => ({
  path: 'mv_' + createHash('sha256').update(bytes).digest('hex') + extension,
  contents: bytes.toString('base64'),
  encoding: 'base64',
})

/** The font of a package, which the frontend that reads the package names by its file. */
export function fontFile(path: string, written: string): OutputFile | { message: string } {
  try {
    const bytes = readFileSync(path)
    const read = face(basename(path), bytes)
    return read
      ? asset(bytes, read.extension)
      : { message: `${written} is not a TrueType or OpenType font` }
  } catch (error) {
    return { message: `Cannot read the font ${written}: ${String(error)}` }
  }
}

/** Look up names only inside the font directory. Never turn CSS into a filesystem path. */
export function bundledFonts(root: string) {
  let faces: Face[] | undefined
  function read() {
    const dir = join(root, 'fonts')
    if (!existsSync(dir)) return []
    return readdirSync(dir, { withFileTypes: true })
      .filter((f) => f.isFile() && /\.(ttf|otf)$/i.test(f.name))
      .sort((a, b) => a.name.localeCompare(b.name))
      .flatMap((f) => face(f.name, readFileSync(join(dir, f.name))) ?? [])
  }
  return ({ families }: FontFamily, weight: number): OutputFile | { message: string } => {
    try {
      faces ??= read()
      for (const family of families) {
        const found = faces
          .filter((f) => f.names.has(family.toLowerCase()))
          .sort((a, b) => Math.abs(a.weight - weight) - Math.abs(b.weight - weight))[0]
        if (!found) continue
        const { bytes, extension } = found
        return (found.asset ??= asset(bytes, extension))
      }
      return {
        message: `No matching font for ${families.join(', ')}. Add a valid .ttf or .otf file to the app's fonts folder`,
      }
    } catch (error) {
      return { message: `Cannot read the fonts folder: ${String(error)}` }
    }
  }
}

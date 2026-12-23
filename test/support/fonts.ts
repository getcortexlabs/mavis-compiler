/** A small sfnt directory, for looking a font up by its name and packaging it without vendoring one. */
export function fontDirectory(name: string, weight: number): Buffer {
  const text = Buffer.from(name, 'utf16le').swap16()
  const bytes = Buffer.alloc(100 + text.length)
  bytes.write('OTTO')
  bytes.writeUInt16BE(4, 4)
  for (const [i, tag] of ['cmap', 'head', 'OS/2', 'name'].entries()) {
    const at = 12 + 16 * i
    bytes.write(tag, at)
    bytes.writeUInt32BE(i === 3 ? 82 : 76, at + 8)
    bytes.writeUInt32BE(i === 3 ? 18 + text.length : 6, at + 12)
  }
  bytes.writeUInt16BE(weight, 80)
  bytes.writeUInt16BE(1, 84)
  bytes.writeUInt16BE(18, 86)
  bytes.writeUInt16BE(3, 88)
  bytes.writeUInt16BE(1, 94)
  bytes.writeUInt16BE(text.length, 96)
  text.copy(bytes, 100)
  return bytes
}

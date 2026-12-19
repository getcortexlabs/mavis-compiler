import type { Position, Span } from '@getcortexlabs/mavis-compiler-ir'

export interface Range {
  start: number
  end: number
}

/** A file as its author wrote it, named as spans name it. */
export class AuthoredFile {
  private readonly lineStarts = [0]

  constructor(
    readonly path: string,
    readonly text: string,
  ) {
    for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) {
      this.lineStarts.push(at + 1)
    }
  }

  span(start: number, end: number): Span {
    return { file: this.path, start: this.position(start), end: this.position(end) }
  }

  private position(offset: number): Position {
    const line = this.lineStarts.findLastIndex((start) => start <= offset)
    return { line: line + 1, column: offset - this.lineStarts[line]! + 1 }
  }
}

interface Segment {
  generated: number
  authored: number
  length: number
}

/** Where the text of a generated module was copied from. */
export class Origin {
  constructor(
    private readonly file: AuthoredFile,
    private readonly segments: readonly Segment[],
  ) {}

  locate(generated: Range): Span | undefined {
    const segment = this.segments.find(
      (segment) =>
        segment.generated <= generated.start &&
        generated.start <= segment.generated + segment.length,
    )
    if (!segment) return undefined
    const shift = segment.authored - segment.generated
    const last = segment.generated + segment.length
    return this.file.span(generated.start + shift, Math.min(generated.end, last) + shift)
  }
}

export class MappedText {
  private text = ''
  private readonly segments: Segment[] = []

  constructor(private readonly file: AuthoredFile) {}

  add(glue: string): this {
    this.text += glue
    return this
  }

  copy(authored: Range): Range {
    const start = this.text.length
    this.segments.push({
      generated: start,
      authored: authored.start,
      length: authored.end - authored.start,
    })
    this.text += this.file.text.slice(authored.start, authored.end)
    return { start, end: this.text.length }
  }

  finish(): { text: string; origin: Origin } {
    return { text: this.text, origin: new Origin(this.file, this.segments) }
  }
}

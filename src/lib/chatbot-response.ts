import 'server-only'

const SHORTENED_NOTE = ' (reply shortened)'

const COMMON_ABBREVIATIONS = new Set([
  'e.g.',
  'i.e.',
  'etc.',
  'vs.',
  'mr.',
  'mrs.',
  'ms.',
  'dr.',
  'jr.',
  'sr.',
  'inc.',
  'ltd.',
  'approx.',
  'u.s.',
  'u.k.',
])

/**
 * When the model hits the token cap (`finish_reason === 'length'`), avoid
 * showing a mid-sentence cut-off: keep through the last complete sentence
 * and append a short note. Always convert markdown tables to bullet lists.
 */
export function finalizeAssistantContent(
  content: string,
  finishReason: string | null | undefined
): string {
  let trimmed = content.trim()
  if (!trimmed) {
    return trimmed
  }

  trimmed = convertMarkdownTablesToBullets(trimmed)

  if (finishReason !== 'length') {
    return trimmed
  }

  const sentenceEnd = findLastSentenceEnd(trimmed)
  if (sentenceEnd > 0) {
    return trimmed.slice(0, sentenceEnd + 1).trimEnd() + SHORTENED_NOTE
  }

  return trimmed + SHORTENED_NOTE
}

/**
 * Convert GFM-style markdown tables into bullet lists.
 * Header and separator rows are dropped; each data row becomes one bullet
 * with cells joined by " — ".
 */
export function convertMarkdownTablesToBullets(text: string): string {
  const lines = text.split('\n')
  const out: string[] = []
  let i = 0

  while (i < lines.length) {
    if (!isTableRow(lines[i]!)) {
      out.push(lines[i]!)
      i += 1
      continue
    }

    const tableLines: string[] = []
    while (i < lines.length && isTableRow(lines[i]!)) {
      tableLines.push(lines[i]!)
      i += 1
    }

    const dataRows = tableLines.filter((line) => !isSeparatorRow(line))
    // Drop the header row when a separator follows it in the original table.
    const hasSeparator = tableLines.some(isSeparatorRow)
    const rows = hasSeparator && dataRows.length > 0 ? dataRows.slice(1) : dataRows

    for (const row of rows) {
      const cells = splitTableCells(row)
      if (cells.length === 0) continue
      out.push(`- ${cells.join(' — ')}`)
    }
  }

  return out.join('\n').replace(/\n{3,}/g, '\n\n').trim()
}

function isTableRow(line: string): boolean {
  const trimmed = line.trim()
  if (!trimmed.includes('|')) return false
  // Require a pipe that is not only wrapping empty content oddly.
  return /^\|?.+\|.+\|?$/.test(trimmed) || (trimmed.startsWith('|') && trimmed.endsWith('|'))
}

function isSeparatorRow(line: string): boolean {
  const cells = splitTableCells(line)
  if (cells.length === 0) return false
  return cells.every((cell) => /^:?-{3,}:?$/.test(cell))
}

function splitTableCells(line: string): string[] {
  let trimmed = line.trim()
  if (trimmed.startsWith('|')) trimmed = trimmed.slice(1)
  if (trimmed.endsWith('|')) trimmed = trimmed.slice(0, -1)
  return trimmed.split('|').map((c) => c.trim())
}

/**
 * Last `.` / `!` / `?` that ends a sentence: must be followed by whitespace
 * or the end of the text. Skips common abbreviations (e.g., i.e.).
 * Dots inside tokens like "Next.js" are ignored because they are not
 * followed by whitespace.
 */
export function findLastSentenceEnd(text: string): number {
  for (let i = text.length - 1; i >= 0; i--) {
    const ch = text[i]
    if (ch !== '.' && ch !== '!' && ch !== '?') continue

    const next = text[i + 1]
    if (next !== undefined && !/\s/.test(next)) continue

    if (ch === '.' && isCommonAbbreviationAt(text, i)) continue

    return i
  }
  return -1
}

function isCommonAbbreviationAt(text: string, dotIndex: number): boolean {
  let start = dotIndex
  while (start > 0 && /[A-Za-z.]/.test(text[start - 1]!)) {
    start -= 1
  }
  const token = text.slice(start, dotIndex + 1).toLowerCase()
  if (!COMMON_ABBREVIATIONS.has(token)) {
    return false
  }

  // "etc." at the real end of the text, before a newline, or before a
  // capitalised new sentence, is a sentence end — not a mid-clause abbreviation.
  if (token === 'etc.') {
    const after = text.slice(dotIndex + 1)
    if (after.trim() === '') {
      return false
    }
    if (/^\s*\n/.test(after)) {
      return false
    }
    if (/^\s+[A-Z]/.test(after)) {
      return false
    }
  }

  return true
}

/**
 * Prefer message.content only. Reasoning (when include_reasoning is true)
 * lives on message.reasoning and must never be shown to the user.
 */
export function extractAssistantText(message: {
  content?: string | null
  reasoning?: string | null
}): string {
  return typeof message.content === 'string' ? message.content : ''
}

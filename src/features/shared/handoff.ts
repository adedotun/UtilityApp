import { fileExtension } from '../../lib/files'
import { TOOLS, type ToolDef } from '../tools/registry'

/**
 * Carrying a result into another tool ("continue with this file").
 *
 * The handoff lives only in memory, in this tab: nothing about the file —
 * not even its name — is written to storage, matching the app's rule that
 * file contents and names are never persisted. A page refresh drops it.
 */

export interface PendingHandoff {
  slug: string
  file: File
  fromName: string
}

let pending: PendingHandoff | null = null

export function setHandoff(slug: string, file: File, fromName: string): void {
  pending = { slug, file, fromName }
}

/** Returns and clears the pending file when it is addressed to this tool. */
export function takeHandoff(slug: string): PendingHandoff | null {
  if (!pending || pending.slug !== slug) return null
  const taken = pending
  pending = null
  return taken
}

/**
 * Type matching with the same rules as validateFile in lib/files (exact
 * MIME types, per-type wildcards, extension entries, and the match-all
 * entry), without its size checks — compatibility is about format, and
 * addFiles re-validates the file fully when the target tool receives it.
 */
export function acceptsFile(accept: string[], file: { name: string; type: string }): boolean {
  const ext = fileExtension(file.name)
  return accept.some((a) => {
    if (a === '*/*') return true
    if (a.startsWith('.')) return ext === a.toLowerCase()
    if (a.endsWith('/*')) return file.type.startsWith(a.slice(0, -1))
    return file.type === a
  })
}

/**
 * Tools that cannot receive a handoff: their pages are custom and do not
 * run the shared workspace that picks the file up, so sending a user there
 * would land them on an empty tool.
 */
const CANNOT_RECEIVE: ReadonlySet<string> = new Set(['view-word', 'word-to-pdf'])

/**
 * The follow-ups people reach for most, in any tool: when compatible with
 * the output they sort ahead of the rest, so the visible chips are the
 * useful ones rather than whichever category happens to sit first in the
 * registry.
 */
const PREFERRED: readonly string[] = [
  'merge-pdf',
  'split-pdf',
  'compress-pdf',
  'password-protect',
  'sign-pdf',
  'pdf-to-images',
  'rotate-pdf',
  'edit-metadata',
  'zip-files',
]

/**
 * Every tool that can take this output as its input — preferred follow-ups
 * first, then registry order — excluding the tool that produced it and
 * tools that cannot receive.
 */
export function compatibleTools(currentSlug: string, file: { name: string; type: string }): ToolDef[] {
  const rank = (slug: string) => {
    const i = PREFERRED.indexOf(slug)
    return i === -1 ? PREFERRED.length : i
  }
  return TOOLS.filter((t) => t.slug !== currentSlug && !CANNOT_RECEIVE.has(t.slug) && acceptsFile(t.accept, file))
    .sort((a, b) => rank(a.slug) - rank(b.slug))
}

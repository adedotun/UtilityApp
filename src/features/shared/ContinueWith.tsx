import { useState } from 'react'
import { ArrowRight } from '@phosphor-icons/react'
import { useNavigate } from 'react-router-dom'
import { compatibleTools, setHandoff } from './handoff'

const SHOWN_FIRST = 8

interface Props {
  /** The finished output, under the name the user would download it with. */
  output: { name: string; blob: Blob }
  currentSlug: string
  currentName: string
}

/**
 * "Continue with this file": one tap carries a result into another tool as
 * its input — no download and re-upload in between. The list is every
 * tool whose accepted formats match the output; the first few show as
 * chips and the rest sit behind a show-all toggle.
 */
export default function ContinueWith({ output, currentSlug, currentName }: Props) {
  const navigate = useNavigate()
  const [expanded, setExpanded] = useState(false)
  const targets = compatibleTools(currentSlug, { name: output.name, type: output.blob.type })
  if (targets.length === 0) return null
  const shown = expanded ? targets : targets.slice(0, SHOWN_FIRST)

  const go = (slug: string) => {
    setHandoff(slug, new File([output.blob], output.name, { type: output.blob.type }), currentName)
    navigate(`/tools/${slug}`)
  }

  return (
    <div className="flex flex-col gap-2 border-t border-[var(--color-line)] pt-4 dark:border-[var(--color-dark-line)]">
      <p className="button-sm">Continue with this file</p>
      <div className="flex flex-wrap gap-2">
        {shown.map((t) => (
          <button
            key={t.slug}
            type="button"
            onClick={() => go(t.slug)}
            className="button-sm inline-flex items-center gap-1.5 rounded-lg bg-[var(--color-surface-raised)] px-2.5 py-2 outline-none transition-all duration-300 hover:text-[var(--color-accent)] focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] active:scale-[0.98] dark:bg-[var(--color-dark-panel)]"
          >
            {t.name} <ArrowRight size={13} aria-hidden />
          </button>
        ))}
        {targets.length > SHOWN_FIRST ? (
          <button
            type="button"
            onClick={() => setExpanded((v) => !v)}
            aria-expanded={expanded}
            className="button-sm rounded-lg px-2.5 py-2 text-[var(--color-accent)] outline-none transition-all duration-300 focus-visible:ring-2 focus-visible:ring-[var(--color-accent)] active:scale-[0.98]"
          >
            {expanded ? 'Show fewer' : `Show all ${targets.length} tools`}
          </button>
        ) : null}
      </div>
      <p className="caption-2 text-[var(--color-ink-muted)] dark:text-[var(--color-dark-muted)]">
        The file opens in the other tool straight away, still only on your device — no download or upload in between.
      </p>
    </div>
  )
}

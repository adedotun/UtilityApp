import { describe, expect, it } from 'vitest'
import { acceptsFile, compatibleTools, setHandoff, takeHandoff } from './handoff'

describe('acceptsFile', () => {
  const pdf = { name: 'merged.pdf', type: 'application/pdf' }
  it('matches an exact MIME type', () => {
    expect(acceptsFile(['application/pdf'], pdf)).toBe(true)
    expect(acceptsFile(['image/png'], pdf)).toBe(false)
  })
  it('matches a type wildcard', () => {
    expect(acceptsFile(['image/*'], { name: 'a.png', type: 'image/png' })).toBe(true)
    expect(acceptsFile(['image/*'], pdf)).toBe(false)
  })
  it('matches an extension entry regardless of MIME', () => {
    expect(acceptsFile(['.docx'], { name: 'Report.DOCX', type: '' })).toBe(true)
    expect(acceptsFile(['.docx'], pdf)).toBe(false)
  })
  it('matches */* for anything', () => {
    expect(acceptsFile(['*/*'], pdf)).toBe(true)
  })
  it('matches when any entry in the list matches', () => {
    expect(acceptsFile(['.csv', 'text/csv'], { name: 'a.csv', type: 'text/csv' })).toBe(true)
  })
})

describe('compatibleTools', () => {
  it('offers other PDF tools for a PDF result, never the producing tool', () => {
    const slugs = compatibleTools('compress-pdf', { name: 'x.pdf', type: 'application/pdf' }).map((t) => t.slug)
    expect(slugs).toContain('merge-pdf')
    expect(slugs).toContain('password-protect')
    expect(slugs).toContain('zip-files')
    expect(slugs).not.toContain('compress-pdf')
    expect(slugs).not.toContain('images-to-pdf')
  })

  it('never offers tools that cannot receive a handoff', () => {
    const slugs = compatibleTools('pdf-to-word', { name: 'x.docx', type: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' }).map((t) => t.slug)
    expect(slugs).toContain('merge-word')
    expect(slugs).not.toContain('word-to-pdf')
    expect(slugs).not.toContain('view-word')
  })

  it('offers image tools for an image result', () => {
    const slugs = compatibleTools('pdf-to-images', { name: 'page-1.png', type: 'image/png' }).map((t) => t.slug)
    expect(slugs).toContain('compress-image')
    expect(slugs).toContain('images-to-pdf')
    expect(slugs).not.toContain('split-pdf')
  })

  it('puts the common follow-ups first so they land in the visible chips', () => {
    const slugs = compatibleTools('merge-pdf', { name: 'x.pdf', type: 'application/pdf' }).map((t) => t.slug)
    expect(slugs.indexOf('compress-pdf')).toBeLessThan(8)
    expect(slugs.indexOf('compress-pdf')).toBeLessThan(slugs.indexOf('pdf-to-word'))
    expect(slugs.indexOf('split-pdf')).toBeLessThan(slugs.indexOf('compress-pdf'))
  })
})

describe('handoff store', () => {
  it('delivers only to the addressed tool, and only once', () => {
    const file = new File([new Uint8Array([1, 2])], 'merged.pdf', { type: 'application/pdf' })
    setHandoff('compress-pdf', file, 'Merge PDF')
    expect(takeHandoff('split-pdf')).toBeNull()
    const taken = takeHandoff('compress-pdf')
    expect(taken?.file.name).toBe('merged.pdf')
    expect(taken?.fromName).toBe('Merge PDF')
    expect(takeHandoff('compress-pdf')).toBeNull()
  })
})

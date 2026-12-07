import { describe, expect, it } from 'vitest'
import { dragTargetIndex, moveToIndex } from './reorder'

// Four rows, each 50 tall, stacked from y=0.
const SPANS = [0, 50, 100, 150].map((top) => ({ top, height: 50 }))

describe('dragTargetIndex', () => {
  it('keeps the row in place while the pointer stays over its own span', () => {
    expect(dragTargetIndex(SPANS, 60, 1)).toBe(1)
    expect(dragTargetIndex(SPANS, 99, 1)).toBe(1)
  })

  it('moves down past each midpoint crossed', () => {
    // Row midpoints: 25, 75, 125, 175. Dragging row 0: pointer at 80 has
    // crossed row 1 only → 1; at 130 it has crossed rows 1 and 2 → 2.
    expect(dragTargetIndex(SPANS, 80, 0)).toBe(1)
    expect(dragTargetIndex(SPANS, 130, 0)).toBe(2)
  })

  it('targets the top when the pointer is above every other midpoint', () => {
    expect(dragTargetIndex(SPANS, 10, 3)).toBe(0)
    expect(dragTargetIndex(SPANS, 10, 0)).toBe(0)
  })

  it('targets the end when the pointer is below every other midpoint', () => {
    expect(dragTargetIndex(SPANS, 500, 0)).toBe(3)
    expect(dragTargetIndex(SPANS, 500, 3)).toBe(3)
  })

  it('counts crossed midpoints of the other rows only', () => {
    // Dragging row 0: below row 1 (mid 75) but above row 2 (mid 125) → 1.
    expect(dragTargetIndex(SPANS, 100, 0)).toBe(1)
    // Dragging row 3 up: above row 2 (mid 125), below rows 0 (25) and 1 (75) → 2.
    expect(dragTargetIndex(SPANS, 110, 3)).toBe(2)
    // Dragging row 2 up over row 1's midpoint (75) → 1.
    expect(dragTargetIndex(SPANS, 60, 2)).toBe(1)
  })
})

describe('moveToIndex', () => {
  it('moves an item to the front and to the end', () => {
    expect(moveToIndex(['a', 'b', 'c'], 2, 0)).toEqual(['c', 'a', 'b'])
    expect(moveToIndex(['a', 'b', 'c'], 0, 2)).toEqual(['b', 'c', 'a'])
  })

  it('moves an item one step each way', () => {
    expect(moveToIndex(['a', 'b', 'c'], 0, 1)).toEqual(['b', 'a', 'c'])
    expect(moveToIndex(['a', 'b', 'c'], 2, 1)).toEqual(['a', 'c', 'b'])
  })

  it('clamps out-of-range targets and no-ops on the same index', () => {
    expect(moveToIndex(['a', 'b'], 0, 99)).toEqual(['b', 'a'])
    expect(moveToIndex(['a', 'b'], 1, -5)).toEqual(['b', 'a'])
    expect(moveToIndex(['a', 'b'], 1, 1)).toEqual(['a', 'b'])
    expect(moveToIndex(['a', 'b'], 7, 0)).toEqual(['a', 'b'])
  })
})

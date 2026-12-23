import type * as ir from '@getcortexlabs/mavis-compiler-ir'
import type { Alignment } from '../style/declared.js'

/**
 * What an element is offered along one axis by what holds it. `room` is room that it fills unless
 * it says where to stand in it or how large to be. `content` is as much as it needs and no more,
 * wherever it says to stand. A cell is all its own, and it is as large as the cell. `flex` is as
 * much as it needs, or a share of what the others leave when it grows.
 */
export type Offer = 'room' | 'content' | 'flex' | Cell | Line

export interface Cell {
  size: ir.Extent
}

/** Room across a flexible box, where the element stands as the box says unless it says otherwise. */
export interface Line {
  stands: Alignment
  /** Whether the box is only as large as what it holds. */
  hugs?: boolean
}

export interface Room {
  width: Offer
  height: Offer
}

/** A component that no other shows has the screen. */
export const SCREEN: Room = { width: 'room', height: 'room' }

export function sameRoom(one: Room, other: Room): boolean {
  const same = (left: Offer, right: Offer) =>
    typeof left === 'string' || typeof right === 'string'
      ? left === right
      : 'size' in left
        ? 'size' in right && left.size === right.size
        : 'stands' in right && left.stands === right.stands && left.hugs === right.hugs
  return same(one.width, other.width) && same(one.height, other.height)
}

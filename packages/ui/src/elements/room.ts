import type * as ir from '@getcortexlabs/mavis-compiler-ir'

/**
 * What an element is offered along one axis by what holds it. `room` is room that it fills unless
 * it says where to stand in it or how large to be. `content` is as much as it needs and no more,
 * wherever it says to stand. A cell is all its own, and it is as large as the cell.
 */
export type Offer = 'room' | 'content' | Cell

export interface Cell {
  size: ir.Extent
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
      : left.size === right.size
  return same(one.width, other.width) && same(one.height, other.height)
}

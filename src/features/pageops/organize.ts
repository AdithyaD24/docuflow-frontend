/**
 * The organize grid's working copy: pages in their new order, with extra rotation and a
 * deleted flag. Nothing reaches the server until Apply, which sends one organize job
 * (spec §12: reorder/rotate/delete as ONE job).
 */
import type { OrganizeEntry } from "./api";

export interface Tile {
  /** Stable id for drag and drop: the 1-based page number in the current version. */
  id: string;
  page: number;
  /** Extra clockwise rotation, normalized to 0/90/180/270. */
  rotate: number;
  deleted: boolean;
}

export function initialTiles(pageCount: number): Tile[] {
  return Array.from({ length: pageCount }, (_, i) => ({
    id: String(i + 1),
    page: i + 1,
    rotate: 0,
    deleted: false,
  }));
}

export function normalize(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

export function move(tiles: Tile[], fromId: string, toId: string): Tile[] {
  const from = tiles.findIndex((t) => t.id === fromId);
  const to = tiles.findIndex((t) => t.id === toId);
  if (from < 0 || to < 0 || from === to) return tiles;
  const next = [...tiles];
  const [item] = next.splice(from, 1);
  if (item) next.splice(to, 0, item);
  return next;
}

export function rotate(tiles: Tile[], ids: ReadonlySet<string>, delta: 90 | -90): Tile[] {
  return tiles.map((t) => (ids.has(t.id) ? { ...t, rotate: normalize(t.rotate + delta) } : t));
}

export function toggleDeleted(tiles: Tile[], ids: ReadonlySet<string>): Tile[] {
  const allDeleted = tiles.filter((t) => ids.has(t.id)).every((t) => t.deleted);
  return tiles.map((t) => (ids.has(t.id) ? { ...t, deleted: !allDeleted } : t));
}

export function isDirty(tiles: Tile[]): boolean {
  return tiles.some((t, i) => t.deleted || t.rotate !== 0 || t.page !== i + 1);
}

export function kept(tiles: Tile[]): Tile[] {
  return tiles.filter((t) => !t.deleted);
}

/** The request body; null when it would leave the document without pages. */
export function toPlan(tiles: Tile[]): OrganizeEntry[] | null {
  const keep = kept(tiles);
  if (!keep.length) return null;
  return keep.map((t) => ({ page: t.page, rotate: t.rotate }));
}

/** Selected page numbers in document order (for extract). */
export function selectedPages(tiles: Tile[], ids: ReadonlySet<string>): number[] {
  return tiles
    .filter((t) => ids.has(t.id))
    .map((t) => t.page)
    .sort((a, b) => a - b);
}

import {
  changedOverviewCards,
  overviewCardRect,
  type OverviewCard,
  type OverviewCardKind,
  type OverviewLayout,
} from "./overviewLayout";

/**
 * Expanding a card can shove other cards down. Collapsing it again should put
 * exactly those displaced cards back where they were, without compacting the
 * rest of the layout or undoing edits the user made in the meantime.
 *
 * This history is ephemeral UI state: it is deliberately kept outside the
 * saved layout schema and lives for as long as the app session (the shell owns
 * one store) so switching views cannot lose it.
 */

type CardGeometry = Pick<OverviewCard, "x" | "y" | "width" | "height" | "collapsed">;

interface DisplacedCard {
  kind: OverviewCardKind;
  from: CardGeometry;
  to: CardGeometry;
}

interface ExpansionEntry {
  owner: OverviewCardKind;
  displaced: DisplacedCard[];
}

function geometryOf(card: OverviewCard): CardGeometry {
  return {
    x: card.x,
    y: card.y,
    width: card.width,
    height: card.height,
    collapsed: card.collapsed,
  };
}

function sameGeometry(card: OverviewCard, geometry: CardGeometry): boolean {
  return (
    card.x === geometry.x &&
    card.y === geometry.y &&
    card.width === geometry.width &&
    card.height === geometry.height &&
    card.collapsed === geometry.collapsed
  );
}

function sortByPosition(cards: OverviewCard[]): OverviewCard[] {
  return [...cards].sort((a, b) => a.y - b.y || a.x - b.x || a.kind.localeCompare(b.kind));
}

function rectOverlaps(
  first: { x: number; y: number; width: number; height: number },
  second: { x: number; y: number; width: number; height: number },
): boolean {
  return (
    first.x < second.x + second.width &&
    second.x < first.x + first.width &&
    first.y < second.y + second.height &&
    second.y < first.y + first.height
  );
}

export class OverviewExpansionStore {
  private entries: ExpansionEntry[] = [];

  /** Forget pending restorations (Reset layout, Tidy up, removal, lock/reset). */
  clear(): void {
    this.entries = [];
  }

  /** Number of pending card restorations; useful for tests and debugging. */
  pendingCount(): number {
    return this.entries.reduce((count, entry) => count + entry.displaced.length, 0);
  }

  /**
   * Remember which cards this expansion moved and the exact geometry each had
   * before the expansion, plus the geometry the expansion gave it.
   */
  recordExpansion(before: OverviewLayout, after: OverviewLayout, owner: OverviewCardKind): void {
    const beforeByKind = new Map(before.cards.map((card) => [card.kind, card]));
    const displaced: DisplacedCard[] = [];
    for (const card of changedOverviewCards(before, after, owner)) {
      const prior = beforeByKind.get(card.kind);
      if (!prior) continue;
      displaced.push({
        kind: card.kind,
        from: geometryOf(prior),
        to: geometryOf(card),
      });
    }
    this.entries.push({ owner, displaced });
  }

  /**
   * Collapse `owner` and undo the displacements recorded by its expansion(s).
   * A card is restored only while it still sits at the geometry its expansion
   * produced, so moving, resizing, collapsing, or removing it in the meantime
   * leaves that edit alone. A restoration that would collide with another
   * expanded card is kept until that blocking expansion collapses.
   */
  collapse(current: OverviewLayout, owner: OverviewCardKind): OverviewLayout {
    const ownerCard = current.cards.find((card) => card.kind === owner);
    if (!ownerCard || ownerCard.collapsed) return current;

    const working = new Map(
      current.cards.map((card) => [card.kind, card.collapsed ? card : { ...card }]),
    );
    const collapsedOwner = working.get(owner);
    if (!collapsedOwner) return current;
    working.set(owner, { ...collapsedOwner, collapsed: true });

    // Cards with an entry were expanded by the user and are still open; they
    // are the "expansions" that can legitimately block a pending restoration.
    const expansionOwners = new Set(this.entries.map((entry) => entry.owner));
    const kept: ExpansionEntry[] = [];

    // Newest entries first so a card displaced by two successive expansions
    // unwinds in the order it was pushed down.
    for (let index = this.entries.length - 1; index >= 0; index -= 1) {
      const entry = this.entries[index];
      if (!entry) continue;
      if (!working.has(entry.owner)) continue;
      const entryOwner = working.get(entry.owner);
      if (!entryOwner) continue;
      if (!entryOwner.collapsed) {
        kept.unshift(entry);
        continue;
      }

      const remaining: DisplacedCard[] = [];
      // Restore topmost cards first: their before-expansion footprints do not
      // overlap each other, and every displacement moved a card downward, so
      // cards not yet restored cannot falsely block an earlier slot.
      const ordered = [...entry.displaced].sort(
        (a, b) => a.from.y - b.from.y || a.from.x - b.from.x || a.kind.localeCompare(b.kind),
      );
      for (const record of ordered) {
        const card = working.get(record.kind);
        if (!card) continue;
        if (card.kind === entry.owner) continue;
        // The user (or another layout change) altered this card since the
        // expansion; keep their edit and stop tracking this restoration.
        if (!sameGeometry(card, record.to)) continue;

        const target = { ...card, ...record.from };
        const blockers = Array.from(working.values()).filter(
          (other) =>
            other.kind !== record.kind &&
            rectOverlaps(overviewCardRect(target), overviewCardRect(other)),
        );
        if (blockers.length === 0) {
          working.set(record.kind, target);
          continue;
        }
        // Only another live expansion may hold a restoration back. A card the
        // user moved, resized, or added is a deliberate edit: drop the record
        // rather than springing the card back later.
        const blockedByExpansion = blockers.some((blocker) => {
          if (!expansionOwners.has(blocker.kind) || blocker.collapsed) return false;
          return true;
        });
        if (blockedByExpansion) remaining.push(record);
      }
      if (remaining.length > 0) {
        kept.unshift({ owner: entry.owner, displaced: remaining });
      }
    }

    this.entries = kept;
    return {
      ...current,
      cards: sortByPosition(Array.from(working.values())),
    };
  }
}

export function createOverviewExpansionStore(): OverviewExpansionStore {
  return new OverviewExpansionStore();
}

import { StructNode } from '../model';
import { retirePin } from './ledger';
import { LabelLedger, LabelPin } from './types';

/**
 * Whether a node may carry a pin. The root node and range summary
 * nodes (e.g. [50 .. 999]) are not pin targets: the root represents
 * the file itself, and range nodes have no concrete counterpart in
 * the document.
 */
export function isPinnableNode(node: StructNode): boolean {
  return node.nodeType !== 'root' && !node.isRange;
}

/**
 * The identity portion of a path used for anchor matching. The first
 * element identifies the file (a workspace-relative path in the
 * ledger, a file name in StructNode.path), so identity within one
 * file's tree is determined by the remaining elements.
 */
function anchorTail(path: string[]): string[] {
  return path.slice(1);
}

function sameSegments(a: string[], b: string[]): boolean {
  if (a.length !== b.length) {
    return false;
  }
  return a.every((segment, i) => segment === b[i]);
}

/**
 * Collects all pinnable nodes of a tree in parse (pre-order) sequence.
 */
export function collectPinnableNodes(root: StructNode): StructNode[] {
  const nodes: StructNode[] = [];
  const visit = (node: StructNode): void => {
    if (isPinnableNode(node)) {
      nodes.push(node);
    }
    for (const child of node.children) {
      visit(child);
    }
  };
  visit(root);
  return nodes;
}

/**
 * Resolves the node an anchor (path + occurrence) points at: the
 * occurrence-th pinnable node whose path tail equals the anchor's
 * path tail. Returns undefined when no pinnable node matches.
 */
export function resolveAnchor(
  root: StructNode,
  path: string[],
  occurrence: number
): StructNode | undefined {
  const tail = anchorTail(path);
  let seen = 0;
  for (const node of collectPinnableNodes(root)) {
    if (sameSegments(anchorTail(node.path), tail)) {
      if (seen === occurrence) {
        return node;
      }
      seen += 1;
    }
  }
  return undefined;
}

/**
 * Collects every node of a tree in parse (pre-order) sequence,
 * including the root and range summary nodes.
 */
export function collectAllNodes(root: StructNode): StructNode[] {
  const nodes: StructNode[] = [];
  const visit = (node: StructNode): void => {
    nodes.push(node);
    for (const child of node.children) {
      visit(child);
    }
  };
  visit(root);
  return nodes;
}

/**
 * Finds the occurrence-th node (among all nodes, pinnable or not)
 * whose path tail equals the anchor's path tail. Used to distinguish
 * "the anchor position exists but is not a pin target" (root or
 * range node) from "the anchor is simply gone".
 */
export function findAnchorNode(
  root: StructNode,
  path: string[],
  occurrence: number
): StructNode | undefined {
  const tail = anchorTail(path);
  let seen = 0;
  for (const node of collectAllNodes(root)) {
    if (sameSegments(anchorTail(node.path), tail)) {
      if (seen === occurrence) {
        return node;
      }
      seen += 1;
    }
  }
  return undefined;
}

/**
 * Resolves the node a pin points at: the occurrence-th pinnable node
 * whose path tail equals the pin's anchor path tail. Returns undefined
 * when the anchor no longer exists in the tree (the pin is then a
 * retirement candidate).
 */
export function resolvePinTarget(root: StructNode, pin: LabelPin): StructNode | undefined {
  return resolveAnchor(root, pin.path, pin.occurrence);
}

/**
 * Resolves every active pin in the ledger against a tree.
 * Returns a map from label to the resolved node; pins whose anchors
 * no longer exist are absent from the map.
 */
export function resolvePins(ledger: LabelLedger, root: StructNode): Map<string, StructNode> {
  const resolved = new Map<string, StructNode>();
  for (const pin of ledger.pins) {
    const node = resolvePinTarget(root, pin);
    if (node) {
      resolved.set(pin.label, node);
    }
  }
  return resolved;
}

/**
 * Outcome of a lenient pin resolution (see resolvePinTargetLenient).
 */
export interface LenientPinResolution {
  /** The node the pin points at. */
  node: StructNode;
  /**
   * True when the node was found through the re-parenting fallback
   * rather than at the pin's exact anchor: the pin's stored anchor
   * is stale and should be rewritten to pathTail/occurrence.
   */
  reanchored: boolean;
  /** The node's current anchor tail (its path without the file element). */
  pathTail: string[];
  /** The node's occurrence among pinnable nodes sharing its current tail. */
  occurrence: number;
}

/** A pinnable node together with its current anchor. */
interface AnchorEntry {
  node: StructNode;
  pathTail: string[];
  occurrence: number;
}

/**
 * Lists every pinnable node with its current anchor, in parse order.
 * Occurrences are counted per anchor tail, exactly as the exact
 * resolution counts them.
 */
function collectAnchorEntries(root: StructNode): AnchorEntry[] {
  const entries: AnchorEntry[] = [];
  const occurrences = new Map<string, number>();
  for (const node of collectPinnableNodes(root)) {
    const pathTail = anchorTail(node.path);
    const key = JSON.stringify(pathTail);
    const occurrence = occurrences.get(key) ?? 0;
    occurrences.set(key, occurrence + 1);
    entries.push({ node, pathTail, occurrence });
  }
  return entries;
}

/**
 * Decides whether an entry's node can be a pin's node after
 * ancestor headings above it were deleted, and if so returns how
 * many ancestor segments of the pin's tail were lost to reach the
 * entry's tail.
 *
 * The walk matches the candidate against the pin's tail from the
 * end; the node's own name (the last segment) always matches, so
 * it is never among the lost segments. Pin-tail positions the
 * walk skips are the lost ancestors. Candidate positions the walk
 * leaves over are the ancestors the node sits under now, where
 * they differ from the pin's chain. At least one ancestor must
 * have been lost: a candidate reachable by only ADDING ancestors
 * is the ancestors-added direction, which is never followed (see
 * resolvePinTargetLenient).
 *
 * Two shapes of ancestor loss are covered:
 * - Promotion: the node moves up and its tail gets shorter — a
 *   heading whose parent heading was deleted with no preceding
 *   heading at the parent's level to attach to.
 * - Re-parenting onto the preceding sibling: in Markdown,
 *   deleting a heading attaches its sub-headings to the heading
 *   that preceded the deleted one, so the tail keeps its length
 *   and only the parent segment changes. From the tree alone this
 *   is indistinguishable from renaming the parent heading; both
 *   are followed, because in both the pinned node itself survived
 *   untouched — only the chain above it changed. (The pinned
 *   node's OWN rename is still never followed: its last segment
 *   must match.)
 *
 * Every lost ancestor must actually be gone: if a node still
 * sits at a lost ancestor's path (and it is neither the candidate
 * itself nor one of its current ancestors, which is how a
 * promoted child refills its deleted parent's place), then the
 * pin's node did not move out from under that ancestor by the
 * ancestor's deletion — the pinned node itself may have been the
 * thing deleted, with a same-named node surviving elsewhere — so
 * the candidate does not count. Returns undefined for
 * non-candidates.
 */
function followDeletions(
  entry: AnchorEntry,
  tail: string[],
  tailsPresent: Set<string>
): number | undefined {
  const candidate = entry.pathTail;
  if (candidate[candidate.length - 1] !== tail[tail.length - 1]) {
    return undefined;
  }
  // Match the candidate against the pin's tail from the end;
  // tail positions the match skips are the lost ancestors. The
  // last position always matches (the names are equal), so the
  // node's own segment is never among the lost ones.
  const removed: number[] = [];
  let j = candidate.length - 1;
  for (let i = tail.length - 1; i >= 0; i--) {
    if (j >= 0 && candidate[j] === tail[i]) {
      j--;
    } else {
      removed.push(i);
    }
  }
  if (removed.length === 0) {
    return undefined;
  }
  // Path tails of the candidate itself and of its current
  // ancestors: a removed ancestor's path refilled from within this
  // chain is a promotion, not a surviving ancestor.
  const ownChain = new Set<string>();
  for (let k = 1; k <= candidate.length; k++) {
    ownChain.add(JSON.stringify(candidate.slice(0, k)));
  }
  for (const d of removed) {
    const prefix = JSON.stringify(tail.slice(0, d + 1));
    if (tailsPresent.has(prefix) && !ownChain.has(prefix)) {
      return undefined;
    }
  }
  return removed.length;
}

/**
 * Resolves a pin's target, tolerating re-parenting: when a heading
 * above the pinned node is deleted, the node itself survives but
 * its path loses the ancestor segments, so the exact anchor no
 * longer matches even though the pinned item is still there.
 * Deleting one heading must retire only that heading's own pin, so
 * resolution falls back to following the node across the deletion
 * (see followDeletions). The fallback is deliberately narrow:
 *
 * - Only directions that LOSE at least one ancestor segment are
 *   followed (promotion and re-parenting; see followDeletions).
 *   The reverse (ancestors added — a new heading inserted above
 *   the node) is indistinguishable from renaming the pinned node
 *   itself while a same-named descendant exists (the pin on a
 *   renamed `# X` would land on its child `## X`), and a rename
 *   of the target must never be followed, so that direction stays
 *   unresolvable.
 * - The closest candidate must be a single node. When several
 *   nodes qualify — e.g. two same-named headings that used to live
 *   under different parents merge into one anchor group once a
 *   parent is deleted — the pin's occurrence was counted within
 *   its old group and cannot identify which merged node was the
 *   target, so the pin is not carried over.
 *
 * Anything that fails these checks stays unresolvable rather than
 * attaching the pin to a possibly wrong node. A rename of the
 * pinned node itself changes its last segment and stays
 * unresolvable, as before.
 */
export function resolvePinTargetLenient(
  root: StructNode,
  pin: LabelPin
): LenientPinResolution | undefined {
  const tail = anchorTail(pin.path);
  if (tail.length === 0) {
    // A file-only anchor names no pinnable node (the root is not a
    // pin target); never let the follow fallback attach it to an
    // arbitrary top-level node.
    return undefined;
  }
  const entries = collectAnchorEntries(root);
  for (const entry of entries) {
    if (entry.occurrence === pin.occurrence && sameSegments(entry.pathTail, tail)) {
      return {
        node: entry.node,
        reanchored: false,
        pathTail: entry.pathTail,
        occurrence: entry.occurrence
      };
    }
  }
  const tailsPresent = new Set(entries.map((entry) => JSON.stringify(entry.pathTail)));
  let bestDeletions = Number.POSITIVE_INFINITY;
  let best: AnchorEntry[] = [];
  for (const entry of entries) {
    const deletions = followDeletions(entry, tail, tailsPresent);
    if (deletions === undefined) {
      continue;
    }
    if (deletions < bestDeletions) {
      bestDeletions = deletions;
      best = [entry];
    } else if (deletions === bestDeletions) {
      best.push(entry);
    }
  }
  if (best.length !== 1) {
    return undefined;
  }
  const target = best[0];
  return {
    node: target.node,
    reanchored: true,
    pathTail: target.pathTail,
    occurrence: target.occurrence
  };
}

/**
 * Resolves every active pin leniently (see resolvePinTargetLenient).
 * Returns a map from label to the resolution; pins that resolve
 * neither exactly nor through the re-parenting follow are absent.
 * When two pins claim the same node — possible after a re-parenting,
 * where a followed pin lands on a node another pin anchors exactly —
 * the exact anchor wins and the followed claim is dropped, so a node
 * never carries two pins in the result. The drop is display-only:
 * retirement (findUnresolvablePinsLenient) judges each pin on its
 * own resolution, so a shadowed pin is not retired over a collision
 * it may not have lost.
 */
export function resolvePinsLenient(
  ledger: LabelLedger,
  root: StructNode
): Map<string, LenientPinResolution> {
  const resolved = new Map<string, LenientPinResolution>();
  const claimedBy = new Map<StructNode, string>();
  const claimedExactly = new Set<StructNode>();
  for (const pin of ledger.pins) {
    const resolution = resolvePinTargetLenient(root, pin);
    if (!resolution) {
      continue;
    }
    const holder = claimedBy.get(resolution.node);
    if (holder !== undefined) {
      if (!resolution.reanchored && !claimedExactly.has(resolution.node)) {
        resolved.delete(holder);
        claimedBy.set(resolution.node, pin.label);
        claimedExactly.add(resolution.node);
        resolved.set(pin.label, resolution);
      }
      continue;
    }
    claimedBy.set(resolution.node, pin.label);
    if (!resolution.reanchored) {
      claimedExactly.add(resolution.node);
    }
    resolved.set(pin.label, resolution);
  }
  return resolved;
}

/**
 * Pins that resolve neither exactly nor through the re-parenting
 * follow. These — and only these — are retirement candidates:
 * a pin whose node was merely re-parented still resolves leniently
 * and must not retire. Each pin is judged on its own resolution,
 * deliberately not on the collision-filtered resolvePinsLenient
 * map: when a deleted parent and its same-named child both carried
 * pins, the promoted child lands exactly on the parent's old
 * anchor, so the child's pin loses the display claim to the
 * parent's pin — but the child's node survived, and retiring its
 * pin over that collision would repeat the very data loss the
 * follow exists to prevent. A shadowed pin keeps its stored
 * anchor; it displays again if the tree ever separates the two
 * anchors, and the human can always remove it explicitly.
 */
export function findUnresolvablePinsLenient(ledger: LabelLedger, root: StructNode): LabelPin[] {
  return ledger.pins.filter((pin) => resolvePinTargetLenient(root, pin) === undefined);
}

/**
 * Retires every pin that is unresolvable even leniently, moving
 * each into the ledger's retired records. Returns the pins that
 * were retired.
 */
export function retireUnresolvablePinsLenient(
  ledger: LabelLedger,
  root: StructNode,
  now: Date = new Date()
): LabelPin[] {
  const unresolvable = findUnresolvablePinsLenient(ledger, root);
  for (const pin of unresolvable) {
    retirePin(ledger, pin.label, now);
  }
  return unresolvable;
}

/**
 * Pins whose anchors cannot be resolved against the given tree.
 * These are the retirement candidates.
 */
export function findUnresolvablePins(ledger: LabelLedger, root: StructNode): LabelPin[] {
  return ledger.pins.filter((pin) => resolvePinTarget(root, pin) === undefined);
}

/**
 * Retires every pin whose anchor cannot be resolved against the tree,
 * moving each into the ledger's retired records. Returns the pins
 * that were retired.
 */
export function retireUnresolvablePins(
  ledger: LabelLedger,
  root: StructNode,
  now: Date = new Date()
): LabelPin[] {
  const unresolvable = findUnresolvablePins(ledger, root);
  for (const pin of unresolvable) {
    retirePin(ledger, pin.label, now);
  }
  return unresolvable;
}

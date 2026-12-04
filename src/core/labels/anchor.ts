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

/** Whether `shorter` is a suffix of `longer` (segment-wise). */
function isSuffixOf(shorter: string[], longer: string[]): boolean {
  if (shorter.length > longer.length) {
    return false;
  }
  const offset = longer.length - shorter.length;
  for (let i = 0; i < shorter.length; i++) {
    if (shorter[i] !== longer[offset + i]) {
      return false;
    }
  }
  return true;
}

/**
 * Resolves a pin's target, tolerating re-parenting: when a heading
 * above the pinned node is deleted, the node itself survives but
 * its path loses the ancestor segments, so the exact anchor no
 * longer matches even though the pinned item is still there.
 * Deleting one heading must retire only that heading's own pin, so
 * resolution falls back to a suffix match: a pinnable node whose
 * anchor tail is a proper suffix of the pin's tail (ancestors
 * dropped). The fallback is deliberately narrow:
 *
 * - Only the ancestors-dropped direction is followed. The reverse
 *   (ancestors added — a new heading inserted above the node) is
 *   indistinguishable from renaming the pinned node itself while a
 *   same-named descendant exists (the pin on a renamed `# X` would
 *   land on its child `## X`), and a rename of the target must
 *   never be followed, so that direction stays unresolvable.
 * - The closest candidate must be a single node. When several
 *   nodes share the candidate tail — e.g. two same-named headings
 *   that used to live under different parents merge into one
 *   anchor group once a parent is deleted — the pin's occurrence
 *   was counted within its old group and cannot identify which
 *   merged node was the target, so the pin is not carried over.
 *
 * Anything that fails these checks stays unresolvable rather than
 * attaching the pin to a possibly wrong node. A rename of the
 * pinned node itself has no suffix relation and stays
 * unresolvable, as before.
 */
export function resolvePinTargetLenient(
  root: StructNode,
  pin: LabelPin
): LenientPinResolution | undefined {
  const tail = anchorTail(pin.path);
  if (tail.length === 0) {
    // A file-only anchor names no pinnable node (the root is not a
    // pin target); never let the suffix fallback attach it to an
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
  let bestDistance = Number.POSITIVE_INFINITY;
  let best: AnchorEntry[] = [];
  for (const entry of entries) {
    const candidate = entry.pathTail;
    if (candidate.length >= tail.length) {
      continue;
    }
    if (!isSuffixOf(candidate, tail)) {
      continue;
    }
    const distance = tail.length - candidate.length;
    if (distance < bestDistance) {
      bestDistance = distance;
      best = [entry];
    } else if (distance === bestDistance) {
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
 * neither exactly nor through the re-parenting fallback are absent.
 * When two pins claim the same node — possible after a re-parenting,
 * where a followed pin lands on a node another pin anchors exactly —
 * the exact anchor wins and the followed claim is dropped, so a node
 * never carries two pins in the result.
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
 * fallback. These — and only these — are retirement candidates:
 * a pin whose node was merely re-parented still resolves leniently
 * and must not retire.
 */
export function findUnresolvablePinsLenient(ledger: LabelLedger, root: StructNode): LabelPin[] {
  const resolved = resolvePinsLenient(ledger, root);
  return ledger.pins.filter((pin) => !resolved.has(pin.label));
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

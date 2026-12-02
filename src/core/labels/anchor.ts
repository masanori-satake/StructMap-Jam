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
 * Resolves the node a pin points at: the occurrence-th pinnable node
 * whose path tail equals the pin's anchor path tail. Returns undefined
 * when the anchor no longer exists in the tree (the pin is then a
 * retirement candidate).
 */
export function resolvePinTarget(root: StructNode, pin: LabelPin): StructNode | undefined {
  const tail = anchorTail(pin.path);
  let seen = 0;
  for (const node of collectPinnableNodes(root)) {
    if (sameSegments(anchorTail(node.path), tail)) {
      if (seen === pin.occurrence) {
        return node;
      }
      seen += 1;
    }
  }
  return undefined;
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

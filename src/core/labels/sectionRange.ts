import { StructNode } from '../model';

/**
 * A node's section in the source document, as an inclusive range
 * of 0-based line numbers: the node's own line through the last
 * line that still belongs to its subtree.
 */
export interface NodeLineSpan {
  /** First line of the section (the node's own line). */
  startLine: number;
  /** Last line of the section, inclusive. */
  endLine: number;
}

/**
 * Builds a child-to-parent lookup covering every node of a tree.
 * The root maps to undefined.
 */
export function buildParentMap(
  root: StructNode
): Map<StructNode, StructNode | undefined> {
  const parents = new Map<StructNode, StructNode | undefined>();
  const visit = (node: StructNode, parent: StructNode | undefined): void => {
    parents.set(node, parent);
    for (const child of node.children) {
      visit(child, node);
    }
  };
  visit(root, undefined);
  return parents;
}

/**
 * The node that follows a node's whole subtree in parse
 * (pre-order) sequence: the next sibling of the node itself, or
 * of its nearest ancestor that has one. Returns undefined when
 * the subtree runs to the end of the tree.
 */
export function nextNodeAfterSubtree(
  node: StructNode,
  parents: Map<StructNode, StructNode | undefined>
): StructNode | undefined {
  let current: StructNode | undefined = node;
  while (current) {
    const parent = parents.get(current);
    if (!parent) {
      return undefined;
    }
    const index = parent.children.indexOf(current);
    if (index >= 0 && index < parent.children.length - 1) {
      return parent.children[index + 1];
    }
    current = parent;
  }
  return undefined;
}

/**
 * Computes the document span of each target node.
 *
 * A node's span starts on its own line and ends on the line just
 * before the next node outside its subtree — for a Markdown
 * heading that is exactly its section, for a JSON/YAML key the
 * block the key opens. When no node follows the subtree, the span
 * runs to `lastLine` (the document's last line). When the
 * following node's line cannot be determined, the span degrades
 * to the node's own line rather than washing lines that may not
 * belong to it. Targets whose own line cannot be determined are
 * absent from the result.
 *
 * `startLineOf` is supplied by the caller (the editor layer finds
 * node positions in the document text); keeping it a callback
 * keeps this computation pure and unit-testable.
 */
export function computeSectionSpans(
  root: StructNode,
  targets: Iterable<StructNode>,
  startLineOf: (node: StructNode) => number | undefined,
  lastLine: number
): Map<StructNode, NodeLineSpan> {
  const parents = buildParentMap(root);
  const spans = new Map<StructNode, NodeLineSpan>();
  for (const target of targets) {
    const startLine = startLineOf(target);
    if (startLine === undefined) {
      continue;
    }
    let endLine = lastLine;
    const successor = nextNodeAfterSubtree(target, parents);
    if (successor) {
      const successorLine = startLineOf(successor);
      endLine =
        successorLine === undefined
          ? startLine
          : Math.max(startLine, successorLine - 1);
    }
    spans.set(target, {
      startLine,
      endLine: Math.max(startLine, Math.min(endLine, lastLine)),
    });
  }
  return spans;
}

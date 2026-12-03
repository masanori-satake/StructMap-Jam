import * as assert from 'assert';
import { StructNode } from '../../../core';
import {
  buildParentMap,
  computeSectionSpans,
  nextNodeAfterSubtree,
} from '../../../core/labels';

function node(
  name: string,
  path: string[],
  nodeType: StructNode['nodeType'],
  children: StructNode[] = []
): StructNode {
  return { id: `id-${path.join('/')}`, name, path, nodeType, children };
}

/**
 * 木の形（Markdown の見出しツリーを模したもの）:
 * root(doc.md)
 * └─ Content (Markdown)
 *     ├─ Alpha          line 0
 *     │   ├─ Alpha One  line 2
 *     │   └─ Alpha Two  line 4
 *     └─ Beta           line 6
 * 文書は全10行（最終行は line 9）とする。
 */
function buildTree() {
  const alphaOne = node(
    'Alpha One',
    ['doc.md', 'Content (Markdown)', 'Alpha', 'Alpha One'],
    'section'
  );
  const alphaTwo = node(
    'Alpha Two',
    ['doc.md', 'Content (Markdown)', 'Alpha', 'Alpha Two'],
    'section'
  );
  const alpha = node(
    'Alpha',
    ['doc.md', 'Content (Markdown)', 'Alpha'],
    'section',
    [alphaOne, alphaTwo]
  );
  const beta = node('Beta', ['doc.md', 'Content (Markdown)', 'Beta'], 'section');
  const content = node('Content (Markdown)', ['doc.md', 'Content (Markdown)'], 'section', [
    alpha,
    beta,
  ]);
  const root = node('doc.md', ['doc.md'], 'root', [content]);
  return { root, content, alpha, alphaOne, alphaTwo, beta };
}

const LINES = new Map<string, number>([
  ['Alpha', 0],
  ['Alpha One', 2],
  ['Alpha Two', 4],
  ['Beta', 6],
]);

function lineOf(map: Map<string, number>) {
  return (target: StructNode): number | undefined => map.get(target.name);
}

suite('Section ranges: nextNodeAfterSubtree', () => {
  test('a leaf is followed by its next sibling', () => {
    const { root, alphaOne, alphaTwo } = buildTree();
    const parents = buildParentMap(root);
    assert.strictEqual(nextNodeAfterSubtree(alphaOne, parents), alphaTwo);
  });

  test('the last node of a subtree is followed by the ancestor\u2019s next sibling', () => {
    const { root, alphaTwo, beta } = buildTree();
    const parents = buildParentMap(root);
    assert.strictEqual(nextNodeAfterSubtree(alphaTwo, parents), beta);
  });

  test('a subtree root is followed by its own next sibling', () => {
    const { root, alpha, beta } = buildTree();
    const parents = buildParentMap(root);
    assert.strictEqual(nextNodeAfterSubtree(alpha, parents), beta);
  });

  test('the last node of the tree has no successor', () => {
    const { root, beta } = buildTree();
    const parents = buildParentMap(root);
    assert.strictEqual(nextNodeAfterSubtree(beta, parents), undefined);
    assert.strictEqual(nextNodeAfterSubtree(root, parents), undefined);
  });
});

suite('Section ranges: computeSectionSpans', () => {
  test('a section runs to the line before the next node outside its subtree', () => {
    const { root, alpha } = buildTree();
    const spans = computeSectionSpans(root, [alpha], lineOf(LINES), 9);
    assert.deepStrictEqual(spans.get(alpha), { startLine: 0, endLine: 5 });
  });

  test('a nested section ends before its next sibling, inside the parent span', () => {
    const { root, alpha, alphaOne } = buildTree();
    const spans = computeSectionSpans(root, [alpha, alphaOne], lineOf(LINES), 9);
    assert.deepStrictEqual(spans.get(alphaOne), { startLine: 2, endLine: 3 });
    assert.deepStrictEqual(spans.get(alpha), { startLine: 0, endLine: 5 });
  });

  test('the last section runs to the end of the document', () => {
    const { root, beta } = buildTree();
    const spans = computeSectionSpans(root, [beta], lineOf(LINES), 9);
    assert.deepStrictEqual(spans.get(beta), { startLine: 6, endLine: 9 });
  });

  test('a target whose line cannot be found is absent', () => {
    const { root, alpha, beta } = buildTree();
    const partial = new Map(LINES);
    partial.delete('Beta');
    const spans = computeSectionSpans(root, [alpha, beta], lineOf(partial), 9);
    assert.ok(spans.has(alpha));
    assert.strictEqual(spans.has(beta), false);
  });

  test('an unlocatable successor degrades the span to the node\u2019s own line', () => {
    const { root, alpha } = buildTree();
    const partial = new Map(LINES);
    partial.delete('Beta');
    const spans = computeSectionSpans(root, [alpha], lineOf(partial), 9);
    assert.deepStrictEqual(spans.get(alpha), { startLine: 0, endLine: 0 });
  });

  test('a successor on the same line clamps the span to that line', () => {
    const { root, alphaOne } = buildTree();
    const sameLine = new Map(LINES);
    sameLine.set('Alpha Two', 2);
    const spans = computeSectionSpans(root, [alphaOne], lineOf(sameLine), 9);
    assert.deepStrictEqual(spans.get(alphaOne), { startLine: 2, endLine: 2 });
  });
});

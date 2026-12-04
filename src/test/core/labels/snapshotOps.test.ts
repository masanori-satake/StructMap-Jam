import * as assert from 'assert';
import { StructNode, StructTree } from '../../../core';
import {
  addPin,
  applyAgentOp,
  createLedger,
  findPin,
  parseAgentOp,
  renderSnapshot,
  retirePin
} from '../../../core/labels';

const T0 = new Date('2026-12-03T00:00:00.000Z');

function node(
  name: string,
  path: string[],
  nodeType: StructNode['nodeType'],
  children: StructNode[] = [],
  isRange?: boolean
): StructNode {
  const result: StructNode = { id: `id-${path.join('/')}`, name, path, nodeType, children };
  if (isRange !== undefined) {
    result.isRange = isRange;
  }
  return result;
}

/**
 * 木の形:
 * root(sample.md)
 * ├─ Content (Markdown)
 * │   ├─ 設計
 * │   │   ├─ 方針 (1つ目)
 * │   │   └─ 方針 (2つ目、同名兄弟)
 * │   └─ 実装
 * └─ [50 .. 999] (範囲ノード)
 */
function buildTree(): StructTree {
  const policy1 = node('方針', ['sample.md', 'Content (Markdown)', '設計', '方針'], 'section');
  const policy2 = node('方針', ['sample.md', 'Content (Markdown)', '設計', '方針'], 'section');
  const design = node('設計', ['sample.md', 'Content (Markdown)', '設計'], 'section', [
    policy1,
    policy2
  ]);
  const impl = node('実装', ['sample.md', 'Content (Markdown)', '実装'], 'section');
  const content = node('Content (Markdown)', ['sample.md', 'Content (Markdown)'], 'section', [
    design,
    impl
  ]);
  const range = node('[50 .. 999]', ['sample.md', '[50 .. 999]'], 'array', [], true);
  const root = node('sample.md', ['sample.md'], 'root', [content, range]);
  return { sourceFormat: 'markdown', root };
}

suite('Snapshot rendering', () => {
  test('renders metadata, the labelled tree, pins and retired labels', () => {
    const tree = buildTree();
    const ledger = createLedger('sample.md', 'markdown');
    addPin(
      ledger,
      {
        path: ['sample.md', 'Content (Markdown)', '設計'],
        occurrence: 0,
        owner: 'human',
        note: 'ここを修正してもらいたい'
      },
      T0
    );
    addPin(
      ledger,
      {
        path: ['sample.md', 'Content (Markdown)', '設計', '方針'],
        occurrence: 1,
        owner: 'agent'
      },
      T0
    );
    const retiredPin = addPin(
      ledger,
      { path: ['sample.md', 'Content (Markdown)', '実装'], occurrence: 0, owner: 'human' },
      T0
    );
    retirePin(ledger, retiredPin.label, T0);

    const text = renderSnapshot(tree, ledger, {
      file: 'sample.md',
      generatedAt: '2026-12-03T02:00:00.000Z',
      sourceModifiedAt: '2026-12-03T01:00:00.000Z'
    });

    assert.ok(text.includes('- File: sample.md'));
    assert.ok(text.includes('- Format: markdown'));
    assert.ok(text.includes('- Generated: 2026-12-03T02:00:00.000Z'));
    assert.ok(text.includes('- Source modified: 2026-12-03T01:00:00.000Z'));
    // Tree lines carry the label, owner and status of each pin.
    assert.ok(text.includes('[A] 設計 (pin: human, open)'));
    assert.ok(text.includes('note: ここを修正してもらいたい'));
    assert.ok(text.includes('[B] 方針 (pin: agent, open)'));
    // The Pins section lists full anchor paths for op construction.
    assert.ok(
      text.includes(
        '- A: path=["sample.md","Content (Markdown)","設計"], occurrence=0, owner=human, status=open'
      )
    );
    assert.ok(text.includes('occurrence=1, owner=agent, status=open'));
    // Retired labels are listed and never silently dropped.
    assert.ok(text.includes('- C: anchor-gone (2026-12-03T00:00:00.000Z)'));
  });

  test('wraps the tree in a code fence so a Markdown preview keeps its shape', () => {
    const text = renderSnapshot(buildTree(), undefined, {
      file: 'sample.md',
      generatedAt: '2026-12-03T02:00:00.000Z'
    });
    assert.ok(text.includes('## Tree\n\n```\nsample.md\n├─ Content (Markdown)'));
    assert.ok(text.includes('└─ [50 .. 999]\n```\n\n## Pins'));
  });

  test('lengthens the fence past the longest backtick run inside the tree', () => {
    const fencey = node('```js とは', ['sample.md', '```js とは'], 'section');
    const root = node('sample.md', ['sample.md'], 'root', [fencey]);
    const text = renderSnapshot(
      { sourceFormat: 'markdown', root },
      undefined,
      { file: 'sample.md', generatedAt: '2026-12-03T02:00:00.000Z' }
    );
    // The node name holds a 3-backtick run, so the fence needs 4.
    assert.ok(text.includes('````\nsample.md\n└─ ```js とは\n````'));
  });

  test('renders a tree without a ledger (no pins yet)', () => {
    const tree = buildTree();
    const text = renderSnapshot(tree, undefined, {
      file: 'sample.md',
      generatedAt: '2026-12-03T02:00:00.000Z'
    });
    assert.ok(text.includes('## Tree'));
    assert.ok(text.includes('設計'));
    assert.ok(text.includes('## Pins\n\n(none)'));
    assert.ok(text.includes('## Retired labels\n\n(none)'));
    assert.ok(!text.includes('Source modified'));
  });
});

suite('Agent op parsing', () => {
  test('parses the three supported ops', () => {
    assert.deepStrictEqual(
      parseAgentOp(
        JSON.stringify({
          op: 'pin.add',
          file: 'docs/spec.md',
          path: ['docs/spec.md', 'Content (Markdown)', '設計'],
          occurrence: 0,
          note: '見てほしい'
        })
      ),
      {
        op: 'pin.add',
        file: 'docs/spec.md',
        path: ['docs/spec.md', 'Content (Markdown)', '設計'],
        occurrence: 0,
        note: '見てほしい'
      }
    );
    assert.deepStrictEqual(
      parseAgentOp(JSON.stringify({ op: 'pin.removeOwn', file: 'a.md', label: 'B' })),
      { op: 'pin.removeOwn', file: 'a.md', label: 'B' }
    );
    assert.deepStrictEqual(
      parseAgentOp(JSON.stringify({ op: 'pin.declareResolved', file: 'a.md', label: 'A' })),
      { op: 'pin.declareResolved', file: 'a.md', label: 'A' }
    );
  });

  test('accepts a leading BOM, as written by Windows PowerShell', () => {
    // `Set-Content -Encoding UTF8` on Windows PowerShell prepends a
    // U+FEFF byte order mark; the op must still parse.
    const bom = '\uFEFF';
    assert.deepStrictEqual(
      parseAgentOp(
        bom +
          JSON.stringify({
            op: 'pin.add',
            file: 'docs/spec.md',
            path: ['docs/spec.md', '設計'],
            occurrence: 0
          })
      ),
      {
        op: 'pin.add',
        file: 'docs/spec.md',
        path: ['docs/spec.md', '設計'],
        occurrence: 0
      }
    );
    // A BOM does not rescue a malformed payload.
    assert.strictEqual(parseAgentOp(bom + 'not json'), undefined);
  });

  test('rejects unknown ops and malformed payloads', () => {
    // There is no op that removes another party's pin; an unknown
    // op name is never partially interpreted.
    assert.strictEqual(
      parseAgentOp(JSON.stringify({ op: 'pin.remove', file: 'a.md', label: 'A' })),
      undefined
    );
    assert.strictEqual(parseAgentOp('not json'), undefined);
    assert.strictEqual(parseAgentOp(JSON.stringify({ op: 'pin.add', file: 'a.md' })), undefined);
    // The anchor path must start with the target file.
    assert.strictEqual(
      parseAgentOp(
        JSON.stringify({
          op: 'pin.add',
          file: 'a.md',
          path: ['other.md', 'x'],
          occurrence: 0
        })
      ),
      undefined
    );
    assert.strictEqual(
      parseAgentOp(JSON.stringify({ op: 'pin.removeOwn', file: 'a.md', label: 'a' })),
      undefined
    );
    assert.strictEqual(
      parseAgentOp(
        JSON.stringify({ op: 'pin.add', file: 'a.md', path: ['a.md', 'x'], occurrence: -1 })
      ),
      undefined
    );
  });
});

suite('Agent op application', () => {
  test('pin.add issues the next sequence label; the op cannot choose one', () => {
    const tree = buildTree();
    const ledger = createLedger('sample.md', 'markdown');
    const op = parseAgentOp(
      JSON.stringify({
        op: 'pin.add',
        file: 'sample.md',
        path: ['sample.md', 'Content (Markdown)', '実装'],
        occurrence: 0,
        label: 'Z'
      })
    );
    assert.ok(op);
    const outcome = applyAgentOp(ledger, tree.root, op, T0);
    assert.deepStrictEqual(outcome, { result: 'applied', label: 'A' });
    const pin = findPin(ledger, 'A');
    assert.ok(pin);
    assert.strictEqual(pin.owner, 'agent');
  });

  test('pin.add fails for missing anchors, duplicates and non-pinnable nodes', () => {
    const tree = buildTree();
    const ledger = createLedger('sample.md', 'markdown');
    const add = (path: string[], occurrence = 0) =>
      applyAgentOp(
        ledger,
        tree.root,
        { op: 'pin.add', file: 'sample.md', path, occurrence },
        T0
      );

    assert.deepStrictEqual(add(['sample.md', 'Content (Markdown)', '無い見出し']), {
      result: 'failed',
      reason: 'anchor-not-found'
    });
    // The root and range summary nodes exist but cannot carry pins.
    assert.deepStrictEqual(add(['sample.md']), {
      result: 'failed',
      reason: 'not-pinnable'
    });
    assert.deepStrictEqual(add(['sample.md', '[50 .. 999]']), {
      result: 'failed',
      reason: 'not-pinnable'
    });

    assert.deepStrictEqual(add(['sample.md', 'Content (Markdown)', '実装']), {
      result: 'applied',
      label: 'A'
    });
    assert.deepStrictEqual(add(['sample.md', 'Content (Markdown)', '実装']), {
      result: 'failed',
      reason: 'already-pinned'
    });
    // Failed ops never mutate the ledger.
    assert.strictEqual(ledger.pins.length, 1);
    assert.strictEqual(ledger.nextLabelIndex, 1);
  });

  test('pin.removeOwn removes only the agent\u2019s own pins', () => {
    const tree = buildTree();
    const ledger = createLedger('sample.md', 'markdown');
    addPin(
      ledger,
      { path: ['sample.md', 'Content (Markdown)', '設計'], occurrence: 0, owner: 'human' },
      T0
    );
    addPin(
      ledger,
      { path: ['sample.md', 'Content (Markdown)', '実装'], occurrence: 0, owner: 'agent' },
      T0
    );

    // A human's pin is refused and stays untouched.
    assert.deepStrictEqual(
      applyAgentOp(ledger, tree.root, { op: 'pin.removeOwn', file: 'sample.md', label: 'A' }, T0),
      { result: 'rejected', reason: 'ownership' }
    );
    assert.ok(findPin(ledger, 'A'));

    assert.deepStrictEqual(
      applyAgentOp(ledger, tree.root, { op: 'pin.removeOwn', file: 'sample.md', label: 'B' }, T0),
      { result: 'applied', label: 'B' }
    );
    assert.strictEqual(findPin(ledger, 'B'), undefined);

    assert.deepStrictEqual(
      applyAgentOp(ledger, tree.root, { op: 'pin.removeOwn', file: 'sample.md', label: 'Z' }, T0),
      { result: 'failed', reason: 'pin-not-found' }
    );
  });

  test('pin.declareResolved changes only the state of a human pin', () => {
    const tree = buildTree();
    const ledger = createLedger('sample.md', 'markdown');
    addPin(
      ledger,
      { path: ['sample.md', 'Content (Markdown)', '設計'], occurrence: 0, owner: 'human' },
      T0
    );
    addPin(
      ledger,
      { path: ['sample.md', 'Content (Markdown)', '実装'], occurrence: 0, owner: 'agent' },
      T0
    );

    assert.deepStrictEqual(
      applyAgentOp(
        ledger,
        tree.root,
        { op: 'pin.declareResolved', file: 'sample.md', label: 'A' },
        T0
      ),
      { result: 'applied', label: 'A' }
    );
    const pin = findPin(ledger, 'A');
    assert.ok(pin);
    assert.strictEqual(pin.status, 'resolvedDeclared');
    // The pin itself is not removed by the declaration.
    assert.strictEqual(ledger.pins.length, 2);

    // The agent's own pins are closed by removal, not declaration.
    assert.deepStrictEqual(
      applyAgentOp(
        ledger,
        tree.root,
        { op: 'pin.declareResolved', file: 'sample.md', label: 'B' },
        T0
      ),
      { result: 'rejected', reason: 'not-a-human-pin' }
    );
    assert.deepStrictEqual(
      applyAgentOp(
        ledger,
        tree.root,
        { op: 'pin.declareResolved', file: 'sample.md', label: 'Z' },
        T0
      ),
      { result: 'failed', reason: 'pin-not-found' }
    );
  });
});

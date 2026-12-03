import * as assert from 'assert';
import { StructNode } from '../../../core';
import {
  addPin,
  collectPinnableNodes,
  createLedger,
  findUnresolvablePinsLenient,
  LabelLedger,
  resolvePinTargetLenient,
  resolvePinsLenient,
  retireUnresolvablePinsLenient
} from '../../../core/labels';
import { isParseSuccess } from '../../../core/errors';
import { MarkdownParser } from '../../../core/parsers/markdown/MarkdownParser';

const T0 = new Date('2026-12-04T00:00:00.000Z');
const FILE = 'test.md';

function parseRoot(markdown: string): StructNode {
  const result = new MarkdownParser().parse(markdown, FILE);
  if (!isParseSuccess(result)) {
    throw new Error('parse failed');
  }
  return result.tree.root;
}

/**
 * プロバイダの buildPinAnchorMap と同じ規則で、名前で指定したノードの
 * アンカー（パス末尾＋出現順序）を計算する。
 */
function anchorOf(root: StructNode, name: string, nth = 0): { path: string[]; occurrence: number } {
  const occurrences = new Map<string, number>();
  const anchors = new Map<StructNode, { pathTail: string[]; occurrence: number }>();
  for (const node of collectPinnableNodes(root)) {
    const pathTail = node.path.slice(1);
    const key = JSON.stringify(pathTail);
    const occurrence = occurrences.get(key) ?? 0;
    occurrences.set(key, occurrence + 1);
    anchors.set(node, { pathTail, occurrence });
  }
  const matches = collectPinnableNodes(root).filter((n) => n.name === name);
  const node = matches[nth];
  assert.ok(node, `node ${name} #${nth} not found`);
  const anchor = anchors.get(node);
  assert.ok(anchor);
  return { path: [FILE, ...anchor.pathTail], occurrence: anchor.occurrence };
}

function pinAll(ledger: LabelLedger, root: StructNode, names: Array<[string, number?]>): void {
  for (const [name, nth] of names) {
    const anchor = anchorOf(root, name, nth ?? 0);
    addPin(ledger, { path: anchor.path, occurrence: anchor.occurrence, owner: 'human' }, T0);
  }
}

suite('退役: 再親子化への追随と保存時退役', () => {
  test('フラット構成: 中間の見出しを消すと、そのピンのみが退役対象になること', () => {
    const before = ['# A', '', '# B', '', '# C', '', '# D', ''].join('\n');
    const ledger = createLedger(FILE, 'markdown');
    pinAll(ledger, parseRoot(before), [['B'], ['C'], ['D']]);
    const afterRoot = parseRoot(['# A', '', '# C', '', '# D', ''].join('\n'));
    assert.deepStrictEqual(
      findUnresolvablePinsLenient(ledger, afterRoot).map((pin) => pin.label),
      ['A']
    );
    const retired = retireUnresolvablePinsLenient(ledger, afterRoot, T0);
    assert.deepStrictEqual(
      retired.map((pin) => pin.label),
      ['A']
    );
    assert.strictEqual(ledger.pins.length, 2);
  });

  test('親見出しの削除: 子のピンは繰り上がったノードに追随し、退役するのは親のピンだけであること', () => {
    const before = ['# P', '', '## X', '', '## Y', '', '# Q', ''].join('\n');
    const ledger = createLedger(FILE, 'markdown');
    pinAll(ledger, parseRoot(before), [['P'], ['X'], ['Y'], ['Q']]);
    const afterRoot = parseRoot(['## X', '', '## Y', '', '# Q', ''].join('\n'));

    const resolutions = resolvePinsLenient(ledger, afterRoot);
    // P のピン (A) だけが解決できず、B (X) と C (Y) は再アンカー対象として解決する。
    assert.strictEqual(resolutions.has('A'), false);
    assert.strictEqual(resolutions.get('B')?.node.name, 'X');
    assert.strictEqual(resolutions.get('B')?.reanchored, true);
    assert.deepStrictEqual(resolutions.get('B')?.pathTail, ['X']);
    assert.strictEqual(resolutions.get('C')?.node.name, 'Y');
    assert.strictEqual(resolutions.get('C')?.reanchored, true);
    // Q のピンは従来どおり正確に解決する。
    assert.strictEqual(resolutions.get('D')?.node.name, 'Q');
    assert.strictEqual(resolutions.get('D')?.reanchored, false);

    const retired = retireUnresolvablePinsLenient(ledger, afterRoot, T0);
    assert.deepStrictEqual(
      retired.map((pin) => pin.label),
      ['A']
    );
    assert.deepStrictEqual(
      ledger.pins.map((pin) => pin.label),
      ['B', 'C', 'D']
    );
  });

  test('新しい親見出しの挿入: 配下に入ったノードのピンが追随すること', () => {
    const before = ['## X', '', '## Y', ''].join('\n');
    const ledger = createLedger(FILE, 'markdown');
    pinAll(ledger, parseRoot(before), [['X'], ['Y']]);
    const afterRoot = parseRoot(['# P', '', '## X', '', '## Y', ''].join('\n'));
    const resolutions = resolvePinsLenient(ledger, afterRoot);
    assert.strictEqual(resolutions.get('A')?.node.name, 'X');
    assert.strictEqual(resolutions.get('A')?.reanchored, true);
    assert.deepStrictEqual(resolutions.get('A')?.pathTail, ['P', 'X']);
    assert.strictEqual(resolutions.get('B')?.node.name, 'Y');
    assert.deepStrictEqual(
      findUnresolvablePinsLenient(ledger, afterRoot),
      []
    );
  });

  test('ピンしたノード自体の改名は追随せず、退役対象になること', () => {
    const before = ['# P', '', '## X', ''].join('\n');
    const ledger = createLedger(FILE, 'markdown');
    pinAll(ledger, parseRoot(before), [['X']]);
    const afterRoot = parseRoot(['# P', '', '## Z', ''].join('\n'));
    assert.deepStrictEqual(
      findUnresolvablePinsLenient(ledger, afterRoot).map((pin) => pin.label),
      ['A']
    );
  });

  test('曖昧な追随候補がある場合は誤って付け替えず、未解決のままにすること', () => {
    // P 配下の X へのピンに対し、繰り上がった [X] と、別枝の配下に入った
    // [Q, P, X] の両方が距離1の候補になる形では、どちらか一方へ
    // 勝手に付け替えず未解決のままにする。
    const before = ['# P', '', '## X', ''].join('\n');
    const ledger = createLedger(FILE, 'markdown');
    pinAll(ledger, parseRoot(before), [['X']]);
    const afterRoot = parseRoot(
      ['# X', '', '# Q', '', '## P', '', '### X', ''].join('\n')
    );
    const pin = ledger.pins[0];
    assert.strictEqual(resolvePinTargetLenient(afterRoot, pin), undefined);
  });

  test('同名兄弟の削除: occurrence の範囲を超えたピンだけが退役対象になること', () => {
    const before = ['# 手順', '', '# 手順', '', '# 手順', ''].join('\n');
    const ledger = createLedger(FILE, 'markdown');
    pinAll(ledger, parseRoot(before), [['手順', 0], ['手順', 1], ['手順', 2]]);
    const afterRoot = parseRoot(['# 手順', '', '# 手順', ''].join('\n'));
    // ノードが3つから2つに減るため、occurrence=2 のピンは行き場が無い。
    // これは出現順序アンカーの性質であり、巻き込みではない（残り2つは残る）。
    assert.deepStrictEqual(
      findUnresolvablePinsLenient(ledger, afterRoot).map((pin) => pin.label),
      ['C']
    );
    const retired = retireUnresolvablePinsLenient(ledger, afterRoot, T0);
    assert.deepStrictEqual(
      retired.map((pin) => pin.label),
      ['C']
    );
    assert.strictEqual(ledger.pins.length, 2);
  });

  test('Frontmatter 付き: 見出しを消しても後続のピンは残ること', () => {
    const before = ['---', 'title: t', '---', '# A', '', '# B', '', '# C', ''].join('\n');
    const ledger = createLedger(FILE, 'markdown');
    pinAll(ledger, parseRoot(before), [['A'], ['B'], ['C']]);
    const afterRoot = parseRoot(['---', 'title: t', '---', '# A', '', '# C', ''].join('\n'));
    const retired = retireUnresolvablePinsLenient(ledger, afterRoot, T0);
    assert.deepStrictEqual(
      retired.map((pin) => pin.label),
      ['B']
    );
    assert.strictEqual(ledger.pins.length, 2);
  });
});

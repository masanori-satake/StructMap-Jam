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

  test('新しい親見出しの挿入では追随しないこと（対象自身の改名と区別できないため）', () => {
    // 祖先が増える方向の付け替えは、「ピン対象自身が改名され、同名の子が
    // その配下に残った」場合と木だけからは区別できない。改名は追随対象に
    // しない原則のため、この方向は未解決のままにする。
    const before = ['## X', '', '## Y', ''].join('\n');
    const ledger = createLedger(FILE, 'markdown');
    pinAll(ledger, parseRoot(before), [['X'], ['Y']]);
    const afterRoot = parseRoot(['# P', '', '## X', '', '## Y', ''].join('\n'));
    assert.deepStrictEqual(
      findUnresolvablePinsLenient(ledger, afterRoot).map((pin) => pin.label),
      ['A', 'B']
    );
  });

  test('同名の子を持つ親の改名: 親のピンが既存の子へ付け替わらないこと', () => {
    // # X / ## X で親だけをピン留めし、親を Y へ改名する。旧アンカー [X] は
    // 子の [Y, X] と接尾辞関係にあるが、これは対象自身の改名であり、
    // 子への追随として扱ってはならない。
    const before = ['# X', '', '## X', ''].join('\n');
    const ledger = createLedger(FILE, 'markdown');
    pinAll(ledger, parseRoot(before), [['X', 0]]);
    const afterRoot = parseRoot(['# Y', '', '## X', ''].join('\n'));
    const pin = ledger.pins[0];
    assert.strictEqual(resolvePinTargetLenient(afterRoot, pin), undefined);
  });

  test('親の削除: 生存した子へのピンは繰り上がった子へ追随すること', () => {
    // # X / ## X で子だけをピン留めし、親を消す。子は [X] へ繰り上がり、
    // ピンはその子へ一意に追随する。
    const before = ['# X', '', '## X', ''].join('\n');
    const ledger = createLedger(FILE, 'markdown');
    pinAll(ledger, parseRoot(before), [['X', 1]]);
    const afterRoot = parseRoot(['## X', ''].join('\n'));
    const resolution = resolvePinTargetLenient(afterRoot, ledger.pins[0]);
    assert.ok(resolution);
    assert.strictEqual(resolution?.reanchored, true);
    assert.deepStrictEqual(resolution?.pathTail, ['X']);
  });

  test('途中の祖先だけを消した場合も、生存するノードへ追随すること', () => {
    // # P / ## Q / ### X の Q だけを消すと、X は [P, Q, X] から [P, X] へ
    // 移る。消えたのは祖先 Q だけであり、X のピンは追随する。
    const before = ['# P', '', '## Q', '', '### X', ''].join('\n');
    const ledger = createLedger(FILE, 'markdown');
    pinAll(ledger, parseRoot(before), [['X']]);
    const afterRoot = parseRoot(['# P', '', '### X', ''].join('\n'));
    const resolution = resolvePinTargetLenient(afterRoot, ledger.pins[0]);
    assert.ok(resolution);
    assert.strictEqual(resolution?.reanchored, true);
    assert.deepStrictEqual(resolution?.pathTail, ['P', 'X']);
  });

  test('ピン対象自身を消し、同名ノードが別に残る場合は付け替わらないこと', () => {
    // # P / ## X / # X で P 配下の X だけをピン留めし、その X を消す。
    // 残った別ノード X の [X] は旧アンカー [P, X] の一意な候補に見えるが、
    // 祖先 P はまだ存在しており、消えたのは対象自身であるため追随しない。
    const before = ['# P', '', '## X', '', '# X', ''].join('\n');
    const ledger = createLedger(FILE, 'markdown');
    pinAll(ledger, parseRoot(before), [['X', 0]]);
    const afterRoot = parseRoot(['# P', '', '# X', ''].join('\n'));
    const pin = ledger.pins[0];
    assert.strictEqual(resolvePinTargetLenient(afterRoot, pin), undefined);
    assert.deepStrictEqual(
      findUnresolvablePinsLenient(ledger, afterRoot).map((p) => p.label),
      ['A']
    );
  });

  test('同名の親子にピンがあり親を消すと、子のピンは衝突で退役しないこと', () => {
    // # X (ピンA) / ## X (ピンB) で親だけを消す。子は [X] へ繰り上がり、
    // 表示の主張は完全一致の A が勝つが、B の対象ノードは生存している
    // ため、B は退役対象にもならない（退役判定はピン単独の解決で決める）。
    const before = ['# X', '', '## X', ''].join('\n');
    const ledger = createLedger(FILE, 'markdown');
    pinAll(ledger, parseRoot(before), [['X', 0], ['X', 1]]);
    const afterRoot = parseRoot(['## X', ''].join('\n'));
    const resolutions = resolvePinsLenient(ledger, afterRoot);
    assert.strictEqual(resolutions.has('A'), true);
    assert.strictEqual(resolutions.has('B'), false);
    assert.deepStrictEqual(findUnresolvablePinsLenient(ledger, afterRoot), []);
    const retired = retireUnresolvablePinsLenient(ledger, afterRoot, T0);
    assert.deepStrictEqual(retired, []);
    assert.strictEqual(ledger.pins.length, 2);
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

  test('同名ノードの母集団が合体する場合は occurrence を引き継がず、未解決のままにすること', () => {
    // ## X / # P / ## X で、P 配下の X だけをピン留めする。P を消すと
    // 2つの X が [X] の母集団に合体する。ピンの occurrence は旧母集団
    // ([P, X]) の中での番号であり、合体後のどちらの X が対象かは
    // 特定できないため、追随しない（誤った X へ付け替えない）。
    const before = ['## X', '', '# P', '', '## X', ''].join('\n');
    const ledger = createLedger(FILE, 'markdown');
    pinAll(ledger, parseRoot(before), [['X', 1]]);
    const afterRoot = parseRoot(['## X', '', '## X', ''].join('\n'));
    const pin = ledger.pins[0];
    assert.strictEqual(resolvePinTargetLenient(afterRoot, pin), undefined);
    assert.deepStrictEqual(
      findUnresolvablePinsLenient(ledger, afterRoot).map((p) => p.label),
      ['A']
    );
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

  test('親見出しの削除（前に同レベルの見出しがある場合）: 子のピンは前の見出し配下へ付け替わって追随すること', () => {
    // README 型の構成: # T の下に ## A / ## B / ## C が並び、B の子に
    // ### X / ### Y がいる。## B を消すと、Markdown では X と Y は
    // 繰り上がるのではなく直前の ## A の配下に付く（付け替え）。
    // ピンは付け替わった先へ追随し、退役するのは B のピンだけ。
    const before = ['# T', '', '## A', '', '## B', '', '### X', '', '### Y', '', '## C', ''].join('\n');
    const ledger = createLedger(FILE, 'markdown');
    pinAll(ledger, parseRoot(before), [['A'], ['B'], ['X'], ['Y'], ['C']]);
    const afterRoot = parseRoot(['# T', '', '## A', '', '### X', '', '### Y', '', '## C', ''].join('\n'));

    const resolutions = resolvePinsLenient(ledger, afterRoot);
    // ラベルは pinAll の順に A, B, C(X), D(Y), E(C)。
    assert.strictEqual(resolutions.get('A')?.node.name, 'A');
    assert.strictEqual(resolutions.get('A')?.reanchored, false);
    assert.strictEqual(resolutions.has('B'), false);
    assert.strictEqual(resolutions.get('C')?.node.name, 'X');
    assert.strictEqual(resolutions.get('C')?.reanchored, true);
    assert.deepStrictEqual(resolutions.get('C')?.pathTail, ['T', 'A', 'X']);
    assert.strictEqual(resolutions.get('D')?.node.name, 'Y');
    assert.strictEqual(resolutions.get('D')?.reanchored, true);
    assert.deepStrictEqual(resolutions.get('D')?.pathTail, ['T', 'A', 'Y']);
    assert.strictEqual(resolutions.get('E')?.node.name, 'C');
    assert.strictEqual(resolutions.get('E')?.reanchored, false);

    const retired = retireUnresolvablePinsLenient(ledger, afterRoot, T0);
    assert.deepStrictEqual(
      retired.map((pin) => pin.label),
      ['B']
    );
    assert.deepStrictEqual(
      ledger.pins.map((pin) => pin.label),
      ['A', 'C', 'D', 'E']
    );
  });

  test('生存するノードの親見出しの改名: 子のピンは改名後の親へ追随すること', () => {
    // 親の削除による付け替えと、親自身の改名は、木だけからは区別
    // できない。対象ノード自身が生存している以上、子のピンは親の
    // 新しい名前へ追随する（対象自身の改名は従来どおり追随しない）。
    const before = ['# P', '', '## X', ''].join('\n');
    const ledger = createLedger(FILE, 'markdown');
    pinAll(ledger, parseRoot(before), [['X']]);
    const afterRoot = parseRoot(['# Q', '', '## X', ''].join('\n'));
    const resolution = resolvePinTargetLenient(afterRoot, ledger.pins[0]);
    assert.ok(resolution);
    assert.strictEqual(resolution?.reanchored, true);
    assert.deepStrictEqual(resolution?.pathTail, ['Q', 'X']);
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

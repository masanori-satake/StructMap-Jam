import * as assert from 'assert';
import { StructNode } from '../../../core';
import {
  addPin,
  createLedger,
  declareResolved,
  findPin,
  findUnresolvablePins,
  indexForLabel,
  isValidLabel,
  labelForIndex,
  MAX_LABEL_INDEX,
  parseLedger,
  removePin,
  resolvePinTarget,
  resolvePins,
  retirePin,
  retireUnresolvablePins,
  serializeLedger
} from '../../../core/labels';

const T0 = new Date('2026-12-03T00:00:00.000Z');
const T1 = new Date('2026-12-03T01:00:00.000Z');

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
function buildTree(): StructNode {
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
  return node('sample.md', ['sample.md'], 'root', [content, range]);
}

suite('Labels: ラベル系列 Test Suite', () => {
  test('正常系: インデックスからラベルへの決定的変換', () => {
    assert.strictEqual(labelForIndex(0), 'A');
    assert.strictEqual(labelForIndex(1), 'B');
    assert.strictEqual(labelForIndex(25), 'Z');
    assert.strictEqual(labelForIndex(26), 'AA');
    assert.strictEqual(labelForIndex(27), 'AB');
    assert.strictEqual(labelForIndex(51), 'AZ');
    assert.strictEqual(labelForIndex(52), 'BA');
    assert.strictEqual(labelForIndex(701), 'ZZ');
    assert.strictEqual(labelForIndex(702), 'AAA');
  });

  test('正常系: ラベルからインデックスへの逆変換と往復一致', () => {
    assert.strictEqual(indexForLabel('A'), 0);
    assert.strictEqual(indexForLabel('Z'), 25);
    assert.strictEqual(indexForLabel('AA'), 26);
    assert.strictEqual(indexForLabel('BA'), 52);
    for (const index of [0, 3, 25, 26, 100, 701, 702, 5000]) {
      assert.strictEqual(indexForLabel(labelForIndex(index)), index);
    }
  });

  test('異常系: 不正なラベルは -1 を返し、不正なインデックスは例外', () => {
    assert.strictEqual(indexForLabel(''), -1);
    assert.strictEqual(indexForLabel('a'), -1);
    assert.strictEqual(indexForLabel('A1'), -1);
    assert.strictEqual(isValidLabel('AB'), true);
    assert.strictEqual(isValidLabel('aB'), false);
    assert.strictEqual(isValidLabel(3), false);
    assert.throws(() => labelForIndex(-1), RangeError);
    assert.throws(() => labelForIndex(1.5), RangeError);
    assert.throws(() => labelForIndex(MAX_LABEL_INDEX + 1), RangeError);
  });

  test('異常系: カウンター上限を超えた台帳では発行を台帳無変更で拒否すること', () => {
    const ledger = createLedger('docs/spec.md', 'markdown');
    ledger.nextLabelIndex = MAX_LABEL_INDEX + 1;
    assert.throws(
      () => addPin(ledger, { path: ['docs/spec.md', 'a'], occurrence: 0, owner: 'human' }, T0),
      RangeError
    );
    assert.strictEqual(ledger.pins.length, 0);
    assert.strictEqual(ledger.nextLabelIndex, MAX_LABEL_INDEX + 1);
  });
});

suite('Labels: 台帳操作 Test Suite', () => {
  test('正常系: 空の台帳を作成できること', () => {
    const ledger = createLedger('docs/spec.md', 'markdown');
    assert.strictEqual(ledger.version, 1);
    assert.strictEqual(ledger.file, 'docs/spec.md');
    assert.strictEqual(ledger.format, 'markdown');
    assert.strictEqual(ledger.nextLabelIndex, 0);
    assert.deepStrictEqual(ledger.pins, []);
    assert.deepStrictEqual(ledger.retired, []);
  });

  test('正常系: ピン追加でラベルが単調に払い出されること', () => {
    const ledger = createLedger('docs/spec.md', 'markdown');
    const pinA = addPin(
      ledger,
      { path: ['docs/spec.md', 'Content (Markdown)', '設計'], occurrence: 0, owner: 'human', note: 'ここを修正してもらいたい' },
      T0
    );
    const pinB = addPin(
      ledger,
      { path: ['docs/spec.md', 'Content (Markdown)', '実装'], occurrence: 0, owner: 'agent' },
      T0
    );
    assert.strictEqual(pinA.label, 'A');
    assert.strictEqual(pinB.label, 'B');
    assert.strictEqual(pinA.status, 'open');
    assert.strictEqual(pinA.note, 'ここを修正してもらいたい');
    assert.strictEqual(pinB.note, undefined);
    assert.strictEqual(pinA.createdAt, T0.toISOString());
    assert.strictEqual(ledger.nextLabelIndex, 2);
    assert.strictEqual(findPin(ledger, 'A'), pinA);
    assert.strictEqual(findPin(ledger, 'Z'), undefined);
  });

  test('正常系: 削除・退役したラベルは再利用されないこと', () => {
    const ledger = createLedger('docs/spec.md', 'markdown');
    addPin(ledger, { path: ['docs/spec.md', 'a'], occurrence: 0, owner: 'human' }, T0);
    addPin(ledger, { path: ['docs/spec.md', 'b'], occurrence: 0, owner: 'human' }, T0);
    assert.strictEqual(removePin(ledger, 'A'), true);
    assert.strictEqual(retirePin(ledger, 'B', T0), true);
    const pinC = addPin(ledger, { path: ['docs/spec.md', 'c'], occurrence: 0, owner: 'agent' }, T0);
    assert.strictEqual(pinC.label, 'C');
    assert.strictEqual(ledger.pins.length, 1);
    assert.strictEqual(ledger.retired.length, 1);
    assert.strictEqual(ledger.retired[0].label, 'B');
    assert.strictEqual(ledger.retired[0].reason, 'anchor-gone');
  });

  test('正常系: 対応済み申告は状態変更のみでピンは残ること', () => {
    const ledger = createLedger('docs/spec.md', 'markdown');
    addPin(ledger, { path: ['docs/spec.md', 'a'], occurrence: 0, owner: 'human' }, T0);
    assert.strictEqual(declareResolved(ledger, 'A', T1), true);
    const pin = findPin(ledger, 'A');
    assert.ok(pin);
    assert.strictEqual(pin?.status, 'resolvedDeclared');
    assert.strictEqual(pin?.updatedAt, T1.toISOString());
    assert.strictEqual(ledger.pins.length, 1);
  });

  test('異常系: 存在しないラベルへの操作は false を返すこと', () => {
    const ledger = createLedger('docs/spec.md', 'markdown');
    assert.strictEqual(removePin(ledger, 'A'), false);
    assert.strictEqual(declareResolved(ledger, 'A', T0), false);
    assert.strictEqual(retirePin(ledger, 'A', T0), false);
  });
});

suite('Labels: アンカー照合 Test Suite', () => {
  test('正常系: パス＋出現順序で同名兄弟を区別して解決できること', () => {
    const tree = buildTree();
    const ledger = createLedger('docs/spec.md', 'markdown');
    // 台帳側のパス先頭はワークスペース相対パス、木側はファイル名だが、
    // 先頭要素はファイル識別子として照合から外れる。
    const first = addPin(
      ledger,
      { path: ['docs/spec.md', 'Content (Markdown)', '設計', '方針'], occurrence: 0, owner: 'human' },
      T0
    );
    const second = addPin(
      ledger,
      { path: ['docs/spec.md', 'Content (Markdown)', '設計', '方針'], occurrence: 1, owner: 'agent' },
      T0
    );
    const resolved = resolvePins(ledger, tree);
    assert.strictEqual(resolved.size, 2);
    const firstNode = resolved.get(first.label);
    const secondNode = resolved.get(second.label);
    assert.ok(firstNode);
    assert.ok(secondNode);
    assert.notStrictEqual(firstNode, secondNode);
    assert.strictEqual(firstNode?.name, '方針');
    assert.strictEqual(secondNode?.name, '方針');
  });

  test('正常系: 消えたノードのピンは未解決として判定されること', () => {
    const tree = buildTree();
    const ledger = createLedger('docs/spec.md', 'markdown');
    const gone = addPin(
      ledger,
      { path: ['docs/spec.md', 'Content (Markdown)', '削除された節'], occurrence: 0, owner: 'human' },
      T0
    );
    const alive = addPin(
      ledger,
      { path: ['docs/spec.md', 'Content (Markdown)', '実装'], occurrence: 0, owner: 'human' },
      T0
    );
    assert.strictEqual(resolvePinTarget(tree, gone), undefined);
    assert.ok(resolvePinTarget(tree, alive));
    const unresolvable = findUnresolvablePins(ledger, tree);
    assert.deepStrictEqual(
      unresolvable.map((pin) => pin.label),
      [gone.label]
    );
  });

  test('正常系: 未解決ピンを退役記録へ移行できること', () => {
    const tree = buildTree();
    const ledger = createLedger('docs/spec.md', 'markdown');
    const gone = addPin(
      ledger,
      { path: ['docs/spec.md', 'Content (Markdown)', '削除された節'], occurrence: 0, owner: 'human' },
      T0
    );
    addPin(
      ledger,
      { path: ['docs/spec.md', 'Content (Markdown)', '実装'], occurrence: 0, owner: 'human' },
      T0
    );
    const retired = retireUnresolvablePins(ledger, tree, T1);
    assert.deepStrictEqual(
      retired.map((pin) => pin.label),
      [gone.label]
    );
    assert.strictEqual(findPin(ledger, gone.label), undefined);
    assert.strictEqual(ledger.retired.length, 1);
    assert.strictEqual(ledger.retired[0].label, gone.label);
    assert.strictEqual(ledger.retired[0].retiredAt, T1.toISOString());
    assert.strictEqual(ledger.pins.length, 1);
  });

  test('異常系: ルートと範囲ノードはピン対象として解決されないこと', () => {
    const tree = buildTree();
    const ledger = createLedger('docs/spec.md', 'markdown');
    const rootPin = addPin(ledger, { path: ['docs/spec.md'], occurrence: 0, owner: 'human' }, T0);
    const rangePin = addPin(
      ledger,
      { path: ['docs/spec.md', '[50 .. 999]'], occurrence: 0, owner: 'human' },
      T0
    );
    assert.strictEqual(resolvePinTarget(tree, rootPin), undefined);
    assert.strictEqual(resolvePinTarget(tree, rangePin), undefined);
  });
});

suite('Labels: 台帳 JSON 入出力 Test Suite', () => {
  test('正常系: 直列化と読み戻しが往復一致すること', () => {
    const ledger = createLedger('docs/spec.md', 'markdown');
    addPin(
      ledger,
      { path: ['docs/spec.md', 'Content (Markdown)', '設計'], occurrence: 0, owner: 'human', note: 'メモ' },
      T0
    );
    addPin(
      ledger,
      { path: ['docs/spec.md', 'Content (Markdown)', '実装'], occurrence: 0, owner: 'agent' },
      T0
    );
    retirePin(ledger, 'B', T1);
    const text = serializeLedger(ledger);
    const parsed = parseLedger(text);
    assert.deepStrictEqual(parsed, ledger);
  });

  test('正常系: 先頭に BOM が付いた台帳も読み戻せること', () => {
    // 拡張機能自身は BOM を書かないが、Windows のエディタで手編集して
    // 保存された台帳には BOM が付き得るため、防御として受け付ける。
    const ledger = createLedger('docs/spec.md', 'markdown');
    addPin(
      ledger,
      { path: ['docs/spec.md', 'Content (Markdown)', '設計'], occurrence: 0, owner: 'human' },
      T0
    );
    const parsed = parseLedger('\uFEFF' + serializeLedger(ledger));
    assert.deepStrictEqual(parsed, ledger);
  });

  test('異常系: 不正な JSON や形式不一致は undefined を返すこと', () => {
    assert.strictEqual(parseLedger('not json'), undefined);
    assert.strictEqual(parseLedger('[]'), undefined);
    assert.strictEqual(parseLedger('{"version":2}'), undefined);
    const base = {
      version: 1,
      file: 'docs/spec.md',
      format: 'markdown',
      nextLabelIndex: 1,
      pins: [
        {
          label: 'A',
          path: ['docs/spec.md', '設計'],
          occurrence: 0,
          owner: 'human',
          status: 'open',
          createdAt: T0.toISOString(),
          updatedAt: T0.toISOString()
        }
      ],
      retired: [] as unknown[]
    };
    assert.ok(parseLedger(JSON.stringify(base)));
    const badOwner = JSON.parse(JSON.stringify(base));
    badOwner.pins[0].owner = 'someone';
    assert.strictEqual(parseLedger(JSON.stringify(badOwner)), undefined);
    const badStatus = JSON.parse(JSON.stringify(base));
    badStatus.pins[0].status = 'closed';
    assert.strictEqual(parseLedger(JSON.stringify(badStatus)), undefined);
  });

  test('異常系: ラベル重複や再発行につながる台帳は undefined を返すこと', () => {
    const pin = {
      label: 'A',
      path: ['docs/spec.md', '設計'],
      occurrence: 0,
      owner: 'human',
      status: 'open',
      createdAt: T0.toISOString(),
      updatedAt: T0.toISOString()
    };
    const duplicated = {
      version: 1,
      file: 'docs/spec.md',
      format: 'markdown',
      nextLabelIndex: 2,
      pins: [pin, { ...pin, path: ['docs/spec.md', '実装'] }],
      retired: []
    };
    assert.strictEqual(parseLedger(JSON.stringify(duplicated)), undefined);
    const reissuing = {
      version: 1,
      file: 'docs/spec.md',
      format: 'markdown',
      nextLabelIndex: 1,
      pins: [{ ...pin, label: 'B' }],
      retired: []
    };
    assert.strictEqual(parseLedger(JSON.stringify(reissuing)), undefined);
    const retiredDuplicate = {
      version: 1,
      file: 'docs/spec.md',
      format: 'markdown',
      nextLabelIndex: 2,
      pins: [pin],
      retired: [{ label: 'A', reason: 'anchor-gone', retiredAt: T0.toISOString() }]
    };
    assert.strictEqual(parseLedger(JSON.stringify(retiredDuplicate)), undefined);
  });

  test('異常系: カウンターが増加しなくなる nextLabelIndex は undefined を返すこと', () => {
    // 2^53 では nextLabelIndex += 1 が値を変えず、同じラベルを再発行してしまう。
    const stalled = {
      version: 1,
      file: 'docs/spec.md',
      format: 'markdown',
      nextLabelIndex: 9007199254740992,
      pins: [],
      retired: []
    };
    assert.strictEqual(parseLedger(JSON.stringify(stalled)), undefined);
    const atMaxSafe = { ...stalled, nextLabelIndex: Number.MAX_SAFE_INTEGER };
    assert.strictEqual(parseLedger(JSON.stringify(atMaxSafe)), undefined);
    const largeButValid = { ...stalled, nextLabelIndex: 100000 };
    assert.ok(parseLedger(JSON.stringify(largeButValid)));
  });
});

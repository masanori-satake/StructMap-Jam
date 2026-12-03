import * as assert from 'assert';
import { StructNode } from '../../../core';
import {
  addPin,
  applyAgentOp,
  createLedger,
  LabelLedger,
  LabelPin,
  labelForIndex,
  MAX_LEDGER_PINS,
  MAX_LEDGER_RETIRED,
  parseLedger,
  retirePin,
  retireUnresolvablePins,
  serializeLedger
} from '../../../core/labels';

const T0 = new Date('2026-12-03T00:00:00.000Z');

function pinAt(index: number, segment: string): LabelPin {
  return {
    label: labelForIndex(index),
    path: ['a.md', segment],
    occurrence: 0,
    owner: 'human',
    status: 'open',
    createdAt: 't',
    updatedAt: 't'
  };
}

function ledgerWithPins(count: number): LabelLedger {
  const ledger = createLedger('a.md', 'markdown');
  for (let i = 0; i < count; i++) {
    ledger.pins.push(pinAt(i, `s${i}`));
  }
  ledger.nextLabelIndex = count;
  return ledger;
}

function node(name: string, path: string[], children: StructNode[] = []): StructNode {
  return { id: `id-${path.join('/')}`, name, path, nodeType: 'section', children };
}

suite('台帳の保全（保存した台帳は必ず読み直せる）', () => {
  test('ピン数が上限に達した台帳への addPin は台帳を変更せず RangeError を投げる', () => {
    const ledger = ledgerWithPins(MAX_LEDGER_PINS);
    assert.throws(
      () => addPin(ledger, { path: ['a.md', 'extra'], occurrence: 0, owner: 'human' }, T0),
      RangeError,
      '上限到達時の追加は拒否されるはず'
    );
    assert.strictEqual(ledger.pins.length, MAX_LEDGER_PINS, '台帳は変更されないはず');
    assert.strictEqual(ledger.nextLabelIndex, MAX_LEDGER_PINS, '採番カウンタも進まないはず');
    assert.ok(
      parseLedger(serializeLedger(ledger)),
      '上限ちょうどの台帳は保存・再読込できるはず'
    );
  });

  test('ops の pin.add はピン数上限で pin-limit として失敗し、台帳を変更しない', () => {
    const ledger = ledgerWithPins(MAX_LEDGER_PINS);
    const root = node('a.md', ['a.md'], [node('target', ['a.md', 'target'])]);
    root.nodeType = 'root';
    const outcome = applyAgentOp(
      ledger,
      root,
      { op: 'pin.add', file: 'a.md', path: ['a.md', 'target'], occurrence: 0 },
      T0
    );
    assert.deepStrictEqual(outcome, { result: 'failed', reason: 'pin-limit' });
    assert.strictEqual(ledger.pins.length, MAX_LEDGER_PINS);
    assert.ok(parseLedger(serializeLedger(ledger)), '台帳は再読込できるはず');
  });

  test('退役記録が上限を超えると最古の記録から整理され、台帳は再読込できる', () => {
    const ledger = createLedger('a.md', 'markdown');
    for (let i = 0; i < MAX_LEDGER_RETIRED; i++) {
      ledger.retired.push({ label: labelForIndex(i), reason: 'anchor-gone', retiredAt: 't' });
    }
    const lastLabel = labelForIndex(MAX_LEDGER_RETIRED);
    ledger.pins.push(pinAt(MAX_LEDGER_RETIRED, 'gone'));
    ledger.nextLabelIndex = MAX_LEDGER_RETIRED + 1;

    assert.strictEqual(retirePin(ledger, lastLabel, T0), true);
    assert.strictEqual(
      ledger.retired.length,
      MAX_LEDGER_RETIRED,
      '退役記録は上限以内に保たれるはず'
    );
    assert.strictEqual(
      ledger.retired[0].label,
      labelForIndex(1),
      '最古の退役記録が整理されるはず'
    );
    assert.strictEqual(
      ledger.retired[ledger.retired.length - 1].label,
      lastLabel,
      '新しい退役記録は残るはず'
    );
    assert.ok(
      parseLedger(serializeLedger(ledger)),
      '整理後の台帳は保存・再読込できるはず'
    );

    // 整理されたラベルも再発行されない: 払い出しは nextLabelIndex
    // の単調増加のみに依存する。
    const issued = addPin(ledger, { path: ['a.md', 'new'], occurrence: 0, owner: 'agent' }, T0);
    assert.strictEqual(issued.label, labelForIndex(MAX_LEDGER_RETIRED + 1));
  });

  test('退役の一括処理でも退役記録は上限を超えず、台帳は再読込できる', () => {
    const ledger = createLedger('a.md', 'markdown');
    for (let i = 0; i < MAX_LEDGER_RETIRED - 1; i++) {
      ledger.retired.push({ label: labelForIndex(i), reason: 'anchor-gone', retiredAt: 't' });
    }
    const base = MAX_LEDGER_RETIRED - 1;
    for (let j = 0; j < 3; j++) {
      ledger.pins.push(pinAt(base + j, `gone${j}`));
    }
    ledger.nextLabelIndex = base + 3;

    const root = node('a.md', ['a.md'], [node('alive', ['a.md', 'alive'])]);
    root.nodeType = 'root';
    const retired = retireUnresolvablePins(ledger, root, T0);
    assert.strictEqual(retired.length, 3, '解決できないピンはすべて退役するはず');
    assert.strictEqual(ledger.pins.length, 0);
    assert.strictEqual(
      ledger.retired.length,
      MAX_LEDGER_RETIRED,
      '退役記録は上限以内に保たれるはず'
    );
    assert.ok(
      parseLedger(serializeLedger(ledger)),
      '一括退役後の台帳は保存・再読込できるはず'
    );
  });
});

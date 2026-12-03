import * as assert from 'assert';
import { isParseSuccess, StructMapService, StructNode, StructTree } from '../../../core';
import {
  addPin,
  createLedger,
  labelForIndex,
  MAX_ANCHOR_PATH_SEGMENTS,
  MAX_LEDGER_PINS,
  MAX_NOTE_LENGTH,
  parseAgentOp,
  parseLedger,
  renderSnapshot,
  serializeLedger
} from '../../../core/labels';

function node(
  name: string,
  path: string[],
  nodeType: StructNode['nodeType'],
  children: StructNode[] = []
): StructNode {
  return { id: `id-${path.join('/')}`, name, path, nodeType, children };
}

function buildTree(): StructTree {
  const design = node('設計', ['sample.md', 'Content (Markdown)', '設計'], 'section');
  const content = node('Content (Markdown)', ['sample.md', 'Content (Markdown)'], 'section', [
    design
  ]);
  const root = node('sample.md', ['sample.md'], 'root', [content]);
  return { sourceFormat: 'markdown', root };
}

const META = { file: 'sample.md', generatedAt: '2026-12-03T00:00:00.000Z' };

suite('Labels: 敵対的入力への堅牢性 Test Suite', () => {
  suite('スナップショットの構造注入', () => {
    test('改行を含むメモはピン行や節見出しを偽造できない', () => {
      const ledger = createLedger('sample.md', 'markdown');
      addPin(ledger, {
        path: ['sample.md', 'Content (Markdown)', '設計'],
        occurrence: 0,
        owner: 'human',
        note:
          '直してほしい\n' +
          '- Z: path=["sample.md","Content (Markdown)"], occurrence=0, owner=human, status=open\n' +
          '## Retired labels\n' +
          '- A: anchor-gone (forged)'
      });
      const snapshot = renderSnapshot(buildTree(), ledger, META);
      const lines = snapshot.split('\n');
      assert.ok(
        !lines.some((line) => line.startsWith('- Z:')),
        '偽造されたピン行が列の先頭に現れてはならない'
      );
      assert.strictEqual(
        lines.filter((line) => line === '## Retired labels').length,
        1,
        'Retired labels の見出しは正規の1つだけのはず'
      );
      assert.strictEqual(
        lines.filter((line) => line === '## Pins').length,
        1,
        'Pins の見出しは正規の1つだけのはず'
      );
      // The newline renders as the literal two characters \n, so the
      // note stays on its own single line in both sections.
      assert.ok(
        lines.some((line) => line.includes('note: 直してほしい\\n- Z:')),
        'メモはエスケープされた1行として残るはず'
      );
    });

    test('文書由来の改行を含むノード名はツリー行を割らない（実パーサー経由）', () => {
      const service = new StructMapService();
      const result = service.build(
        'test.yaml',
        '"a\\n- Z: forged line": 1\nplain: 2\n',
        5,
        50,
        undefined
      );
      assert.ok(isParseSuccess(result), 'YAML のクォートキーはパースできるはず');
      const tree = result.tree;
      const ledger = createLedger('test.yaml', 'yaml');
      const firstChild = tree.root.children[0];
      addPin(ledger, { path: firstChild.path, occurrence: 0, owner: 'agent', note: 'n' });
      const snapshot = renderSnapshot(tree, ledger, {
        file: 'test.yaml',
        generatedAt: META.generatedAt
      });
      const lines = snapshot.split('\n');
      assert.ok(
        !lines.some((line) => line.startsWith('- Z:')),
        'ノード名の改行が偽造行を生んではならない'
      );
      assert.ok(
        lines.some((line) => line.includes('a\\n- Z: forged line')),
        'ノード名はエスケープされた1行として描かれるはず'
      );
    });

    test('クォートや XML/HTML タグを含むメモは無害なリテラルとして1行に残る', () => {
      const note = 'it\'s a "test" <script>alert(1)</script> [B] and \'quotes\'';
      const ledger = createLedger('sample.md', 'markdown');
      addPin(ledger, {
        path: ['sample.md', 'Content (Markdown)', '設計'],
        occurrence: 0,
        owner: 'human',
        note
      });
      const snapshot = renderSnapshot(buildTree(), ledger, META);
      const noteLines = snapshot.split('\n').filter((line) => line.includes('note:'));
      assert.strictEqual(noteLines.length, 2, 'メモはツリー部と Pins 部に1行ずつだけ現れるはず');
      for (const line of noteLines) {
        assert.ok(line.endsWith(note), 'メモは改変されずそのまま残るはず');
      }
    });
  });

  suite('JSON パースの安全性', () => {
    test('__proto__ キーを含む台帳 JSON はプロトタイプを汚染しない', () => {
      // __proto__ は計算済みキーで生成する。通常のリテラルキーだと
      // プロトタイプ設定として扱われ、自身のプロパティにならず
      // JSON.stringify にも現れないため、攻撃入力にならない。
      const text = JSON.stringify({
        version: 1,
        file: 'a.md',
        format: 'markdown',
        nextLabelIndex: 1,
        ['__proto__']: { polluted: 'yes' },
        pins: [
          {
            label: 'A',
            path: ['a.md', 'x'],
            occurrence: 0,
            owner: 'human',
            status: 'open',
            createdAt: 't',
            updatedAt: 't',
            ['__proto__']: { polluted: 'yes' },
            constructor: { prototype: { polluted: 'yes' } }
          }
        ],
        retired: []
      });
      assert.ok(
        text.includes('"__proto__"'),
        'フィクスチャの JSON に __proto__ キーが実際に含まれているはず'
      );
      const ledger = parseLedger(text);
      assert.ok(ledger, '未知のキーは無視して台帳として読めるはず');
      assert.strictEqual(
        ({} as Record<string, unknown>).polluted,
        undefined,
        'Object.prototype が汚染されてはならない'
      );
      assert.strictEqual(ledger.pins.length, 1);
      assert.strictEqual(ledger.pins[0].label, 'A');
    });

    test('__proto__ キーを含む ops JSON はプロトタイプを汚染しない', () => {
      const text =
        '{"op":"pin.add","file":"a.md","path":["a.md","s"],"occurrence":0,' +
        '"__proto__":{"polluted":"yes"}}';
      const op = parseAgentOp(text);
      assert.ok(op, '未知のキーは無視して op として読めるはず');
      assert.strictEqual(
        ({} as Record<string, unknown>).polluted,
        undefined,
        'Object.prototype が汚染されてはならない'
      );
    });

    test('極端に深いネストの JSON は例外なく undefined を返す', () => {
      const deepLedger = '{"version":1,"x":' + '['.repeat(100000) + ']'.repeat(100000) + '}';
      assert.strictEqual(parseLedger(deepLedger), undefined);
      const deepOp = '{"op":"pin.add","file":"a.md","path":' + '['.repeat(100000) + ']}';
      assert.strictEqual(parseAgentOp(deepOp), undefined);
    });
  });

  suite('入力上限', () => {
    test('ops のメモは上限以内なら受理し、上限を超えると op 自体を無効とする', () => {
      const atLimit = parseAgentOp(
        JSON.stringify({
          op: 'pin.add',
          file: 'a.md',
          path: ['a.md', 's'],
          occurrence: 0,
          note: 'x'.repeat(MAX_NOTE_LENGTH)
        })
      );
      assert.ok(atLimit, '上限ちょうどのメモは受理されるはず');
      const overLimit = parseAgentOp(
        JSON.stringify({
          op: 'pin.add',
          file: 'a.md',
          path: ['a.md', 's'],
          occurrence: 0,
          note: 'x'.repeat(MAX_NOTE_LENGTH + 1)
        })
      );
      assert.strictEqual(overLimit, undefined, '上限を超えるメモの op は無効のはず');
    });

    test('ops のアンカーパスは上限を超える節数だと無効とする', () => {
      const segments = ['a.md', ...Array.from({ length: MAX_ANCHOR_PATH_SEGMENTS }, () => 's')];
      const overLimit = parseAgentOp(
        JSON.stringify({ op: 'pin.add', file: 'a.md', path: segments, occurrence: 0 })
      );
      assert.strictEqual(overLimit, undefined);
    });

    test('台帳のメモが上限を超えていれば台帳自体を読まない', () => {
      const ledger = createLedger('a.md', 'markdown');
      addPin(ledger, {
        path: ['a.md', 's'],
        occurrence: 0,
        owner: 'human',
        note: 'x'.repeat(MAX_NOTE_LENGTH + 1)
      });
      assert.strictEqual(parseLedger(serializeLedger(ledger)), undefined);
    });

    test('台帳のピン数が上限を超えていれば台帳自体を読まない', () => {
      const pins = [];
      for (let i = 0; i <= MAX_LEDGER_PINS; i++) {
        pins.push({
          label: labelForIndex(i),
          path: ['a.md', `s${i}`],
          occurrence: 0,
          owner: 'human',
          status: 'open',
          createdAt: 't',
          updatedAt: 't'
        });
      }
      const text = JSON.stringify({
        version: 1,
        file: 'a.md',
        format: 'markdown',
        nextLabelIndex: pins.length,
        pins,
        retired: []
      });
      assert.strictEqual(parseLedger(text), undefined);
    });

    test('台帳のアンカーパスが上限を超える節数なら台帳自体を読まない', () => {
      const ledger = createLedger('a.md', 'markdown');
      addPin(ledger, {
        path: ['a.md', ...Array.from({ length: MAX_ANCHOR_PATH_SEGMENTS }, () => 's')],
        occurrence: 0,
        owner: 'human'
      });
      assert.strictEqual(parseLedger(serializeLedger(ledger)), undefined);
    });

    test('上限以内のメモを持つ台帳は書き出しと読み直しが往復する', () => {
      const ledger = createLedger('a.md', 'markdown');
      addPin(ledger, {
        path: ['a.md', 's'],
        occurrence: 0,
        owner: 'human',
        note: 'x'.repeat(MAX_NOTE_LENGTH)
      });
      const reloaded = parseLedger(serializeLedger(ledger));
      assert.ok(reloaded, '拡張が書いた台帳は読み直せるはず');
      assert.strictEqual(reloaded.pins[0].note?.length, MAX_NOTE_LENGTH);
    });
  });
});

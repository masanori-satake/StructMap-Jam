import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { StructMapService } from '../../core';
import { MAX_NOTE_LENGTH } from '../../core/labels';
import {
  LedgerStore,
  LedgerTarget,
  ledgerFileNameFor,
} from '../../vscode/labels/LedgerStore';
import { OpsProcessor } from '../../vscode/labels/OpsProcessor';

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'structmap-hardening-'));
}

function removeTempDir(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true });
}

/**
 * A resolver that treats the given folder as the workspace folder,
 * mirroring pinLayer.test.ts, so LedgerStore and OpsProcessor can
 * be exercised against a temp directory.
 */
function resolverFor(folderFsPath: string) {
  return (document: vscode.TextDocument): LedgerTarget | undefined => {
    const uri = document.uri;
    if (!uri) {
      return undefined;
    }
    const relative = path.relative(folderFsPath, uri.fsPath);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) {
      return undefined;
    }
    return {
      folder: {
        uri: vscode.Uri.file(folderFsPath),
        name: path.basename(folderFsPath),
        index: 0,
      } as vscode.WorkspaceFolder,
      relativePath: relative.split(path.sep).join('/'),
    };
  };
}

function createFileDocument(fsPath: string, content: string): vscode.TextDocument {
  return {
    fileName: fsPath,
    uri: vscode.Uri.file(fsPath),
    getText: () => content,
  } as unknown as vscode.TextDocument;
}

suite('Pin layer hardening: size guards', () => {
  let dir: string;
  let filePath: string;
  let document: vscode.TextDocument;
  const content = '{"a": {"b": 1}, "c": 2}';

  setup(() => {
    dir = makeTempDir();
    filePath = path.join(dir, 'data.json');
    fs.writeFileSync(filePath, content, 'utf8');
    document = createFileDocument(filePath, content);
  });

  teardown(() => {
    removeTempDir(dir);
  });

  test('setPinNote refuses a note beyond MAX_NOTE_LENGTH and stores one at the limit', () => {
    const store = new LedgerStore(resolverFor(dir));
    const pin = store.addPin(document, ['a'], 0, 'human', 'json');
    assert.ok(pin, 'ピンは付けられるはず');
    assert.strictEqual(
      store.setPinNote(document, pin.label, 'x'.repeat(MAX_NOTE_LENGTH + 1)),
      false,
      '上限を超えるメモは拒否されるはず'
    );
    assert.strictEqual(
      store.setPinNote(document, pin.label, 'x'.repeat(MAX_NOTE_LENGTH)),
      true,
      '上限ちょうどのメモは保存されるはず'
    );
    // A fresh store re-reads from disk: the refused note is absent,
    // the accepted one round-trips through the ledger parser.
    const reloaded = new LedgerStore(resolverFor(dir)).getLedger(document);
    assert.ok(reloaded, '台帳は読み直せるはず');
    assert.strictEqual(reloaded.pins[0].note?.length, MAX_NOTE_LENGTH);
    store.dispose();
  });

  test('a ledger file beyond the read size guard is treated as no ledger', () => {
    const store = new LedgerStore(resolverFor(dir));
    const pin = store.addPin(document, ['a'], 0, 'human', 'json');
    assert.ok(pin);
    store.dispose();

    // Pad the (otherwise valid) ledger file past the guard size
    // with trailing whitespace, which JSON.parse would tolerate:
    // only the size guard can refuse this file.
    const ledgerPath = path.join(
      dir,
      '.structmap',
      'labels',
      ledgerFileNameFor('data.json')
    );
    const valid = fs.readFileSync(ledgerPath, 'utf8');
    fs.writeFileSync(ledgerPath, valid + ' '.repeat(17 * 1024 * 1024), 'utf8');

    const reloaded = new LedgerStore(resolverFor(dir)).getLedger(document);
    assert.strictEqual(reloaded, undefined, '巨大な台帳ファイルは読まれないはず');
  });

  test('an ops file beyond the size guard fails as too-large without touching the ledger', async () => {
    const store = new LedgerStore(resolverFor(dir));
    store.startWatching();
    const processor = new OpsProcessor({
      ledgerStore: store,
      structMapService: new StructMapService(),
      getLiveTree: () => undefined,
      refresh: () => undefined,
    });
    try {
      const opsDir = path.join(dir, '.structmap', 'ops');
      fs.mkdirSync(opsDir, { recursive: true });
      const bigOp = JSON.stringify({
        op: 'pin.add',
        file: 'data.json',
        path: ['data.json', 'a'],
        occurrence: 0,
        note: 'x'.repeat(9 * 1024 * 1024),
      });
      fs.writeFileSync(path.join(opsDir, '001-big.json'), bigOp, 'utf8');

      const records = await processor.processOpsInFolder(dir);
      assert.strictEqual(records.length, 1);
      assert.strictEqual(records[0].result, 'failed');
      assert.strictEqual(records[0].reason, 'too-large');
      assert.ok(
        !fs.existsSync(path.join(opsDir, '001-big.json')),
        '処理済みの ops ファイルは消費されるはず'
      );
      assert.strictEqual(
        store.getLedger(document),
        undefined,
        '台帳は作られていないはず'
      );
    } finally {
      processor.dispose();
      store.dispose();
    }
  });
});

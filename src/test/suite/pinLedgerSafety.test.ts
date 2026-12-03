import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { StructMapService } from '../../core';
import { serializeLedger, createLedger } from '../../core/labels';
import {
  LedgerStore,
  LedgerTarget,
  ledgerFileNameFor,
} from '../../vscode/labels/LedgerStore';
import { OpsProcessor } from '../../vscode/labels/OpsProcessor';

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'structmap-ledger-safety-'));
}

function removeTempDir(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true });
}

/**
 * A resolver that treats the given folder as the workspace folder,
 * mirroring pinHardening.test.ts.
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

suite('Pin layer safety: unreadable ledgers are never overwritten', () => {
  let dir: string;
  let filePath: string;
  let ledgerPath: string;
  let document: vscode.TextDocument;
  const content = '{"a": {"b": 1}, "c": 2}';

  setup(() => {
    dir = makeTempDir();
    filePath = path.join(dir, 'data.json');
    fs.writeFileSync(filePath, content, 'utf8');
    document = createFileDocument(filePath, content);
    ledgerPath = path.join(
      dir,
      '.structmap',
      'labels',
      ledgerFileNameFor('data.json')
    );
    fs.mkdirSync(path.dirname(ledgerPath), { recursive: true });
  });

  teardown(() => {
    removeTempDir(dir);
  });

  test('a malformed ledger file makes addPin fail and is left byte-identical', () => {
    const malformed = '{ this is not a ledger';
    fs.writeFileSync(ledgerPath, malformed, 'utf8');
    const store = new LedgerStore(resolverFor(dir));
    try {
      const pin = store.addPin(document, ['a'], 0, 'human', 'json');
      assert.strictEqual(pin, undefined, '読めない台帳への追加は失敗するはず');
      assert.strictEqual(
        fs.readFileSync(ledgerPath, 'utf8'),
        malformed,
        '読めない台帳は上書きされず、そのまま残るはず'
      );
    } finally {
      store.dispose();
    }
  });

  test('an oversized ledger file makes addPin fail and is left byte-identical', () => {
    // A valid ledger padded with trailing whitespace past the read
    // guard: JSON.parse would tolerate it, so only the size guard
    // refuses it — and the refusal must not turn into an overwrite.
    const valid = serializeLedger(createLedger('data.json', 'json'));
    const padded = valid + ' '.repeat(17 * 1024 * 1024);
    fs.writeFileSync(ledgerPath, padded, 'utf8');
    const store = new LedgerStore(resolverFor(dir));
    try {
      const pin = store.addPin(document, ['a'], 0, 'human', 'json');
      assert.strictEqual(pin, undefined, '大きすぎる台帳への追加は失敗するはず');
      assert.strictEqual(
        fs.readFileSync(ledgerPath, 'utf8'),
        padded,
        '大きすぎる台帳は上書きされず、そのまま残るはず'
      );
    } finally {
      store.dispose();
    }
  });

  test("another file's ledger at this path makes addPin fail and is left byte-identical", () => {
    const foreign = serializeLedger(createLedger('other.json', 'json'));
    fs.writeFileSync(ledgerPath, foreign, 'utf8');
    const store = new LedgerStore(resolverFor(dir));
    try {
      const pin = store.addPin(document, ['a'], 0, 'human', 'json');
      assert.strictEqual(pin, undefined, '別ファイルの台帳への追加は失敗するはず');
      assert.strictEqual(
        fs.readFileSync(ledgerPath, 'utf8'),
        foreign,
        '別ファイルの台帳は上書きされず、そのまま残るはず'
      );
    } finally {
      store.dispose();
    }
  });

  test('an ops pin.add against an unreadable ledger fails as ledger-unreadable and preserves the file', async () => {
    const malformed = '{ this is not a ledger';
    fs.writeFileSync(ledgerPath, malformed, 'utf8');
    const opsDir = path.join(dir, '.structmap', 'ops');
    fs.mkdirSync(opsDir, { recursive: true });
    const op = JSON.stringify({
      op: 'pin.add',
      file: 'data.json',
      path: ['data.json', 'a'],
      occurrence: 0,
    });

    const store = new LedgerStore(resolverFor(dir));
    store.startWatching();
    const processor = new OpsProcessor({
      ledgerStore: store,
      structMapService: new StructMapService(),
      getLiveTree: () => undefined,
      refresh: () => undefined,
    });
    try {
      fs.writeFileSync(path.join(opsDir, '001-add.json'), op, 'utf8');
      const records = await processor.processOpsInFolder(dir);
      assert.strictEqual(records.length, 1);
      assert.strictEqual(records[0].result, 'failed');
      assert.strictEqual(records[0].reason, 'ledger-unreadable');
      assert.strictEqual(
        fs.readFileSync(ledgerPath, 'utf8'),
        malformed,
        '読めない台帳は ops 経由でも上書きされないはず'
      );
    } finally {
      processor.dispose();
      store.dispose();
    }

    // Contrast: with the unreadable file removed by hand, the same
    // op applies and creates a fresh ledger — the failure above was
    // the unreadability, not the op.
    fs.unlinkSync(ledgerPath);
    const store2 = new LedgerStore(resolverFor(dir));
    store2.startWatching();
    const processor2 = new OpsProcessor({
      ledgerStore: store2,
      structMapService: new StructMapService(),
      getLiveTree: () => undefined,
      refresh: () => undefined,
    });
    try {
      fs.writeFileSync(path.join(opsDir, '002-add.json'), op, 'utf8');
      const records = await processor2.processOpsInFolder(dir);
      assert.strictEqual(records.length, 1);
      assert.strictEqual(records[0].result, 'applied');
      const ledger = store2.getLedger(document);
      assert.ok(ledger, '台帳が新規に作られるはず');
      assert.strictEqual(ledger.pins.length, 1);
    } finally {
      processor2.dispose();
      store2.dispose();
    }
  });
});

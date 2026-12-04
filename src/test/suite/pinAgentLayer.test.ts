import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { StructMapService } from '../../core';
import {
  isStructMapInternalPath,
  LedgerStore,
  LedgerTarget,
  snapshotFileNameFor,
} from '../../vscode/labels/LedgerStore';
import { OpsProcessor } from '../../vscode/labels/OpsProcessor';

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'structmap-agent-'));
}

function removeTempDir(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true });
}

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

suite('Agent layer: snapshot writing through LedgerStore', () => {
  const service = new StructMapService();
  const content = '{"a": {"b": 1}, "c": 2}';
  let dir: string;
  let filePath: string;
  let document: vscode.TextDocument;
  let store: LedgerStore;

  setup(() => {
    dir = makeTempDir();
    filePath = path.join(dir, 'data.json');
    fs.writeFileSync(filePath, content, 'utf8');
    document = createFileDocument(filePath, content);
    store = new LedgerStore(resolverFor(dir));
    // Snapshot publishing is enabled by activation (startWatching),
    // mirroring the production wiring.
    store.startWatching();
  });

  teardown(() => {
    store.dispose();
    removeTempDir(dir);
  });

  function buildTree() {
    const result = service.build(filePath, content);
    assert.ok('tree' in result);
    if (!('tree' in result)) {
      throw new Error('parse failed');
    }
    return result.tree;
  }

  function snapshotPath(): string {
    return path.join(dir, '.structmap', 'snapshot', snapshotFileNameFor('data.json'));
  }

  test('snapshotFileNameFor is deterministic and ends with .md', () => {
    assert.strictEqual(snapshotFileNameFor('docs/spec.md'), snapshotFileNameFor('docs/spec.md'));
    assert.notStrictEqual(snapshotFileNameFor('docs/spec.md'), snapshotFileNameFor('docs/other.md'));
    assert.ok(snapshotFileNameFor('docs/spec.md').endsWith('-spec.md'));
  });

  test('no snapshot is published before the pin layer goes live', () => {
    const dormant = new LedgerStore(resolverFor(dir));
    try {
      dormant.onTreeBuilt(document, buildTree());
      assert.strictEqual(fs.existsSync(snapshotPath()), false);
      assert.strictEqual(fs.existsSync(path.join(dir, '.structmap')), false);
    } finally {
      dormant.dispose();
    }
  });

  test('a snapshot is written on tree build even without a ledger', () => {
    const tree = buildTree();
    store.onTreeBuilt(document, tree);
    assert.ok(fs.existsSync(snapshotPath()));
    const text = fs.readFileSync(snapshotPath(), 'utf8');
    assert.ok(text.includes('- File: data.json'));
    assert.ok(text.includes('- Format: json'));
    assert.ok(text.includes('## Pins\n\n(none)'));
    // No ledger was created as a side effect.
    assert.strictEqual(store.getLedger(document), undefined);
  });

  test('the snapshot reflects pins added after the first build', () => {
    const tree = buildTree();
    store.onTreeBuilt(document, tree);
    store.addPin(document, ['a'], 0, 'human', 'json');
    store.onTreeBuilt(document, tree);
    const text = fs.readFileSync(snapshotPath(), 'utf8');
    assert.ok(text.includes('[A] a : object (pin: human, open)'));
    assert.ok(text.includes('- A: path=["data.json","a"], occurrence=0, owner=human, status=open'));
  });
});

suite('Agent layer: OpsProcessor against a temp workspace', () => {
  const service = new StructMapService();
  const content = '{"a": {"b": 1}, "c": 2}';
  let dir: string;
  let filePath: string;
  let document: vscode.TextDocument;
  let store: LedgerStore;
  let refreshed: boolean;
  let processor: OpsProcessor;

  setup(() => {
    dir = makeTempDir();
    filePath = path.join(dir, 'data.json');
    fs.writeFileSync(filePath, content, 'utf8');
    document = createFileDocument(filePath, content);
    store = new LedgerStore(resolverFor(dir));
    // Snapshot publishing is enabled by activation (startWatching),
    // mirroring the production wiring.
    store.startWatching();
    // A human pin (label A) is already on node "a".
    store.addPin(document, ['a'], 0, 'human', 'json');
    refreshed = false;
    processor = new OpsProcessor({
      ledgerStore: store,
      structMapService: service,
      getLiveTree: () => undefined,
      refresh: () => {
        refreshed = true;
      },
    });
  });

  teardown(() => {
    processor.dispose();
    store.dispose();
    removeTempDir(dir);
  });

  function opsDir(): string {
    return path.join(dir, '.structmap', 'ops');
  }

  function writeOp(name: string, payload: unknown): void {
    fs.mkdirSync(opsDir(), { recursive: true });
    fs.writeFileSync(
      path.join(opsDir(), name),
      typeof payload === 'string' ? payload : JSON.stringify(payload),
      'utf8'
    );
  }

  test('ops are applied, refused, recorded and consumed', async () => {
    writeOp('001-add.json', {
      op: 'pin.add',
      file: 'data.json',
      path: ['data.json', 'c'],
      occurrence: 0,
      note: '見てほしい',
    });
    writeOp('002-remove-human.json', {
      op: 'pin.removeOwn',
      file: 'data.json',
      label: 'A',
    });
    writeOp('003-declare.json', {
      op: 'pin.declareResolved',
      file: 'data.json',
      label: 'A',
    });
    writeOp('004-unknown.json', { op: 'pin.remove', file: 'data.json', label: 'B' });
    writeOp('005-missing-anchor.json', {
      op: 'pin.add',
      file: 'data.json',
      path: ['data.json', 'zzz'],
      occurrence: 0,
    });
    // A temp file still being written must be left alone.
    writeOp('.tmp-skip.json', {
      op: 'pin.add',
      file: 'data.json',
      path: ['data.json', 'a'],
      occurrence: 0,
    });

    const records = await processor.processOpsInFolder(dir);
    assert.strictEqual(records.length, 5);
    const byFile = new Map(records.map((record) => [record.opFile, record]));
    assert.strictEqual(byFile.get('001-add.json')?.result, 'applied');
    assert.strictEqual(byFile.get('001-add.json')?.label, 'B');
    // The human's pin cannot be removed by the agent.
    assert.strictEqual(byFile.get('002-remove-human.json')?.result, 'rejected');
    assert.strictEqual(byFile.get('002-remove-human.json')?.reason, 'ownership');
    assert.strictEqual(byFile.get('003-declare.json')?.result, 'applied');
    assert.strictEqual(byFile.get('004-unknown.json')?.result, 'failed');
    assert.strictEqual(byFile.get('004-unknown.json')?.reason, 'invalid-op');
    assert.strictEqual(byFile.get('005-missing-anchor.json')?.result, 'failed');
    assert.strictEqual(byFile.get('005-missing-anchor.json')?.reason, 'anchor-not-found');

    // Processed op files are consumed; the temp file remains.
    assert.deepStrictEqual(fs.readdirSync(opsDir()), ['.tmp-skip.json']);

    // The ledger shows: A declared handled (not removed), B added
    // by the agent with its note.
    const ledger = store.getLedger(document);
    assert.ok(ledger);
    assert.strictEqual(ledger.pins.length, 2);
    const pinA = ledger.pins.find((pin) => pin.label === 'A');
    assert.ok(pinA);
    assert.strictEqual(pinA.status, 'resolvedDeclared');
    const pinB = ledger.pins.find((pin) => pin.label === 'B');
    assert.ok(pinB);
    assert.strictEqual(pinB.owner, 'agent');
    assert.strictEqual(pinB.note, '見てほしい');

    // Outcomes were recorded for the agent's next read.
    const resultLines = fs
      .readFileSync(path.join(dir, '.structmap', 'ops-result.jsonl'), 'utf8')
      .trim()
      .split('\n')
      .map((line) => JSON.parse(line) as { opFile: string; result: string });
    assert.strictEqual(resultLines.length, 5);
    assert.strictEqual(
      resultLines.find((line) => line.opFile === '002-remove-human.json')?.result,
      'rejected'
    );

    // The snapshot now shows the agent's pin, and the tree refresh
    // was requested.
    const snapshot = fs.readFileSync(
      path.join(dir, '.structmap', 'snapshot', snapshotFileNameFor('data.json')),
      'utf8'
    );
    assert.ok(snapshot.includes('[B] c : number (pin: agent, open)'));
    assert.strictEqual(refreshed, true);
  });

  test('an ops file with a UTF-8 BOM is parsed and applied', async () => {
    // An agent writing the op file with Windows PowerShell's
    // `Set-Content -Encoding UTF8` produces a leading BOM; the op
    // must still be understood and applied.
    writeOp(
      '001-bom-add.json',
      '\uFEFF' +
        JSON.stringify({
          op: 'pin.add',
          file: 'data.json',
          path: ['data.json', 'c'],
          occurrence: 0,
          note: 'BOM 付きで書かれた操作',
        })
    );
    const records = await processor.processOpsInFolder(dir);
    assert.strictEqual(records.length, 1);
    assert.strictEqual(records[0].result, 'applied');
    assert.strictEqual(records[0].label, 'B');
    const ledger = store.getLedger(document);
    assert.ok(ledger);
    const pinB = ledger.pins.find((pin) => pin.label === 'B');
    assert.ok(pinB);
    assert.strictEqual(pinB.owner, 'agent');
    assert.strictEqual(pinB.note, 'BOM 付きで書かれた操作');
    assert.deepStrictEqual(fs.readdirSync(opsDir()), []);
  });

  test('an op for a missing target file fails without side effects', async () => {
    writeOp('001-add.json', {
      op: 'pin.add',
      file: 'missing.json',
      path: ['missing.json', 'x'],
      occurrence: 0,
    });
    const records = await processor.processOpsInFolder(dir);
    assert.strictEqual(records.length, 1);
    assert.strictEqual(records[0].result, 'failed');
    assert.strictEqual(records[0].reason, 'target-not-found');
    assert.deepStrictEqual(fs.readdirSync(opsDir()), []);
    // The existing ledger is untouched.
    assert.strictEqual(store.getLedger(document)?.pins.length, 1);
  });
});

suite('Agent layer: the .structmap working folder is never a target', () => {
  const service = new StructMapService();
  let dir: string;
  let store: LedgerStore;

  setup(() => {
    dir = makeTempDir();
    store = new LedgerStore(resolverFor(dir));
    // Snapshot publishing is enabled by activation (startWatching),
    // mirroring the production wiring.
    store.startWatching();
  });

  teardown(() => {
    store.dispose();
    removeTempDir(dir);
  });

  test('isStructMapInternalPath matches only the workspace-root working folder', () => {
    assert.strictEqual(isStructMapInternalPath('.structmap'), true);
    assert.strictEqual(isStructMapInternalPath('.structmap/snapshot/x.md'), true);
    assert.strictEqual(isStructMapInternalPath('.structmap/labels/x.json'), true);
    assert.strictEqual(isStructMapInternalPath('docs/spec.md'), false);
    assert.strictEqual(isStructMapInternalPath('.structmap.md'), false);
    assert.strictEqual(isStructMapInternalPath('sub/.structmap/x.md'), false);
  });

  test('displaying a snapshot publishes no snapshot of it and applies no pins', () => {
    // A snapshot file already exists in the working folder, as it
    // does when the user browses .structmap/snapshot in the editor.
    const snapshotDir = path.join(dir, '.structmap', 'snapshot');
    fs.mkdirSync(snapshotDir, { recursive: true });
    const snapName = snapshotFileNameFor('data.json');
    const snapPath = path.join(snapshotDir, snapName);
    const snapContent = '# Snapshot\n## Tree\nbody';
    fs.writeFileSync(snapPath, snapContent, 'utf8');
    const document = createFileDocument(snapPath, snapContent);
    const result = service.build(snapPath, snapContent);
    assert.ok('tree' in result);
    if (!('tree' in result)) {
      throw new Error('parse failed');
    }

    store.onTreeBuilt(document, result.tree);

    // The folder still holds exactly the original snapshot: no
    // snapshot-of-a-snapshot was published (2.0.13 regression).
    assert.deepStrictEqual(fs.readdirSync(snapshotDir), [snapName]);
    // The pin layer does not apply to the file at all: no ledger is
    // read or created, no pins resolve, and adding a pin is a no-op.
    assert.strictEqual(store.getLedger(document), undefined);
    assert.strictEqual(store.getNodePins(document, result.tree.root), undefined);
    assert.strictEqual(
      store.addPin(document, ['Snapshot'], 0, 'human', 'markdown'),
      undefined
    );
    assert.strictEqual(fs.existsSync(path.join(dir, '.structmap', 'labels')), false);
  });

  test('writeSnapshotForTree refuses a working-folder target given directly', () => {
    // The ops processor publishes snapshots for explicit targets,
    // bypassing document target resolution; the write itself must
    // refuse the working folder.
    const content = '{"a": 1}';
    const result = service.build('data.json', content);
    assert.ok('tree' in result);
    if (!('tree' in result)) {
      throw new Error('parse failed');
    }
    const target: LedgerTarget = {
      folder: {
        uri: vscode.Uri.file(dir),
        name: path.basename(dir),
        index: 0,
      } as vscode.WorkspaceFolder,
      relativePath: '.structmap/snapshot/x.md',
    };
    store.writeSnapshotForTree(target, result.tree, undefined);
    assert.strictEqual(fs.existsSync(path.join(dir, '.structmap')), false);
  });
});

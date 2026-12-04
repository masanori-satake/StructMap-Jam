import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { StructMapService, StructNode } from '../../core';
import { LabelPin } from '../../core/labels';
import {
  ensureStructMapGitignore,
  LedgerStore,
  LedgerTarget,
  ledgerFileNameFor,
  STRUCTMAP_GITIGNORE,
} from '../../vscode/labels/LedgerStore';
import { registerPinCommands } from '../../vscode/labels/pinCommands';
import {
  PinDecorationSource,
  StructMapTreeProvider,
  StructTreeItem,
} from '../../vscode/providers/StructMapTreeProvider';

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'structmap-pins-'));
}

function removeTempDir(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true });
}

/**
 * A resolver that treats the given folder as the workspace folder,
 * so LedgerStore can be exercised against a temp directory without
 * opening a real workspace.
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

function findNode(root: StructNode, name: string): StructNode | undefined {
  if (root.name === name) {
    return root;
  }
  for (const child of root.children) {
    const found = findNode(child, name);
    if (found) {
      return found;
    }
  }
  return undefined;
}

suite('Pin layer: ledger file naming and .gitignore', () => {
  test('ledgerFileNameFor is deterministic and distinguishes paths', () => {
    assert.strictEqual(
      ledgerFileNameFor('docs/spec.md'),
      ledgerFileNameFor('docs/spec.md')
    );
    assert.notStrictEqual(
      ledgerFileNameFor('docs/spec.md'),
      ledgerFileNameFor('docs/other.md')
    );
    assert.ok(ledgerFileNameFor('docs/spec.md').endsWith('-spec.md.json'));
  });

  test('ensureStructMapGitignore drops a self-ignoring .gitignore into the folder', () => {
    const dir = makeTempDir();
    try {
      ensureStructMapGitignore(dir);
      const written = fs.readFileSync(path.join(dir, '.gitignore'), 'utf8');
      assert.strictEqual(written, STRUCTMAP_GITIGNORE);
      assert.ok(written.split(/\r?\n/).includes('*'));
    } finally {
      removeTempDir(dir);
    }
  });

  test('ensureStructMapGitignore never overwrites an existing .gitignore', () => {
    const dir = makeTempDir();
    try {
      const own = '# my own rules\n';
      fs.writeFileSync(path.join(dir, '.gitignore'), own, 'utf8');
      ensureStructMapGitignore(dir);
      assert.strictEqual(
        fs.readFileSync(path.join(dir, '.gitignore'), 'utf8'),
        own
      );
    } finally {
      removeTempDir(dir);
    }
  });
});

suite('Pin layer: LedgerStore against a temp workspace', () => {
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
  });

  teardown(() => {
    store.dispose();
    removeTempDir(dir);
  });

  function readLedgerFile(): { pins: unknown[]; retired: unknown[] } {
    const labelsDir = path.join(dir, '.structmap', 'labels');
    const files = fs.readdirSync(labelsDir);
    assert.strictEqual(files.length, 1);
    return JSON.parse(fs.readFileSync(path.join(labelsDir, files[0]), 'utf8'));
  }

  test('addPin writes the ledger under .structmap/labels and hides the folder via its own .gitignore', () => {
    const pin = store.addPin(document, ['a'], 0, 'human', 'json');
    assert.ok(pin);
    assert.strictEqual(pin.label, 'A');
    assert.deepStrictEqual(pin.path, ['data.json', 'a']);
    assert.strictEqual(pin.owner, 'human');

    const onDisk = readLedgerFile() as unknown as {
      file: string;
      pins: Array<{ label: string }>;
    };
    assert.strictEqual(onDisk.file, 'data.json');
    assert.strictEqual(onDisk.pins.length, 1);
    assert.strictEqual(onDisk.pins[0].label, 'A');

    const inner = fs.readFileSync(
      path.join(dir, '.structmap', '.gitignore'),
      'utf8'
    );
    assert.ok(inner.split(/\r?\n/).includes('*'));
    assert.ok(!fs.existsSync(path.join(dir, '.gitignore')));
  });

  test('addPin leaves an existing workspace .gitignore untouched', () => {
    const own = 'node_modules\n*.log\n';
    fs.writeFileSync(path.join(dir, '.gitignore'), own, 'utf8');
    const pin = store.addPin(document, ['a'], 0, 'human', 'json');
    assert.ok(pin);
    assert.strictEqual(
      fs.readFileSync(path.join(dir, '.gitignore'), 'utf8'),
      own
    );
  });

  test('an existing ledger folder without an inner .gitignore gains one on access', () => {
    // Simulate a folder created by 2.0.0–2.0.2: a ledger exists,
    // the workspace .gitignore carries the line those versions
    // appended, and .structmap/ has no .gitignore of its own.
    const pin = store.addPin(document, ['a'], 0, 'human', 'json');
    assert.ok(pin);
    fs.rmSync(path.join(dir, '.structmap', '.gitignore'), { force: true });
    const legacyRoot = '.structmap/\n';
    fs.writeFileSync(path.join(dir, '.gitignore'), legacyRoot, 'utf8');

    // A fresh store (empty cache) reading the existing ledger
    // backfills the inner .gitignore, and leaves the workspace
    // .gitignore — including the line appended by the old
    // versions — exactly as it was.
    const reopened = new LedgerStore(resolverFor(dir));
    try {
      const result = service.build(filePath, content);
      assert.ok('tree' in result);
      if (!('tree' in result)) {
        return;
      }
      const byNode = reopened.getNodePins(document, result.tree.root);
      assert.ok(byNode);
      const inner = fs.readFileSync(
        path.join(dir, '.structmap', '.gitignore'),
        'utf8'
      );
      assert.ok(inner.split(/\r?\n/).includes('*'));
      assert.strictEqual(
        fs.readFileSync(path.join(dir, '.gitignore'), 'utf8'),
        legacyRoot
      );
    } finally {
      reopened.dispose();
    }
  });

  test('getNodePins maps pins onto the parsed tree nodes', () => {
    store.addPin(document, ['a'], 0, 'human', 'json');
    const result = service.build(filePath, content);
    assert.ok('tree' in result);
    if (!('tree' in result)) {
      return;
    }
    const byNode = store.getNodePins(document, result.tree.root);
    assert.ok(byNode);
    const aNode = findNode(result.tree.root, 'a');
    const cNode = findNode(result.tree.root, 'c');
    assert.ok(aNode && cNode);
    assert.strictEqual(byNode.get(aNode)?.label, 'A');
    assert.strictEqual(byNode.has(cNode), false);
  });

  test('setPinNote and removePin update the stored ledger', () => {
    const pin = store.addPin(document, ['a'], 0, 'human', 'json');
    assert.ok(pin);
    assert.strictEqual(store.setPinNote(document, 'A', 'fix this'), true);
    assert.strictEqual(store.getLedger(document)?.pins[0].note, 'fix this');
    assert.strictEqual(store.setPinNote(document, 'ZZ', 'nope'), false);

    assert.strictEqual(store.removePin(document, 'A'), true);
    assert.strictEqual(store.getLedger(document)?.pins.length, 0);
    assert.strictEqual(store.removePin(document, 'A'), false);
  });

  test('unresolvable pins retire on save (not on resolution) and their labels are not reissued', () => {
    // 仕様変更 (2.0.8): 退役は編集中の解決時ではなく保存時に決める。
    // 編集中のアンカー消失は Undo で戻り得る一時状態であり、その間に
    // 退役させると Undo してもピンが復活しなかった。
    store.addPin(document, ['a'], 0, 'human', 'json');
    store.addPin(document, ['missing'], 0, 'human', 'json');

    const result = service.build(filePath, content);
    assert.ok('tree' in result);
    if (!('tree' in result)) {
      return;
    }
    // 解決時: 未解決のピンはどのノードにも付かないが、台帳には残る。
    const byNode = store.getNodePins(document, result.tree.root);
    assert.ok(byNode);
    assert.strictEqual(byNode.size, 1);
    let ledger = store.getLedger(document);
    assert.ok(ledger);
    assert.deepStrictEqual(
      ledger.pins.map((p) => p.label),
      ['A', 'B']
    );
    assert.deepStrictEqual(ledger.retired, []);

    // 保存時: 本当に消えたピンのみが退役する。
    const retired = store.retireUnresolvablePinsOnSave(document, result.tree.root);
    assert.deepStrictEqual(
      retired.map((p) => p.label),
      ['B']
    );
    ledger = store.getLedger(document);
    assert.ok(ledger);
    assert.deepStrictEqual(
      ledger.pins.map((p) => p.label),
      ['A']
    );
    assert.deepStrictEqual(
      ledger.retired.map((r) => r.label),
      ['B']
    );

    const third = store.addPin(document, ['c'], 0, 'agent', 'json');
    assert.strictEqual(third?.label, 'C');
  });

  test('a failed settlement save is retried after cache invalidation, from the kept ledger', () => {
    // 回帰 (2.0.9): 保存時処理の書き込みが失敗し、不完全な JSON が
    // 台帳ファイルに残った状態でファイル変更通知がキャッシュを
    // 無効化すると、次回の保存時処理は loadLedger の undefined で
    // 早期終了し、未保存分の再試行条件に到達しなかった。その結果、
    // 未保存の変更 (退役) は二度と書き込まれず、そのファイル
    // のピンは読めないまま残った。
    store.addPin(document, ['a'], 0, 'human', 'json');
    store.addPin(document, ['missing'], 0, 'human', 'json');
    const result = service.build(filePath, content);
    assert.ok('tree' in result);
    if (!('tree' in result)) {
      return;
    }
    const ledgerPath = path.join(
      dir,
      '.structmap',
      'labels',
      ledgerFileNameFor('data.json')
    );

    // 保存を失敗させる。台帳ファイルの場所をディレクトリに置き
    // 換えると writeFileSync が EISDIR で失敗する。これは root
    // 実行でも再現できる (権限不足は root では模倣できない)。
    fs.rmSync(ledgerPath);
    fs.mkdirSync(ledgerPath);
    const retired = store.retireUnresolvablePinsOnSave(
      document,
      result.tree.root
    );
    assert.deepStrictEqual(
      retired.map((p) => p.label),
      ['B']
    );

    // 失敗した書き込みが残した不完全な JSON と、ファイル変更
    // 通知によるキャッシュ無効化を再現する (onFileEvent の状態
    // への効果は cache.delete のみ)。
    fs.rmSync(ledgerPath, { recursive: true, force: true });
    fs.writeFileSync(
      ledgerPath,
      '{"file":"data.json","pins":[{"label":"A"',
      'utf8'
    );
    (store as unknown as { cache: Map<string, unknown> }).cache.delete(
      ledgerPath
    );

    // 保持された未保存の内容から、ピンは読み直せる。
    const ledger = store.getLedger(document);
    assert.ok(ledger, '未保存の台帳が読み直せるはず');
    assert.deepStrictEqual(
      ledger.pins.map((p) => p.label),
      ['A']
    );
    assert.deepStrictEqual(
      ledger.retired.map((r) => r.label),
      ['B']
    );

    // 次回の保存時処理で書き込みが再試行され、台帳ファイルが
    // 退役済みの内容で回復する。
    const retiredAgain = store.retireUnresolvablePinsOnSave(
      document,
      result.tree.root
    );
    assert.deepStrictEqual(retiredAgain, []);
    const onDisk = readLedgerFile() as unknown as {
      pins: Array<{ label: string }>;
      retired: Array<{ label: string }>;
    };
    assert.deepStrictEqual(
      onDisk.pins.map((p) => p.label),
      ['A']
    );
    assert.deepStrictEqual(
      onDisk.retired.map((r) => r.label),
      ['B']
    );
  });

  test('documents outside the resolved workspace get no pins and no writes', () => {
    const outside = createFileDocument(
      path.join(os.tmpdir(), 'elsewhere.json'),
      content
    );
    assert.strictEqual(store.addPin(outside, ['a'], 0, 'human', 'json'), undefined);
    assert.strictEqual(fs.existsSync(path.join(dir, '.structmap')), false);
  });
});

suite('Pin layer: heading deletion, re-parenting and undo (Markdown)', () => {
  const service = new StructMapService();
  const original = ['# P', '', '## X', '', '## Y', '', '# Q', ''].join('\n');
  const parentDeleted = ['## X', '', '## Y', '', '# Q', ''].join('\n');
  let dir: string;
  let filePath: string;
  let document: vscode.TextDocument;
  let store: LedgerStore;

  setup(() => {
    dir = makeTempDir();
    filePath = path.join(dir, 'doc.md');
    fs.writeFileSync(filePath, original, 'utf8');
    document = createFileDocument(filePath, original);
    store = new LedgerStore(resolverFor(dir));
    // A=P, B=X (P 配下), C=Y (P 配下), D=Q
    store.addPin(document, ['P'], 0, 'human', 'markdown');
    store.addPin(document, ['P', 'X'], 0, 'human', 'markdown');
    store.addPin(document, ['P', 'Y'], 0, 'human', 'markdown');
    store.addPin(document, ['Q'], 0, 'human', 'markdown');
  });

  teardown(() => {
    store.dispose();
    removeTempDir(dir);
  });

  function rootOf(text: string): StructNode {
    const result = service.build(filePath, text);
    assert.ok('tree' in result);
    if (!('tree' in result)) {
      throw new Error('parse failed');
    }
    return result.tree.root;
  }

  test('deleting a parent heading retires nothing while editing; child pins follow to their promoted nodes', () => {
    const byNode = store.getNodePins(document, rootOf(parentDeleted));
    assert.ok(byNode);
    // P のピンだけが付かず、X・Y・Q のピンは繰り上がったノードに付く。
    assert.strictEqual(byNode.size, 3);
    const labels = [...byNode.values()].map((pin) => pin.label).sort();
    assert.deepStrictEqual(labels, ['B', 'C', 'D']);

    // 台帳は書き換えない: ピンは4つとも残り、アンカーも元のまま
    // である。追随は表示と保存時の退役判定だけに効き、アンカーへは
    // 決して書き戻さない（だからこそ、保存の前後を問わず Undo で
    // 本文が戻ればピンはそのまま復活する）。
    const ledger = store.getLedger(document);
    assert.ok(ledger);
    assert.strictEqual(ledger.pins.length, 4);
    assert.deepStrictEqual(ledger.retired, []);
    assert.deepStrictEqual(
      ledger.pins.find((p) => p.label === 'B')?.path,
      ['doc.md', 'P', 'X']
    );
    assert.deepStrictEqual(
      ledger.pins.find((p) => p.label === 'C')?.path,
      ['doc.md', 'P', 'Y']
    );
  });

  test('undoing the deletion restores every pin, including the deleted heading\u2019s own', () => {
    // 削除後の状態で一度解決し（ピンは消えていない）、その後 Undo で
    // 原文に戻すと、元アンカーがそのまま完全一致して全ピンが戻る。
    store.getNodePins(document, rootOf(parentDeleted));
    const byNode = store.getNodePins(document, rootOf(original));
    assert.ok(byNode);
    assert.strictEqual(byNode.size, 4);
    const ledger = store.getLedger(document);
    assert.ok(ledger);
    assert.strictEqual(ledger.pins.length, 4);
    assert.deepStrictEqual(ledger.retired, []);
    assert.deepStrictEqual(
      ledger.pins.find((p) => p.label === 'B')?.path,
      ['doc.md', 'P', 'X']
    );
  });

  test('saving with the parent heading gone retires only the parent pin and keeps the stored anchors', () => {
    const root = rootOf(parentDeleted);
    const retired = store.retireUnresolvablePinsOnSave(document, root);
    assert.deepStrictEqual(
      retired.map((pin) => pin.label),
      ['A']
    );
    const ledger = store.getLedger(document);
    assert.ok(ledger);
    assert.deepStrictEqual(
      ledger.pins.map((p) => p.label),
      ['B', 'C', 'D']
    );
    assert.deepStrictEqual(
      ledger.retired.map((r) => r.label),
      ['A']
    );
    // 仕様変更 (2.0.11): 保存時にもアンカーは書き換えない。アンカーは
    // ピンが生まれた場所のまま固定し、追随は解決のたびに元アンカー
    // から計算する。書き換えていた 2.0.8〜2.0.10 では、保存後に
    // Undo すると書き換え済みアンカーが元に戻った本文で解決できず、
    // 追随して残ったはずのピンまで退役した（実機の項目6再確認で判明）。
    assert.deepStrictEqual(
      ledger.pins.find((p) => p.label === 'B')?.path,
      ['doc.md', 'P', 'X']
    );
    assert.deepStrictEqual(
      ledger.pins.find((p) => p.label === 'C')?.path,
      ['doc.md', 'P', 'Y']
    );
    // 保存後も、追随したピンは繰り上がったノードに付き続ける。
    const byNode = store.getNodePins(document, root);
    assert.ok(byNode);
    assert.strictEqual(byNode.size, 3);
  });

  test('undoing a saved deletion restores the followed pins at the next save', () => {
    // 回帰 (2.0.11): 親見出しを消して保存した後、Undo で本文を戻して
    // 再び保存すると、追随していた子ピンが退役してしまった。
    const retiredOnDelete = store.retireUnresolvablePinsOnSave(
      document,
      rootOf(parentDeleted)
    );
    assert.deepStrictEqual(
      retiredOnDelete.map((pin) => pin.label),
      ['A']
    );
    const retiredOnUndo = store.retireUnresolvablePinsOnSave(
      document,
      rootOf(original)
    );
    assert.deepStrictEqual(retiredOnUndo, []);
    const ledger = store.getLedger(document);
    assert.ok(ledger);
    assert.deepStrictEqual(
      ledger.pins.map((p) => p.label),
      ['B', 'C', 'D']
    );
    assert.deepStrictEqual(
      ledger.retired.map((r) => r.label),
      ['A']
    );
    const byNode = store.getNodePins(document, rootOf(original));
    assert.ok(byNode);
    assert.strictEqual(byNode.size, 3);
  });
});

suite('Pin layer: provider decoration', () => {
  const service = new StructMapService();

  function createMockEditor(fileName: string, content: string): vscode.TextEditor {
    return {
      document: {
        fileName,
        getText: () => content,
      } as vscode.TextDocument,
    } as vscode.TextEditor;
  }

  function fakePin(overrides: Partial<LabelPin>): LabelPin {
    return {
      label: 'A',
      path: ['doc.md', 'Content (Markdown)', 'Title'],
      occurrence: 0,
      owner: 'human',
      status: 'open',
      createdAt: '2026-12-03T00:00:00.000Z',
      updatedAt: '2026-12-03T00:00:00.000Z',
      ...overrides,
    };
  }

  function providerWithPin(
    pin: LabelPin,
    targetName: string
  ): StructMapTreeProvider {
    const mockEditor = createMockEditor('doc.md', '# Title\n## Sub');
    const source: PinDecorationSource = {
      getNodePins: (_document, root) => {
        const node = findNode(root, targetName);
        return node ? new Map([[node, pin]]) : new Map();
      },
    };
    return new StructMapTreeProvider(service, () => mockEditor, undefined, source);
  }

  test('a pinned node shows the label prefix, bookmark icon, and pinned context value', () => {
    const provider = providerWithPin(fakePin({}), 'Title');
    const rootItem = (provider.getChildren() as StructTreeItem[])[0];
    const titleItem = (provider.getChildren(rootItem) as StructTreeItem[])[0];

    assert.strictEqual(titleItem.label, '[A] Title');
    assert.strictEqual((titleItem.iconPath as vscode.ThemeIcon).id, 'bookmark');
    assert.strictEqual(titleItem.contextValue, 'structMapPinnedNodeItem');
    assert.strictEqual(titleItem.pin?.label, 'A');
    // The description (value display) is not touched by decoration.
    assert.strictEqual(titleItem.description, undefined);
  });

  test('a resolved-declared pin shows the (done) suffix and a check icon', () => {
    const provider = providerWithPin(
      fakePin({ status: 'resolvedDeclared', owner: 'human' }),
      'Title'
    );
    const rootItem = (provider.getChildren() as StructTreeItem[])[0];
    const titleItem = (provider.getChildren(rootItem) as StructTreeItem[])[0];

    assert.strictEqual(titleItem.label, '[A] Title (done)');
    assert.strictEqual((titleItem.iconPath as vscode.ThemeIcon).id, 'check');
    assert.ok(String(titleItem.tooltip).includes('Pin A'));
  });

  test('root and unpinned nodes keep their existing context values', () => {
    const provider = providerWithPin(fakePin({}), 'Title');
    const rootItem = (provider.getChildren() as StructTreeItem[])[0];
    assert.strictEqual(rootItem.contextValue, 'structMapUnpinnableNodeItem');

    const titleItem = (provider.getChildren(rootItem) as StructTreeItem[])[0];
    const subItem = (provider.getChildren(titleItem) as StructTreeItem[]).find(
      (item) => item.node?.name === 'Sub'
    );
    assert.ok(subItem);
    assert.strictEqual(subItem.contextValue, 'structMapNodeItem');
    assert.strictEqual(subItem.label, 'Sub');
  });

  test('computePinAnchor distinguishes same-named siblings by occurrence', () => {
    const mockEditor = createMockEditor(
      'doc.md',
      '# Guide\n## Setup\n## Setup\n'
    );
    const provider = new StructMapTreeProvider(service, () => mockEditor);
    const rootItem = (provider.getChildren() as StructTreeItem[])[0];
    const guideItem = (provider.getChildren(rootItem) as StructTreeItem[])[0];
    const setups = provider.getChildren(guideItem) as StructTreeItem[];
    assert.strictEqual(setups.length, 2);

    const first = provider.computePinAnchor(setups[0].node!);
    const second = provider.computePinAnchor(setups[1].node!);
    assert.deepStrictEqual(first?.pathTail, ['Guide', 'Setup']);
    assert.strictEqual(first?.occurrence, 0);
    assert.strictEqual(second?.occurrence, 1);
    // The root node is not pinnable and has no anchor.
    assert.strictEqual(provider.computePinAnchor(rootItem.node!), undefined);
  });
});

suite('Pin layer: pin commands', () => {
  const service = new StructMapService();
  const content = '{"a": {"b": 1}, "c": 2}';
  let dir: string;
  let filePath: string;
  let store: LedgerStore;

  setup(() => {
    dir = makeTempDir();
    filePath = path.join(dir, 'data.json');
    fs.writeFileSync(filePath, content, 'utf8');
    store = new LedgerStore(resolverFor(dir));
  });

  teardown(() => {
    store.dispose();
    removeTempDir(dir);
  });

  test('pinNode adds a human pin with the optional note; unpinNode removes it', async () => {
    const document = createFileDocument(filePath, content);
    const mockEditor = { document } as unknown as vscode.TextEditor;
    const provider = new StructMapTreeProvider(
      service,
      () => mockEditor,
      undefined,
      store
    );

    const rootItem = (provider.getChildren() as StructTreeItem[])[0];
    const children = provider.getChildren(rootItem) as StructTreeItem[];
    const aItem = children.find((item) => item.node?.name === 'a');
    assert.ok(aItem);
    assert.strictEqual(aItem.label, 'a : object');

    let selection: StructTreeItem[] = [aItem];
    const treeView = {
      get selection(): StructTreeItem[] {
        return selection;
      },
    } as unknown as vscode.TreeView<StructTreeItem>;

    // Capture the command handlers instead of executeCommand, the
    // same pattern commands.test.ts uses, and stub the note prompt.
    const handlers = new Map<
      string,
      (arg?: StructTreeItem) => Promise<void>
    >();
    const originalRegister = vscode.commands.registerCommand;
    const originalShowInputBox = vscode.window.showInputBox;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (vscode.commands as any).registerCommand = (
      command: string,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      callback: (...args: any[]) => any
    ) => {
      handlers.set(command, callback);
      return { dispose: () => {} };
    };
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (vscode.window as any).showInputBox = async () => 'fix this please';

    const subscriptions: vscode.Disposable[] = [];
    try {
      const context = {
        subscriptions,
      } as unknown as vscode.ExtensionContext;
      registerPinCommands(context, {
        treeDataProvider: provider,
        treeView,
        ledgerStore: store,
      });

      const pinHandler = handlers.get('structmap-solo.pinNode');
      const unpinHandler = handlers.get('structmap-solo.unpinNode');
      assert.ok(pinHandler, 'pinNode should be registered');
      assert.ok(unpinHandler, 'unpinNode should be registered');

      await pinHandler();

      const ledger = store.getLedger(document);
      assert.ok(ledger);
      assert.strictEqual(ledger.pins.length, 1);
      assert.strictEqual(ledger.pins[0].label, 'A');
      assert.strictEqual(ledger.pins[0].owner, 'human');
      assert.strictEqual(ledger.pins[0].note, 'fix this please');
      assert.deepStrictEqual(ledger.pins[0].path, ['data.json', 'a']);

      // After a rebuild the item is decorated.
      const newRoot = (provider.getChildren() as StructTreeItem[])[0];
      const newChildren = provider.getChildren(newRoot) as StructTreeItem[];
      const pinnedItem = newChildren.find((item) => item.node?.name === 'a');
      assert.ok(pinnedItem);
      assert.strictEqual(pinnedItem.label, '[A] a : object');
      assert.strictEqual(pinnedItem.pin?.label, 'A');

      selection = [pinnedItem];
      await unpinHandler();
      assert.strictEqual(store.getLedger(document)?.pins.length, 0);
    } finally {
      subscriptions.forEach((d) => d.dispose());
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (vscode.commands as any).registerCommand = originalRegister;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (vscode.window as any).showInputBox = originalShowInputBox;
    }
  });

  test('pinNode on the root item and unpinNode without a pin are quiet no-ops', async () => {
    const document = createFileDocument(filePath, content);
    const mockEditor = { document } as unknown as vscode.TextEditor;
    const provider = new StructMapTreeProvider(
      service,
      () => mockEditor,
      undefined,
      store
    );
    const rootItem = (provider.getChildren() as StructTreeItem[])[0];

    const handlers = new Map<
      string,
      (arg?: StructTreeItem) => Promise<void>
    >();
    const originalRegister = vscode.commands.registerCommand;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (vscode.commands as any).registerCommand = (
      command: string,
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      callback: (...args: any[]) => any
    ) => {
      handlers.set(command, callback);
      return { dispose: () => {} };
    };
    const subscriptions: vscode.Disposable[] = [];
    try {
      const context = {
        subscriptions,
      } as unknown as vscode.ExtensionContext;
      const treeView = {
        selection: [rootItem],
      } as unknown as vscode.TreeView<StructTreeItem>;
      registerPinCommands(context, {
        treeDataProvider: provider,
        treeView,
        ledgerStore: store,
      });

      await handlers.get('structmap-solo.pinNode')!();
      await handlers.get('structmap-solo.unpinNode')!();
      assert.strictEqual(store.getLedger(document), undefined);
      assert.strictEqual(fs.existsSync(path.join(dir, '.structmap')), false);
    } finally {
      subscriptions.forEach((d) => d.dispose());
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      (vscode.commands as any).registerCommand = originalRegister;
    }
  });
});

suite('Pin layer: pins survive interleaved parses', () => {
  test('child items built from an older parse still show their pins after a newer root build', () => {
    const dir = makeTempDir();
    try {
      const fsPath = path.join(dir, 'doc.md');
      const content = ['# Title', '', '## Alpha', '', '## Beta', ''].join('\n');
      fs.writeFileSync(fsPath, content, 'utf8');
      const document = createFileDocument(fsPath, content);
      const store = new LedgerStore(resolverFor(dir));
      const created = store.addPin(
        document,
        ['Title', 'Beta'],
        0,
        'human',
        'markdown'
      );
      assert.ok(created);

      const service = new StructMapService();
      const mockEditor = { document } as unknown as vscode.TextEditor;
      const provider = new StructMapTreeProvider(
        service,
        () => mockEditor,
        undefined,
        store
      );

      // First root build: the top item is the root; the pinned H2
      // items are created later, when VS Code asks for the items
      // along the path down to them.
      const top1 = provider.getChildren() as StructTreeItem[];
      assert.strictEqual(top1.length, 1);
      // A second root build (activation refresh, an editor switch
      // and back, the view becoming visible...) replaces the parse:
      // the provider's pin table now keys fresh node objects.
      const top2 = provider.getChildren() as StructTreeItem[];
      assert.strictEqual(top2.length, 1);

      // VS Code may still hold items from the FIRST build and ask
      // for their children only now. Those children belong to the
      // first parse; their pins must resolve against that
      // generation, not the provider's newest one.
      const title1 = provider.getChildren(top1[0]) as StructTreeItem[];
      assert.strictEqual(title1.length, 1);
      const children = provider.getChildren(title1[0]) as StructTreeItem[];
      const beta = children.find((item) => item.node?.name === 'Beta');
      assert.ok(beta);
      assert.strictEqual(beta.pin?.label, created.label);
      assert.ok(
        typeof beta.label === 'string' &&
          beta.label.startsWith(`[${created.label}] `)
      );

      // Same for the second build's items, for completeness.
      const title2 = provider.getChildren(top2[0]) as StructTreeItem[];
      const children2 = provider.getChildren(title2[0]) as StructTreeItem[];
      const beta2 = children2.find((item) => item.node?.name === 'Beta');
      assert.strictEqual(beta2?.pin?.label, created.label);
      store.dispose();
    } finally {
      removeTempDir(dir);
    }
  });
});

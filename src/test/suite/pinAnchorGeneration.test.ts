import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { StructMapService } from '../../core';
import {
  LedgerStore,
  LedgerTarget,
} from '../../vscode/labels/LedgerStore';
import { registerPinCommands } from '../../vscode/labels/pinCommands';
import {
  StructMapTreeProvider,
  StructTreeItem,
} from '../../vscode/providers/StructMapTreeProvider';

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'structmap-pin-gen-'));
}

function removeTempDir(dir: string): void {
  fs.rmSync(dir, { recursive: true, force: true });
}

/**
 * A resolver that treats the given folder as the workspace folder,
 * the same pattern pinLayer.test.ts uses.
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

type PinHandler = (arg?: StructTreeItem) => Promise<void>;

interface CapturedUi {
  infoMessages: string[];
  errorMessages: string[];
  restore: () => void;
}

/**
 * Captures the pin command handlers and stubs the window message
 * functions, following the capture pattern of pinLayer.test.ts.
 */
function capturePinCommands(
  context: vscode.ExtensionContext,
  deps: Parameters<typeof registerPinCommands>[1]
): { handlers: Map<string, PinHandler>; ui: CapturedUi } {
  const handlers = new Map<string, PinHandler>();
  const infoMessages: string[] = [];
  const errorMessages: string[] = [];
  const originalRegister = vscode.commands.registerCommand;
  const originalShowInputBox = vscode.window.showInputBox;
  const originalShowInformation = vscode.window.showInformationMessage;
  const originalShowError = vscode.window.showErrorMessage;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (vscode.commands as any).registerCommand = (
    command: string,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    callback: (...args: any[]) => any
  ) => {
    handlers.set(command, callback);
    return { dispose: () => {} };
  };
  // The note prompt is confirmed with an empty note (Enter): since
  // 2.0.7 the prompt comes before the pin, and only a confirmation
  // creates one. Tests that simulate Esc override this stub with
  // one returning undefined.
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (vscode.window as any).showInputBox = async () => '';
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (vscode.window as any).showInformationMessage = async (message: string) => {
    infoMessages.push(message);
    return undefined;
  };
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  (vscode.window as any).showErrorMessage = async (message: string) => {
    errorMessages.push(message);
    return undefined;
  };
  registerPinCommands(context, deps);
  return {
    handlers,
    ui: {
      infoMessages,
      errorMessages,
      restore: () => {
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (vscode.commands as any).registerCommand = originalRegister;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (vscode.window as any).showInputBox = originalShowInputBox;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (vscode.window as any).showInformationMessage = originalShowInformation;
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        (vscode.window as any).showErrorMessage = originalShowError;
      },
    },
  };
}

suite('Pin layer: pin commands across parse generations', () => {
  const service = new StructMapService();
  const content = '{"a": {"b": 1}, "c": 2}';
  let dir: string;
  let filePath: string;
  let document: vscode.TextDocument;
  let store: LedgerStore;
  let provider: StructMapTreeProvider;
  let subscriptions: vscode.Disposable[];

  setup(() => {
    dir = makeTempDir();
    filePath = path.join(dir, 'data.json');
    fs.writeFileSync(filePath, content, 'utf8');
    document = createFileDocument(filePath, content);
    store = new LedgerStore(resolverFor(dir));
    const mockEditor = { document } as unknown as vscode.TextEditor;
    provider = new StructMapTreeProvider(service, () => mockEditor, undefined, store);
    subscriptions = [];
  });

  teardown(() => {
    subscriptions.forEach((d) => d.dispose());
    store.dispose();
    removeTempDir(dir);
  });

  function registerCommands(): { handlers: Map<string, PinHandler>; ui: CapturedUi } {
    const treeView = {
      selection: [] as StructTreeItem[],
    } as unknown as vscode.TreeView<StructTreeItem>;
    const context = { subscriptions } as unknown as vscode.ExtensionContext;
    return capturePinCommands(context, {
      treeDataProvider: provider,
      treeView,
      ledgerStore: store,
    });
  }

  function childItem(parent: StructTreeItem, name: string): StructTreeItem {
    const children = provider.getChildren(parent) as StructTreeItem[];
    const item = children.find((child) => child.node?.name === name);
    assert.ok(item, `child item for ${name} should exist`);
    return item;
  }

  test('pinNode succeeds for an item built before a re-parse replaced the tree', async () => {
    // Generation 1: build the tree and take the item for node "a".
    const rootItem1 = (provider.getChildren() as StructTreeItem[])[0];
    const aItem1 = childItem(rootItem1, 'a');

    // A re-parse (e.g. a refresh) replaces the retained tree with
    // fresh node objects. The generation-1 item no longer matches
    // the retained tree by identity: this is the state in which
    // pinning used to end silently.
    provider.getChildren();
    assert.strictEqual(provider.computePinAnchor(aItem1.node!), undefined);

    const { handlers, ui } = registerCommands();
    try {
      await handlers.get('structmap-solo.pinNode')!(aItem1);
    } finally {
      ui.restore();
    }

    const ledger = store.getLedger(document);
    assert.ok(ledger, 'a ledger should have been created');
    assert.strictEqual(ledger.pins.length, 1);
    assert.strictEqual(ledger.pins[0].label, 'A');
    assert.deepStrictEqual(ledger.pins[0].path, ['data.json', 'a']);
    assert.deepStrictEqual(ui.errorMessages, []);
  });

  test('pinNode succeeds for a child item expanded from a stale parent after a re-parse', async () => {
    const rootItem1 = (provider.getChildren() as StructTreeItem[])[0];

    // Re-parse first, then expand the generation-1 parent: the
    // child items are created now, but from generation-1 nodes.
    provider.getChildren();
    const aItem = childItem(rootItem1, 'a');
    const bItem = childItem(aItem, 'b');

    const { handlers, ui } = registerCommands();
    try {
      await handlers.get('structmap-solo.pinNode')!(bItem);
    } finally {
      ui.restore();
    }

    const ledger = store.getLedger(document);
    assert.ok(ledger, 'a ledger should have been created');
    assert.strictEqual(ledger.pins.length, 1);
    assert.deepStrictEqual(ledger.pins[0].path, ['data.json', 'a', 'b']);
    assert.deepStrictEqual(ui.errorMessages, []);
  });

  test('pinNode cancelled at the note prompt (Esc) creates no pin', async () => {
    const rootItem = (provider.getChildren() as StructTreeItem[])[0];
    const aItem = childItem(rootItem, 'a');

    const { handlers, ui } = registerCommands();
    // Esc at the note prompt: showInputBox resolves to undefined,
    // which must cancel the operation before any pin is created.
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    (vscode.window as any).showInputBox = async () => undefined;
    try {
      await handlers.get('structmap-solo.pinNode')!(aItem);
    } finally {
      ui.restore();
    }

    assert.strictEqual(store.getLedger(document), undefined);
    assert.strictEqual(fs.existsSync(path.join(dir, '.structmap')), false);
    assert.deepStrictEqual(ui.infoMessages, []);
    assert.deepStrictEqual(ui.errorMessages, []);
  });

  test('pinNode on a file outside any workspace explains itself instead of staying silent', async () => {
    const outsidePath = path.join(os.tmpdir(), 'structmap-outside-workspace.json');
    const outsideDocument = createFileDocument(outsidePath, content);
    const outsideEditor = { document: outsideDocument } as unknown as vscode.TextEditor;
    const outsideProvider = new StructMapTreeProvider(
      service,
      () => outsideEditor,
      undefined,
      store
    );
    const rootItem = (outsideProvider.getChildren() as StructTreeItem[])[0];
    const children = outsideProvider.getChildren(rootItem) as StructTreeItem[];
    const aItem = children.find((child) => child.node?.name === 'a');
    assert.ok(aItem);

    const treeView = {
      selection: [] as StructTreeItem[],
    } as unknown as vscode.TreeView<StructTreeItem>;
    const context = { subscriptions } as unknown as vscode.ExtensionContext;
    const { handlers, ui } = capturePinCommands(context, {
      treeDataProvider: outsideProvider,
      treeView,
      ledgerStore: store,
    });
    try {
      await handlers.get('structmap-solo.pinNode')!(aItem);
    } finally {
      ui.restore();
    }

    assert.strictEqual(store.getLedger(outsideDocument), undefined);
    assert.strictEqual(ui.infoMessages.length, 1);
    assert.ok(
      ui.infoMessages[0].includes('workspace'),
      `expected a workspace explanation, got: ${ui.infoMessages[0]}`
    );
    assert.deepStrictEqual(ui.errorMessages, []);
  });

  test('pinNode reports an error when the item carries no anchor', async () => {
    // Build once so the provider has a tree and a source format.
    provider.getChildren();

    // An item constructed outside the provider carries no anchor:
    // pinning it must not end silently.
    const result = service.build(filePath, content);
    assert.ok('tree' in result);
    if (!('tree' in result)) {
      return;
    }
    const aNode = result.tree.root.children.find((node) => node.name === 'a');
    assert.ok(aNode);
    const bareItem = new StructTreeItem(aNode);

    const { handlers, ui } = registerCommands();
    try {
      await handlers.get('structmap-solo.pinNode')!(bareItem);
    } finally {
      ui.restore();
    }

    assert.strictEqual(store.getLedger(document), undefined);
    assert.strictEqual(ui.errorMessages.length, 1);
    assert.deepStrictEqual(ui.infoMessages, []);
  });

  test('pinNode from the palette without a target stays quiet', async () => {
    provider.getChildren();
    const { handlers, ui } = registerCommands();
    try {
      await handlers.get('structmap-solo.pinNode')!();
    } finally {
      ui.restore();
    }
    assert.strictEqual(store.getLedger(document), undefined);
    assert.deepStrictEqual(ui.infoMessages, []);
    assert.deepStrictEqual(ui.errorMessages, []);
  });
});

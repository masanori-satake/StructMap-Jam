import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { StructMapService, StructNode } from '../../core';
import { declareResolved, LabelPin } from '../../core/labels';
import {
  LedgerStore,
  LedgerTarget,
} from '../../vscode/labels/LedgerStore';
import { OpsProcessor } from '../../vscode/labels/OpsProcessor';
import {
  buildPinHoverMessage,
  escapeMarkdownText,
  PinDecorationManager,
} from '../../vscode/labels/PinDecorations';
import { NodeNavigator } from '../../vscode/navigation/NodeNavigator';
import { StructMapTreeProvider } from '../../vscode/providers/StructMapTreeProvider';

function makeTempDir(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'structmap-decorations-'));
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

// Line map of the fixture document:
//   0  # Alpha
//   2  ## Alpha One
//   6  ## Alpha Two
//  10  # Beta
//  12  tail          (last line; no trailing newline)
const CONTENT = [
  '# Alpha',
  '',
  '## Alpha One',
  '',
  'body',
  '',
  '## Alpha Two',
  '',
  'body',
  '',
  '# Beta',
  '',
  'tail',
].join('\n');

function createMarkdownDocument(
  fsPath: string,
  content: string
): vscode.TextDocument {
  return {
    fileName: fsPath,
    uri: vscode.Uri.file(fsPath),
    languageId: 'markdown',
    lineCount: content.split('\n').length,
    getText: () => content,
  } as unknown as vscode.TextDocument;
}

/** Records every setDecorations call per decoration type. */
class FakeEditor {
  public readonly calls = new Map<
    vscode.TextEditorDecorationType,
    vscode.DecorationOptions[][]
  >();

  constructor(public readonly document: vscode.TextDocument) {}

  public setDecorations(
    type: vscode.TextEditorDecorationType,
    options: vscode.DecorationOptions[]
  ): void {
    const list = this.calls.get(type) ?? [];
    list.push([...options]);
    this.calls.set(type, list);
  }

  public lastOptions(
    type: vscode.TextEditorDecorationType
  ): vscode.DecorationOptions[] | undefined {
    const list = this.calls.get(type);
    return list && list.length > 0 ? list[list.length - 1] : undefined;
  }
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

suite('Pin decorations: editor section wash', () => {
  const service = new StructMapService();
  let dir: string;
  let filePath: string;
  let document: vscode.TextDocument;
  let store: LedgerStore;
  let editor: FakeEditor;
  let provider: StructMapTreeProvider;
  let manager: PinDecorationManager;
  let enabled: boolean;

  setup(() => {
    dir = makeTempDir();
    filePath = path.join(dir, 'doc.md');
    fs.writeFileSync(filePath, CONTENT, 'utf8');
    document = createMarkdownDocument(filePath, CONTENT);
    store = new LedgerStore(resolverFor(dir));
    editor = new FakeEditor(document);
    provider = new StructMapTreeProvider(
      service,
      () => editor as unknown as vscode.TextEditor,
      undefined,
      store
    );
    enabled = true;
    manager = new PinDecorationManager({
      ledgerStore: store,
      nodeNavigator: new NodeNavigator(),
      onDidBuildTree: provider.onDidBuildTree,
      getVisibleEditors: () => [editor as unknown as vscode.TextEditor],
      isEnabled: () => enabled,
      pulseDurationMs: 20,
    });
    manager.start();
  });

  teardown(() => {
    manager.dispose();
    store.dispose();
    removeTempDir(dir);
  });

  function pinAlpha(owner: 'human' | 'agent'): LabelPin {
    const pin = store.addPin(
      document,
      ['Alpha'],
      0,
      owner,
      'markdown'
    );
    assert.ok(pin);
    return pin;
  }

  test('an open pin washes its section: heading line stronger, body fainter', () => {
    pinAlpha('agent');
    provider.getChildren();

    const heading = editor.lastOptions(manager.headingDecorationType);
    assert.ok(heading);
    assert.strictEqual(heading.length, 1);
    assert.strictEqual(heading[0].range.start.line, 0);
    assert.strictEqual(heading[0].range.end.line, 0);

    const section = editor.lastOptions(manager.sectionDecorationType);
    assert.ok(section);
    assert.strictEqual(section.length, 1);
    // Alpha's section runs until Beta's heading (line 10), so the
    // body wash covers lines 1..9.
    assert.strictEqual(section[0].range.start.line, 1);
    assert.strictEqual(section[0].range.end.line, 9);

    const hover = heading[0].hoverMessage as vscode.MarkdownString;
    assert.ok(hover.value.includes('Pin A'));
    assert.ok(hover.value.includes('(by agent)'));
    assert.strictEqual(hover.isTrusted, false);
  });

  test('no ledger means no decorations and no files created', () => {
    provider.getChildren();
    assert.deepStrictEqual(
      editor.lastOptions(manager.headingDecorationType),
      []
    );
    assert.deepStrictEqual(
      editor.lastOptions(manager.sectionDecorationType),
      []
    );
    assert.strictEqual(fs.existsSync(path.join(dir, '.structmap')), false);
  });

  test('a pin declared handled (resolvedDeclared) is not decorated', () => {
    const pin = pinAlpha('human');
    provider.getChildren();
    assert.strictEqual(
      editor.lastOptions(manager.headingDecorationType)?.length,
      1
    );

    const target = resolverFor(dir)(document);
    assert.ok(target);
    const ledger = store.getLedger(document);
    assert.ok(ledger);
    declareResolved(ledger, pin.label);
    store.saveLedgerByTarget(target, ledger);

    provider.getChildren();
    assert.deepStrictEqual(
      editor.lastOptions(manager.headingDecorationType),
      []
    );
    assert.deepStrictEqual(
      editor.lastOptions(manager.sectionDecorationType),
      []
    );
  });

  test('with highlights disabled, nothing is decorated', () => {
    enabled = false;
    pinAlpha('human');
    provider.getChildren();
    assert.deepStrictEqual(
      editor.lastOptions(manager.headingDecorationType),
      []
    );
    assert.deepStrictEqual(
      editor.lastOptions(manager.sectionDecorationType),
      []
    );
  });

  test('pulseNode flashes the section once, then clears it', async () => {
    pinAlpha('human');
    provider.getChildren();
    const retained = provider.getRetainedTree();
    assert.ok(retained);
    const alpha = findNode(retained.tree.root, 'Alpha');
    assert.ok(alpha);

    manager.pulseNode(alpha);
    const pulse = editor.lastOptions(manager.pulseDecorationType);
    assert.ok(pulse);
    assert.strictEqual(pulse.length, 1);
    assert.strictEqual(pulse[0].range.start.line, 0);
    assert.strictEqual(pulse[0].range.end.line, 9);

    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.deepStrictEqual(editor.lastOptions(manager.pulseDecorationType), []);
  });

  test('a newly added agent pin is washed and pulsed', async () => {
    pinAlpha('human');
    provider.getChildren();

    const pinB = store.addPin(
      document,
      ['Beta'],
      0,
      'agent',
      'markdown'
    );
    assert.ok(pinB);
    const target = resolverFor(dir)(document);
    assert.ok(target);
    manager.handleAgentPinAdded(target, pinB.label);

    const heading = editor.lastOptions(manager.headingDecorationType);
    assert.ok(heading);
    assert.strictEqual(heading.length, 2);
    const startLines = heading.map((option) => option.range.start.line);
    assert.deepStrictEqual(startLines.sort((a, b) => a - b), [0, 10]);

    const pulse = editor.lastOptions(manager.pulseDecorationType);
    assert.ok(pulse);
    assert.strictEqual(pulse.length, 1);
    assert.strictEqual(pulse[0].range.start.line, 10);
    assert.strictEqual(pulse[0].range.end.line, 12);

    await new Promise((resolve) => setTimeout(resolve, 80));
    assert.deepStrictEqual(editor.lastOptions(manager.pulseDecorationType), []);
  });

  test('the ops processor reports an applied agent pin to the hook', async () => {
    const calls: Array<{ relativePath: string; label: string }> = [];
    const processor = new OpsProcessor({
      ledgerStore: store,
      structMapService: service,
      getLiveTree: () => undefined,
      refresh: () => undefined,
      onAgentPinAdded: (target, label) => {
        calls.push({ relativePath: target.relativePath, label });
      },
    });
    try {
      const opsDir = path.join(dir, '.structmap', 'ops');
      fs.mkdirSync(opsDir, { recursive: true });
      fs.writeFileSync(
        path.join(opsDir, 'op-test-1.json'),
        JSON.stringify({
          op: 'pin.add',
          file: 'doc.md',
          path: ['doc.md', 'Beta'],
          occurrence: 0,
        }),
        'utf8'
      );
      const records = await processor.processOpsInFolder(dir);
      assert.strictEqual(records.length, 1);
      assert.strictEqual(records[0].result, 'applied');
      assert.deepStrictEqual(calls, [{ relativePath: 'doc.md', label: 'A' }]);
    } finally {
      processor.dispose();
    }
  });
});

suite('Pin decorations: hover text safety', () => {
  test('escapeMarkdownText neutralises Markdown punctuation and line breaks', () => {
    assert.strictEqual(escapeMarkdownText('a*b_c'), 'a\\*b\\_c');
    assert.strictEqual(escapeMarkdownText('one\ntwo'), 'one two');
    assert.strictEqual(
      escapeMarkdownText('[x](https://example.com)'),
      '\\[x\\]\\(https://example\\.com\\)'
    );
  });

  test('the hover is untrusted and a hostile note stays inert text', () => {
    const pin: LabelPin = {
      label: 'A',
      path: ['doc.md', 'Alpha'],
      occurrence: 0,
      owner: 'agent',
      status: 'open',
      note: '[click](command:workbench.action.reloadWindow) **now**',
      createdAt: '2026-12-04T00:00:00.000Z',
      updatedAt: '2026-12-04T00:00:00.000Z',
    };
    const hover = buildPinHoverMessage(pin);
    assert.strictEqual(hover.isTrusted, false);
    assert.strictEqual(hover.supportHtml, false);
    assert.ok(hover.value.includes('Pin A'));
    assert.ok(!hover.value.includes('[click](command:'));
    assert.ok(hover.value.includes('\\[click\\]'));
  });
});

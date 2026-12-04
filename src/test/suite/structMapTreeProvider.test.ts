import * as assert from 'assert';
import * as vscode from 'vscode';
import { StructMapService } from '../../core';
import { StructMapTreeProvider, StructTreeItem } from '../../vscode/providers/StructMapTreeProvider';
import { ViewStateManager } from '../../vscode/state/ViewState';

suite('StructMapTreeProvider Test Suite', () => {
  const service = new StructMapService();

  function createMockEditor(fileName: string, content: string): vscode.TextEditor {
    return {
      document: {
        fileName,
        getText: () => content,
      } as vscode.TextDocument,
    } as vscode.TextEditor;
  }

  test('AC-10: No Active Editor displays error item', () => {
    const provider = new StructMapTreeProvider(service, () => undefined);
    const children = provider.getChildren() as StructTreeItem[];
    assert.strictEqual(children.length, 1);
    assert.strictEqual(children[0].label, 'No Active Editor');
    assert.strictEqual(children[0].isError, true);
  });

  test('Retains the last document when the active editor becomes undefined (preview focus)', () => {
    const mockEditor = createMockEditor(
      'sample.md',
      '# Title\n## Subtitle\nText body'
    );
    let activeEditor: vscode.TextEditor | undefined = mockEditor;
    const provider = new StructMapTreeProvider(service, () => activeEditor);

    const before = provider.getChildren() as StructTreeItem[];
    assert.strictEqual(before.length, 1);
    assert.strictEqual(before[0].label, 'sample.md');

    // Markdown preview is a webview: activeTextEditor becomes undefined.
    activeEditor = undefined;
    const after = provider.getChildren() as StructTreeItem[];
    assert.strictEqual(after.length, 1);
    assert.strictEqual(after[0].isError, false);
    assert.strictEqual(after[0].label, 'sample.md');
    assert.strictEqual(provider.getTargetDocument()?.fileName, 'sample.md');
  });

  test('getTargetDocument is a pure read and does not retarget the retained document', () => {
    const mdEditor = createMockEditor('sample.md', '# Title');
    const jsonEditor = createMockEditor('config.json', '{"name": "test"}');
    let activeEditor: vscode.TextEditor | undefined = mdEditor;
    const provider = new StructMapTreeProvider(service, () => activeEditor);

    // Build the tree once so sample.md becomes the retained target.
    provider.getChildren();

    // Merely inspecting the target while another editor is active (as a
    // document-change handler would) must not replace the retained target.
    activeEditor = jsonEditor;
    assert.strictEqual(provider.getTargetDocument()?.fileName, 'config.json');

    // When focus then moves to a preview, the tree still targets sample.md.
    activeEditor = undefined;
    assert.strictEqual(provider.getTargetDocument()?.fileName, 'sample.md');
    const children = provider.getChildren() as StructTreeItem[];
    assert.strictEqual(children[0].label, 'sample.md');
  });

  test('forgetDocument clears the retained document and returns to No Active Editor', () => {
    const mockEditor = createMockEditor('sample.md', '# Title');
    let activeEditor: vscode.TextEditor | undefined = mockEditor;
    const provider = new StructMapTreeProvider(service, () => activeEditor);
    provider.getChildren();

    activeEditor = undefined;
    assert.strictEqual(provider.forgetDocument(mockEditor.document), true);

    const children = provider.getChildren() as StructTreeItem[];
    assert.strictEqual(children.length, 1);
    assert.strictEqual(children[0].label, 'No Active Editor');
    // Forgetting a different document does not clear anything.
    assert.strictEqual(provider.forgetDocument(mockEditor.document), false);
  });

  test('Switching to a different document replaces the retained target', () => {
    const mdEditor = createMockEditor('sample.md', '# Title');
    const jsonEditor = createMockEditor('config.json', '{"name": "test"}');
    let activeEditor: vscode.TextEditor | undefined = mdEditor;
    const provider = new StructMapTreeProvider(service, () => activeEditor);

    assert.strictEqual((provider.getChildren() as StructTreeItem[])[0].label, 'sample.md');

    activeEditor = jsonEditor;
    assert.strictEqual((provider.getChildren() as StructTreeItem[])[0].label, 'config.json');

    activeEditor = undefined;
    assert.strictEqual((provider.getChildren() as StructTreeItem[])[0].label, 'config.json');
  });

  test('AC-2: Markdown document returns StructTree root and children', () => {
    const mockEditor = createMockEditor(
      'sample.md',
      '# Title\n## Subtitle\nText body'
    );
    const provider = new StructMapTreeProvider(service, () => mockEditor);
    const rootItems = provider.getChildren() as StructTreeItem[];

    assert.strictEqual(rootItems.length, 1);
    const rootItem = rootItems[0];
    assert.strictEqual(rootItem.label, 'sample.md');
    assert.strictEqual(rootItem.collapsibleState, vscode.TreeItemCollapsibleState.Expanded);
    assert.strictEqual((rootItem.iconPath as vscode.ThemeIcon).id, 'file');

    const children = provider.getChildren(rootItem) as StructTreeItem[];
    assert.strictEqual(children.length, 1);
    assert.strictEqual(children[0].label, 'Title');
    assert.strictEqual((children[0].iconPath as vscode.ThemeIcon).id, 'symbol-key');
  });

  test('AC-3: JSON document returns StructTree root and JSON objects/arrays/values', () => {
    const mockEditor = createMockEditor(
      'config.json',
      '{"name": "test", "active": true, "items": [1]}'
    );
    const provider = new StructMapTreeProvider(service, () => mockEditor);
    const rootItems = provider.getChildren() as StructTreeItem[];

    assert.strictEqual(rootItems.length, 1);
    const rootItem = rootItems[0];
    assert.strictEqual(rootItem.label, 'config.json');

    const children = provider.getChildren(rootItem) as StructTreeItem[];
    assert.strictEqual(children.length, 3);

    const nameItem = children.find((c) => c.node?.name === 'name');
    assert.ok(nameItem);
    assert.strictEqual((nameItem.iconPath as vscode.ThemeIcon).id, 'symbol-field');
    assert.strictEqual(nameItem.description, 'test');

    const itemsItem = children.find((c) => c.node?.name === 'items');
    assert.ok(itemsItem);
    assert.strictEqual((itemsItem.iconPath as vscode.ThemeIcon).id, 'symbol-array');
  });

  test('AC-4: YAML document returns StructTree root and YAML objects/values', () => {
    const mockEditor = createMockEditor(
      'config.yaml',
      'server:\n  port: 8080\n'
    );
    const provider = new StructMapTreeProvider(service, () => mockEditor);
    const rootItems = provider.getChildren() as StructTreeItem[];

    assert.strictEqual(rootItems.length, 1);
    const rootItem = rootItems[0];
    assert.strictEqual(rootItem.label, 'config.yaml');

    const children = provider.getChildren(rootItem) as StructTreeItem[];
    assert.strictEqual(children.length, 1);

    const serverItem = children[0];
    assert.strictEqual(serverItem.node?.name, 'server');
    assert.strictEqual((serverItem.iconPath as vscode.ThemeIcon).id, 'symbol-object');

    const serverChildren = provider.getChildren(serverItem) as StructTreeItem[];
    assert.strictEqual(serverChildren.length, 1);
    assert.strictEqual(serverChildren[0].node?.name, 'port');
    assert.strictEqual(serverChildren[0].description, '8080');
    assert.strictEqual((serverChildren[0].iconPath as vscode.ThemeIcon).id, 'symbol-field');
  });

  test('AC-5: ThemeIcon mappings for root, section, object, array, value', () => {
    const mdEditor = createMockEditor('doc.md', '# Section');
    const mdProvider = new StructMapTreeProvider(service, () => mdEditor);
    const rootItem = (mdProvider.getChildren() as StructTreeItem[])[0];
    assert.strictEqual((rootItem.iconPath as vscode.ThemeIcon).id, 'file');

    const sectionItem = (mdProvider.getChildren(rootItem) as StructTreeItem[])[0];
    assert.strictEqual((sectionItem.iconPath as vscode.ThemeIcon).id, 'symbol-key');

    const jsonEditor = createMockEditor(
      'data.json',
      '{"obj": {"key": "val"}, "arr": [1]}'
    );
    const jsonProvider = new StructMapTreeProvider(service, () => jsonEditor);
    const jsonRoot = (jsonProvider.getChildren() as StructTreeItem[])[0];
    const jsonChildren = jsonProvider.getChildren(jsonRoot) as StructTreeItem[];

    const objItem = jsonChildren.find((c) => c.node?.name === 'obj')!;
    assert.ok(objItem);
    assert.strictEqual((objItem.iconPath as vscode.ThemeIcon).id, 'symbol-object');

    const arrItem = jsonChildren.find((c) => c.node?.name === 'arr')!;
    assert.ok(arrItem);
    assert.strictEqual((arrItem.iconPath as vscode.ThemeIcon).id, 'symbol-array');

    const objChildren = jsonProvider.getChildren(objItem) as StructTreeItem[];
    const valueItem = objChildren[0];
    assert.strictEqual((valueItem.iconPath as vscode.ThemeIcon).id, 'symbol-field');
  });

  test('AC-6: Root node is in initial expanded state', () => {
    const mockEditor = createMockEditor('data.json', '{"a": 1}');
    const provider = new StructMapTreeProvider(service, () => mockEditor);
    const rootItems = provider.getChildren() as StructTreeItem[];
    assert.strictEqual(
      rootItems[0].collapsibleState,
      vscode.TreeItemCollapsibleState.Expanded
    );
  });

  test('AC-7: Frontmatter node is in initial expanded state', () => {
    const mockEditor = createMockEditor(
      'doc.md',
      '---\ntitle: Test\n---\n# Heading'
    );
    const provider = new StructMapTreeProvider(service, () => mockEditor);
    const rootItems = provider.getChildren() as StructTreeItem[];
    const rootChildren = provider.getChildren(rootItems[0]) as StructTreeItem[];

    const fmItem = rootChildren.find((c) => c.node?.name === 'Frontmatter (YAML)');
    assert.ok(fmItem);
    assert.strictEqual(
      fmItem.collapsibleState,
      vscode.TreeItemCollapsibleState.Expanded
    );
  });

  test('AC-8: JSON Parse Error displays error item', () => {
    const mockEditor = createMockEditor('bad.json', '{ bad json }');
    const provider = new StructMapTreeProvider(service, () => mockEditor);
    const children = provider.getChildren() as StructTreeItem[];

    assert.strictEqual(children.length, 1);
    assert.strictEqual(children[0].label, 'JSON Parse Error');
    assert.strictEqual(children[0].isError, true);
  });

  test('AC-9: Unsupported Format displays error item', () => {
    const mockEditor = createMockEditor('image.png', 'binary data');
    const provider = new StructMapTreeProvider(service, () => mockEditor);
    const children = provider.getChildren() as StructTreeItem[];

    assert.strictEqual(children.length, 1);
    assert.strictEqual(children[0].label, 'Unsupported Format');
    assert.strictEqual(children[0].isError, true);
  });

  test('File Too Large displays error item with size details in tooltip', () => {
    const largeContent = '{\n"data": "' + 'x'.repeat(5 * 1024 * 1024 + 1024) + '"\n}';
    const mockEditor = createMockEditor('large.json', largeContent);
    const provider = new StructMapTreeProvider(service, () => mockEditor);
    const children = provider.getChildren() as StructTreeItem[];

    assert.strictEqual(children.length, 1);
    assert.strictEqual(children[0].label, 'File Too Large');
    assert.strictEqual(children[0].isError, true);
    assert.ok(typeof children[0].tooltip === 'string');
    assert.ok(children[0].tooltip.includes('Current:'));
    assert.ok(children[0].tooltip.includes('Limit: 5 MB'));
  });

  test('YAML Parse Error, Frontmatter Parse Error, Empty File display correct error items', () => {
    let mockEditor = createMockEditor('bad.yaml', 'key: : bad');
    let provider = new StructMapTreeProvider(service, () => mockEditor);
    let children = provider.getChildren() as StructTreeItem[];
    assert.strictEqual(children[0].label, 'YAML Parse Error');

    mockEditor = createMockEditor('fm.md', '---\nkey: : bad\n---');
    provider = new StructMapTreeProvider(service, () => mockEditor);
    children = provider.getChildren() as StructTreeItem[];
    assert.strictEqual(children[0].label, 'Frontmatter Parse Error');

    mockEditor = createMockEditor('empty.json', '   ');
    provider = new StructMapTreeProvider(service, () => mockEditor);
    children = provider.getChildren() as StructTreeItem[];
    assert.strictEqual(children[0].label, 'Empty File');
  });

  test('Error items return empty children on getChildren', () => {
    const mockEditor = createMockEditor('bad.json', '{ bad json }');
    const provider = new StructMapTreeProvider(service, () => mockEditor);
    const errItem = (provider.getChildren() as StructTreeItem[])[0];
    const children = provider.getChildren(errItem) as StructTreeItem[];
    assert.strictEqual(children.length, 0);
  });

  test('onDidChangeTreeData fires on refresh()', (done) => {
    const provider = new StructMapTreeProvider(service, () => undefined);
    provider.onDidChangeTreeData(() => {
      done();
    });
    provider.refresh();
  });

  test('activatePinLayer fires a tree refresh so a tree built during activation is rebuilt with pins', (done) => {
    // 回帰 (2.0.11): VS Code 再起動直後、最初に構築されたツリーに
    // ピンが表示されず、「最新の情報に更新」を押すと現れた。ピン層の
    // 有効化が終わった時点で一度再構築し、起動時の競合でピンなしに
    // 構築されたツリーを取り替える。
    const provider = new StructMapTreeProvider(service, () => undefined);
    provider.onDidChangeTreeData(() => {
      done();
    });
    const store = provider.activatePinLayer();
    assert.ok(store, 'the default pin source is a real ledger store');
    store.dispose();
  });

  test('getParent returns parent StructTreeItem or undefined', () => {
    const mockEditor = createMockEditor(
      'config.yaml',
      'server:\n  port: 8080\n'
    );
    const provider = new StructMapTreeProvider(service, () => mockEditor);
    const rootItems = provider.getChildren() as StructTreeItem[];
    assert.strictEqual(rootItems.length, 1);
    const rootItem = rootItems[0];

    // Parent of root item is undefined
    assert.strictEqual(provider.getParent(rootItem), undefined);

    // Parent of serverItem is rootItem
    const serverItems = provider.getChildren(rootItem) as StructTreeItem[];
    assert.strictEqual(serverItems.length, 1);
    const serverItem = serverItems[0];
    assert.strictEqual(provider.getParent(serverItem), rootItem);

    // Parent of portItem is serverItem
    const portItems = provider.getChildren(serverItem) as StructTreeItem[];
    assert.strictEqual(portItems.length, 1);
    const portItem = portItems[0];
    assert.strictEqual(provider.getParent(portItem), serverItem);
  });
});

suite('StructMapTreeProvider .env value masking (2026-11-22 audit)', () => {
  const service = new StructMapService();

  function createMockEditor(fileName: string, content: string): vscode.TextEditor {
    return {
      document: {
        fileName,
        getText: () => content,
      } as vscode.TextDocument,
    } as vscode.TextEditor;
  }

  test('.env values are masked in the tree description instead of shown in plain text', () => {
    const mockEditor = createMockEditor(
      '.env',
      'API_KEY=<redacted>\nDB_HOST=localhost'
    );
    const provider = new StructMapTreeProvider(service, () => mockEditor);
    const rootItem = (provider.getChildren() as StructTreeItem[])[0];
    const groups = provider.getChildren(rootItem) as StructTreeItem[];

    const apiGroup = groups.find((c) => c.node?.name === 'API');
    assert.ok(apiGroup);
    const apiChildren = provider.getChildren(apiGroup) as StructTreeItem[];
    const keyItem = apiChildren.find((c) => c.node?.name === 'KEY');
    assert.ok(keyItem);
    assert.strictEqual(keyItem.description, '••••••');
    assert.notStrictEqual(keyItem.description, 'supersecretvalue');
  });
});

suite('StructMapTreeProvider initial expansion (2.0.13)', () => {
  const service = new StructMapService();

  function createMockEditor(fileName: string, content: string): vscode.TextEditor {
    return {
      document: {
        fileName,
        getText: () => content,
      } as vscode.TextDocument,
    } as vscode.TextEditor;
  }

  test('root children start expanded and deeper levels start collapsed (Markdown)', () => {
    const mockEditor = createMockEditor('doc.md', '# A\n## B\n### C\nbody');
    const provider = new StructMapTreeProvider(service, () => mockEditor);
    const rootItem = (provider.getChildren() as StructTreeItem[])[0];

    const level1 = provider.getChildren(rootItem) as StructTreeItem[];
    const aItem = level1.find((c) => c.node?.name === 'A');
    assert.ok(aItem);
    assert.strictEqual(
      aItem.collapsibleState,
      vscode.TreeItemCollapsibleState.Expanded
    );

    const level2 = provider.getChildren(aItem) as StructTreeItem[];
    const bItem = level2.find((c) => c.node?.name === 'B');
    assert.ok(bItem);
    assert.strictEqual(
      bItem.collapsibleState,
      vscode.TreeItemCollapsibleState.Collapsed
    );
  });

  test('top-level items start expanded when the root is hidden (JSON)', () => {
    const viewStateManager = {
      getState: () => ({
        showTypes: true,
        showRoot: false,
        treeStyle: 'unicode' as const,
      }),
    } as unknown as ViewStateManager;
    const mockEditor = createMockEditor(
      'data.json',
      '{"outer": {"inner": {"leaf": 1}}, "plain": 2}'
    );
    const provider = new StructMapTreeProvider(
      service,
      () => mockEditor,
      viewStateManager
    );

    const top = provider.getChildren() as StructTreeItem[];
    const outer = top.find((c) => c.node?.name === 'outer');
    assert.ok(outer);
    assert.strictEqual(
      outer.collapsibleState,
      vscode.TreeItemCollapsibleState.Expanded
    );

    const level2 = provider.getChildren(outer) as StructTreeItem[];
    const inner = level2.find((c) => c.node?.name === 'inner');
    assert.ok(inner);
    assert.strictEqual(
      inner.collapsibleState,
      vscode.TreeItemCollapsibleState.Collapsed
    );
  });
});

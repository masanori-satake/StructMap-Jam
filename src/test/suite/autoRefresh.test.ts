import * as assert from 'assert';
import { readFileSync } from 'fs';
import * as path from 'path';
import { runInNewContext } from 'vm';
import * as vscode from 'vscode';

suite('Extension automatic refresh', () => {
  function createHarness() {
    const changes = new vscode.EventEmitter<{ document: object }>();
    const editors = new vscode.EventEmitter<unknown>();
    const closes = new vscode.EventEmitter<object>();
    const document = { uri: vscode.Uri.parse('untitled:active.md') };
    const otherDocument = { uri: vscode.Uri.parse('untitled:other.md') };
    const window = {
      activeTextEditor: { document },
      // Return a mock TreeView with description and dispose
      createTreeView: () => {
// eslint-disable-next-line @typescript-eslint/no-explicit-any
        const view = {
          description: '',
          dispose: () => {},
          onDidExpandElement: () => ({ dispose: () => {} }),
          onDidCollapseElement: () => ({ dispose: () => {} }),
        } as unknown as vscode.TreeView<vscode.TreeItem>;
        return view;
      },
      onDidChangeActiveTextEditor: editors.event,
    };
    const settings = { autoRefresh: true, debounceMs: 100 };
    let refreshes = 0;
    let now = 0;
    let timerId = 0;
    const timers = new Map<number, { callback: () => void; due: number }>();
    const subscriptions: vscode.Disposable[] = [];
    const exports = {} as { activate: (context: { subscriptions: vscode.Disposable[] }) => void };
    runInNewContext(readFileSync(path.join(__dirname, '../../extension.js'), 'utf8'), {
      exports,
      require: (id: string) => {
        switch (id) {
          case 'vscode': return {
            ...vscode,
            window,
            workspace: {
              onDidChangeTextDocument: changes.event,
              onDidCloseTextDocument: closes.event,
              onDidChangeWorkspaceFolders: () => ({ dispose: () => {} }),
              getConfiguration: (section: string, uri: vscode.Uri) => {
                assert.strictEqual(section, 'structMap');
                assert.ok(uri === document.uri || uri === otherDocument.uri);
                return { get: (key: keyof typeof settings) => settings[key] };
              },
            },
          };
          case './core': return { StructMapService: class {} };
          // Dependency-free utility: load the real compiled module.
          case './utils/configClamp': return require('../../utils/configClamp');
          case './vscode':
          case './vscode/providers/StructMapTreeProvider': return {
            StructMapTreeProvider: class {
              refresh() { refreshes++; }
              getChildren() { return []; }
              getTargetDocument() { return document; }
              forgetDocument(closed: object) { return closed === document; }
            },
            ViewStateManager: class { getState() { return { showTypes: true, showRoot: true, treeStyle: 'unicode' }; } },
            NodeNavigator: class {},
            TreeExpansionState: class { expand() {} collapse() {} clear() {} isExpanded() { return false; } snapshot() { return new Set(); } },
            registerCommands: () => {},
            updateTypesSupportedContext: () => Promise.resolve(),
          };
          case './vscode/view/StructMapView':
          case './vscode/view/StructMapView.js':
            return {
              setStructMapTreeView: () => { /* no‑op */ },
              updateTreeStyleDescription: () => { /* no‑op */ },
            };
          default: throw new Error(`Unexpected import: ${id}`);
        }
      },
      setTimeout: (callback: () => void, delay: number) => {
        timers.set(++timerId, { callback, due: now + delay });
        return timerId;
      },
      clearTimeout: (id: number) => timers.delete(id),
    });
    exports.activate({ subscriptions });
    return {
      settings,
      edit: (changedDocument = document) => changes.fire({ document: changedDocument }),
      switchEditor: () => editors.fire({ document: otherDocument }),
      switchToPreview: () => editors.fire(undefined),
      switchBackToSameEditor: () => editors.fire({ document }),
      close: (closedDocument: object = document) => closes.fire(closedDocument),
      otherDocument,
      get refreshes() { return refreshes; },
      advance: (ms: number) => {
        now += ms;
        for (const [id, timer] of timers) {
          if (timer.due <= now) {
            timers.delete(id);
            timer.callback();
          }
        }
      },
      dispose: () => {
        subscriptions.forEach(subscription => subscription.dispose());
        changes.dispose();
        editors.dispose();
        closes.dispose();
      },
    };
  }

  let harness: ReturnType<typeof createHarness>;
  setup(() => { harness = createHarness(); });
  teardown(() => harness.dispose());

  test('disabled automatic refresh ignores edits', () => {
    harness.settings.autoRefresh = false;
    harness.edit();
    harness.advance(1000);
    assert.strictEqual(harness.refreshes, 0);
  });

  test('edits are coalesced until the configured delay after the last edit', () => {
    harness.settings.debounceMs = 250;
    harness.edit();
    harness.advance(200);
    assert.strictEqual(harness.refreshes, 0);
    harness.edit();
    harness.advance(249);
    assert.strictEqual(harness.refreshes, 0);
    harness.advance(1);
    assert.strictEqual(harness.refreshes, 1);
    harness.advance(1000);
    assert.strictEqual(harness.refreshes, 1);
  });

  test('edits in inactive documents do not postpone an active document refresh', () => {
    harness.edit();
    harness.advance(50);
    harness.edit({ uri: vscode.Uri.parse('untitled:inactive.md') });
    harness.advance(50);
    assert.strictEqual(harness.refreshes, 1);
  });

  test('disabling automatic refresh prevents a pending refresh', () => {
    harness.edit();
    harness.settings.autoRefresh = false;
    harness.advance(100);
    assert.strictEqual(harness.refreshes, 0);
  });

  test('editor changes refresh immediately and cancel pending document refreshes', () => {
    harness.edit();
    harness.switchEditor();
    assert.strictEqual(harness.refreshes, 1);
    harness.advance(100);
    assert.strictEqual(harness.refreshes, 1);
  });

  test('moving focus to a non-text editor (preview) does not refresh or clear the tree', () => {
    harness.switchToPreview();
    assert.strictEqual(harness.refreshes, 0);
    // Returning to the same document also needs no refresh.
    harness.switchBackToSameEditor();
    assert.strictEqual(harness.refreshes, 0);
  });

  test('a pending edit refresh still fires after a preview focus move', () => {
    harness.edit();
    harness.switchToPreview();
    harness.advance(100);
    assert.strictEqual(harness.refreshes, 1);
  });

  test('switching editors with autoRefresh disabled does not record the new target', () => {
    harness.settings.autoRefresh = false;
    harness.switchEditor();
    assert.strictEqual(harness.refreshes, 0);
    // Because the switch was not recorded while autoRefresh was off,
    // the same switch redraws once autoRefresh is enabled again.
    harness.settings.autoRefresh = true;
    harness.switchEditor();
    assert.strictEqual(harness.refreshes, 1);
  });

  test('closing the retained document refreshes the tree', () => {
    harness.close();
    assert.strictEqual(harness.refreshes, 1);
  });

  test('closing the retained document does not refresh when autoRefresh is disabled', () => {
    harness.settings.autoRefresh = false;
    harness.close();
    assert.strictEqual(harness.refreshes, 0);
  });

  test('closing a different document does not refresh the tree', () => {
    harness.close(harness.otherDocument);
    assert.strictEqual(harness.refreshes, 0);
  });

  test('disposal cancels pending refreshes', () => {
    harness.edit();
    harness.dispose();
    harness.advance(100);
    assert.strictEqual(harness.refreshes, 0);
  });
});

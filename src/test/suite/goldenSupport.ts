import * as fs from 'fs';
import * as path from 'path';
import {
  isParseSuccess,
  RenderOptions,
  StructMapService,
  StructNode,
  StructTree,
  TreeRenderer,
} from '../../core';
import { StructTreeItem } from '../../vscode/providers/StructMapTreeProvider';
import { ViewState } from '../../vscode/state/ViewState';

/**
 * Shared helpers for the golden (characterization) tests.
 *
 * The golden fixtures pin the exact output of the current implementation
 * (tree shape, rendered text, and tree-view item labels) so that future
 * changes can prove they do not degrade existing behaviour when the new
 * label layer is unused.
 */

/** Input files under fixtures/golden/inputs, in capture order. */
export const GOLDEN_INPUT_FILES: string[] = [
  'sample.md',
  'sample.json',
  'sample-schema.json',
  'sample.yaml',
  'sample.xml',
  'sample.toml',
  'sample.ndjson',
  '.env',
  'large.json',
  'large.yaml',
];

/** Absolute path of src/test/fixtures/golden (resolved from out/test/suite). */
export function goldenDir(): string {
  return path.resolve(__dirname, '../../../src/test/fixtures/golden');
}

/** Reads one golden input file as UTF-8 text. */
export function readGoldenInput(fileName: string): string {
  return fs.readFileSync(path.join(goldenDir(), 'inputs', fileName), 'utf8');
}

/** File name of an expected-output fixture for the given input and kind. */
export function expectedFileName(fileName: string, kind: 'tree' | 'render' | 'items'): string {
  return `${fileName}.${kind}.txt`;
}

/** Reads one expected-output fixture as UTF-8 text. */
export function readGoldenExpected(fileName: string, kind: 'tree' | 'render' | 'items'): string {
  return fs.readFileSync(path.join(goldenDir(), 'expected', expectedFileName(fileName, kind)), 'utf8');
}

/** Builds a StructTree with the current service, failing loudly on parse errors. */
export function buildGoldenTree(fileName: string, content: string): StructTree {
  const service = new StructMapService();
  const result = service.build(fileName, content);
  if (!isParseSuccess(result)) {
    throw new Error(`Golden input ${fileName} failed to parse: ${JSON.stringify(result)}`);
  }
  return result.tree;
}

/**
 * Serializes a tree in pre-order, one node per line, with tab-separated
 * columns: path (JSON), name, nodeType, valueType, value (JSON), range
 * flag, attributes (JSON). Node ids are intentionally excluded because
 * they are reassigned on every parse.
 */
export function serializeTree(tree: StructTree): string {
  const lines: string[] = [`format\t${tree.sourceFormat}`];
  const walk = (node: StructNode): void => {
    const columns = [
      JSON.stringify(node.path),
      node.name,
      node.nodeType,
      node.valueType ?? '',
      node.value === undefined ? '' : JSON.stringify(node.value),
      node.isRange ? 'range' : '',
      node.attributes ? JSON.stringify(node.attributes) : '',
    ];
    // Trailing empty columns are dropped so serialized lines never end
    // with whitespace (the repository's pre-commit hooks trim it, which
    // would otherwise rewrite the golden fixtures).
    lines.push(columns.join('\t').replace(/[\t ]+$/, ''));
    for (const child of node.children) {
      walk(child);
    }
  };
  walk(tree.root);
  return lines.join('\n') + '\n';
}

/** Renders the tree in the four type/style combinations shown to users. */
export function renderGolden(tree: StructTree): string {
  const renderer = new TreeRenderer();
  const combos: RenderOptions[] = [
    { showTypes: true, showRoot: true, treeStyle: 'unicode' },
    { showTypes: true, showRoot: true, treeStyle: 'ascii' },
    { showTypes: false, showRoot: true, treeStyle: 'unicode' },
    { showTypes: false, showRoot: true, treeStyle: 'ascii' },
  ];
  const sections = combos.map((options) => {
    const header = `=== showTypes=${options.showTypes}, treeStyle=${options.treeStyle} ===`;
    return `${header}\n${renderer.render(tree, options)}`;
  });
  return sections.join('\n') + '\n';
}

/**
 * Collects the tree-view item labels (and descriptions) exactly as the
 * provider's StructTreeItem computes them, in pre-order, for the type
 * display on and off.
 */
export function itemsGolden(tree: StructTree): string {
  const viewStates: Array<{ name: string; state: ViewState }> = [
    { name: 'showTypes=true', state: { showTypes: true, showRoot: true, treeStyle: 'unicode' } },
    { name: 'showTypes=false', state: { showTypes: false, showRoot: true, treeStyle: 'unicode' } },
  ];
  const sections = viewStates.map(({ name, state }) => {
    const lines: string[] = [`=== ${name} ===`];
    const walk = (node: StructNode, depth: number): void => {
      const item = new StructTreeItem(node, state, undefined, tree.sourceFormat);
      const label = typeof item.label === 'string' ? item.label : '';
      const description =
        item.description === undefined ? '' : ` :: ${String(item.description)}`;
      lines.push(`${'  '.repeat(depth)}${label}${description}`);
      for (const child of node.children) {
        walk(child, depth + 1);
      }
    };
    walk(tree.root, 0);
    return lines.join('\n');
  });
  return sections.join('\n') + '\n';
}

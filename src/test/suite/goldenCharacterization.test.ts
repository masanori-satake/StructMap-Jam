import * as assert from 'assert';
import {
  GOLDEN_INPUT_FILES,
  buildGoldenTree,
  itemsGolden,
  readGoldenExpected,
  readGoldenInput,
  renderGolden,
  serializeTree,
} from './goldenSupport';

/**
 * Golden (characterization) tests.
 *
 * These tests pin the exact behaviour of the implementation as of
 * StructMap-Solo 1.9.7 (tree shape, rendered copy text, and tree-view
 * item labels) using fixtures captured from that implementation.
 * They must keep passing unchanged while the StructMap-Jam label layer
 * is added, proving that existing behaviour does not degrade when no
 * label ledger exists for a file.
 */
suite('Golden Characterization Test Suite', () => {
  for (const fileName of GOLDEN_INPUT_FILES) {
    test(`golden: ${fileName}`, () => {
      const tree = buildGoldenTree(fileName, readGoldenInput(fileName));
      assert.strictEqual(serializeTree(tree), readGoldenExpected(fileName, 'tree'));
      assert.strictEqual(renderGolden(tree), readGoldenExpected(fileName, 'render'));
      assert.strictEqual(itemsGolden(tree), readGoldenExpected(fileName, 'items'));
    });
  }
});

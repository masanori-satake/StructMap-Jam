import * as assert from 'assert';
import * as fs from 'fs';
import * as path from 'path';

interface MenuEntry {
  command?: string;
  when?: string;
  group?: string;
}

interface CommandEntry {
  command?: string;
  title?: string;
  icon?: string;
}

suite('Bundled skill title-menu entry', () => {
  const rootDir = path.resolve(__dirname, '../../../');
  const pkg = JSON.parse(
    fs.readFileSync(path.join(rootDir, 'package.json'), 'utf8')
  ) as {
    contributes?: {
      menus?: Record<string, MenuEntry[]>;
      commands?: CommandEntry[];
    };
  };

  test('updateSkills is offered in the view title menu, like WhatAbout-Jam', () => {
    const titleMenus = pkg.contributes?.menus?.['view/title'] ?? [];
    const entry = titleMenus.find(
      (m) => m.command === 'structmap-solo.updateSkills'
    );
    assert.ok(
      entry,
      'view/title should contain structmap-solo.updateSkills so the bundled skill can be deployed or updated from the title bar'
    );
    assert.strictEqual(entry.when, 'view == structmap-solo.view');
    assert.ok(
      typeof entry.group === 'string' && entry.group.startsWith('navigation'),
      'the entry should sit in the navigation group, as in WhatAbout-Jam'
    );
    // 利用頻度が最も低いボタンなので、タイトルバーの一番左に置く
    // （マウスはエディタタブ側＝パネル右側にいることが多く、
    // 頻繁に使うボタンほど右に残す）。
    assert.strictEqual(entry.group, 'navigation@0');
  });

  test('the updateSkills command itself is contributed', () => {
    const commands = pkg.contributes?.commands ?? [];
    const cmd = commands.find((c) => c.command === 'structmap-solo.updateSkills');
    assert.ok(cmd, 'structmap-solo.updateSkills should be contributed');
    assert.strictEqual(cmd.title, '%command.updateSkills%');
    // アイコンは WhatAbout-Jam と統一した $(package): $(sync) は隣の
    // 「最新の情報に更新」と紛らわしく、$(cloud-download) は外部通信を
    // 連想させるため使わない（配置はローカルで完結する）。
    assert.strictEqual(cmd.icon, '$(package)');
  });
});

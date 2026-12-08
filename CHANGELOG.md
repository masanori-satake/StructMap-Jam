# Changelog

"StructMap-Jam"（旧称 StructMap-Solo）拡張機能のすべての注目すべき変更はこのファイルに記録されます。

## [2.1.0] - 2026-12-08

### English

- **Breaking change: all command, view, context-key, and setting IDs now share the short lowercase `structmap.` prefix.** Commands were `structmap-solo.*` (for example `structmap-solo.copyTree` is now `structmap.copyTree`), the view was `structmap-solo.view` (now `structmap.view`), and settings were camelCase `structMap.*` (for example `structMap.customMappings` is now `structmap.customMappings`; likewise `autoRefresh`, `debounceMs`, `maxFileSizeMB`, `maxArrayItems`, and `pinHighlights`). Existing settings written under the old keys are **not** carried over — re-enter them under the new `structmap.*` keys in `settings.json`. Keybindings or tasks that referenced the old command IDs need the same rename. Pin ledgers and snapshots under `.structmap/` are unaffected; only the IDs changed.

### 日本語

- **破壊的変更: コマンド・ビュー・コンテキストキー・設定の ID を、短い小文字接頭辞 `structmap.` に統一しました。** コマンドは `structmap-solo.*`（例: `structmap-solo.copyTree` → `structmap.copyTree`）、ビューは `structmap-solo.view`（→ `structmap.view`）、設定はキャメルケースの `structMap.*`（例: `structMap.customMappings` → `structmap.customMappings`。`autoRefresh`、`debounceMs`、`maxFileSizeMB`、`maxArrayItems`、`pinHighlights` も同様）でした。旧キーで書いた既存の設定は**引き継がれません**。`settings.json` で新しい `structmap.*` キーへ書き直してください。旧コマンド ID を参照するキーバインドやタスクも同じ置き換えが必要です。`.structmap/` 配下のピン台帳やスナップショットには影響ありません。変わったのは ID だけです。

## [2.0.16] - 2026-12-08

### English

- The view title-bar buttons were reordered following the series-wide policy: within the right-aligned group, the least-used button sits at the far left and buttons get more frequent towards the right (nearer the editor tabs), while buttons of the same kind stay next to each other. The order is now, from left to right: Update Bundled Skill, Toggle Tree Style, Toggle Root Display, Toggle Type Display, Copy Tree Structure, Copy Visible Tree Structure, Expand All, Collapse All, Refresh. No other behaviour changes.

### 日本語

- ビュータイトルバーのボタンの並びを、シリーズ共通の原則に合わせて並び替えました。右寄せ群の中で左端が最少使用、右へ行くほど（エディタタブに近いほど）頻繁に使うボタンになり、同じカテゴリのボタンは隣り合ったままです。左から、同梱スキルを更新、ツリースタイルの切り替え、ルート表示の切り替え、型表示の切り替え、ツリー構造をコピー、可視ツリー構造をコピー、すべて展開、すべて集約、更新の順になりました。その他の動作の変更はありません。

## [2.0.15] - 2026-12-08

### English

- Series-consistency pass (part C). The minimum VS Code version is now 1.90 (was 1.85), matching the rest of the Solo/Duo/Jam series; the extension uses no API that would break on 1.90, so this only drops the 1.85–1.89 range. The changelog now follows the series-standard form — title `# Changelog`, and each entry written as `### English` followed by `### 日本語` — starting with this entry; past entries are unchanged. The version-bump script's entry template and the convention note in `AGENTS.md` were updated to match. No other behaviour changes.

### 日本語

- シリーズ不統一是正（C群）の一環。対応する VS Code の最低バージョンを 1.85 から 1.90 に上げ、Solo/Duo/Jam シリーズの他本とそろえた。1.90 で壊れる API は使っていないため、影響は 1.85〜1.89 の範囲が対象外になることだけです。CHANGELOG は今回のエントリからシリーズ標準形（題名 `# Changelog`、各エントリは `### English` → `### 日本語`）にし、過去のエントリは書き換えていません。版上げスクリプトの雛形と `AGENTS.md` の規約も合わせて更新しました。その他の動作の変更はありません。

## [2.0.14] - 2026-12-08

### 追加 (Added)
- **Search keywords and the license field were added to the extension manifest.** The Marketplace listing now carries keywords (structure, outline, tree, markdown, json, yaml, pins, agent, and more) so the extension is easier to find, and `package.json` now declares `"license": "MIT"`, matching the bundled LICENSE file. No behaviour changes.
- **拡張機能マニフェストに検索用キーワードとライセンス項目を追加しました。** Marketplace の掲載にキーワード（structure、outline、tree、markdown、json、yaml、pins、agent など）が付き、見つけやすくなりました。あわせて、同梱の LICENSE ファイルに合わせて `package.json` に `"license": "MIT"` を明記しました。動作の変更はありません。

## [2.0.13] - 2026-12-05

### 修正 (Fixed)
- **Snapshots no longer multiply: the extension's own working folder is no longer a pin or snapshot target.** A snapshot is a Markdown file inside the workspace, and displaying one in the editor made the extension publish a snapshot of the snapshot, so `.structmap/snapshot/` filled with nested copies the more the files were browsed. Files under the workspace root's `.structmap/` folder — ledgers, snapshots, ops — are the pin layer's own bookkeeping: target resolution now excludes them, and the snapshot write itself refuses such a target (the ops processor publishes snapshots for explicit targets, bypassing resolution). The tree still displays those files as before; only the ledger writes stop. Snapshots already multiplied are not deleted automatically and can be removed by hand.
- **スナップショットが増殖しないようにしました。拡張機能自身の作業フォルダを、ピンとスナップショットの対象から外しています。** スナップショットはワークスペース内にある Markdown ファイルのため、エディタで表示すると「スナップショットのスナップショット」が作られ、眺めるたびに `.structmap/snapshot/` の中身が入れ子に増えていました。ワークスペースルートの `.structmap/` 配下のファイル（台帳・スナップショット・ops）はピン層自身の管理用ファイルです。台帳ターゲットの解決で除外し、スナップショットの書き込み自体でも対象として拒否します（ops の処理は解決を経由せず対象を直接指定してスナップショットを書くため）。ツリー表示そのものは従来どおりで、止まるのは台帳への書き込みだけです。既に増殖してしまったファイルは自動では消さず、手で削除できます。
- **The tree now opens with the top level expanded, so a file switch no longer starts from a fully collapsed tree.** Every displayed file began folded up, forcing an Expand All press after each switch — yet expanding everything is slow on large files. The root's direct children now start expanded, so the level directly under the top level is visible from the start, while deeper levels stay collapsed. This is only the initial state: expansion is keyed on the anchor-derived item ids, so what you open or close by hand while editing is preserved across rebuilds exactly as before.
- **ツリーの初期状態でトップレベルの直下まで開くようにし、ファイル切り替えのたびに畳まれた状態から始まらないようにしました。** 表示するファイルを切り替えるとツリーは毎回畳まれていて、そのつど「すべて展開」を押す必要がありました。かといって全展開は大きいファイルでは時間がかかります。今後はルートの子要素が最初から展開され、トップレベルの直下の階層までが見えた状態で始まります。深い階層は畳んだままです。これはあくまで初期状態で、展開状態はアンカー由来の項目 ID で保持されるため、編集中に手で開閉した状態は従来どおり再構築をまたいで保たれます。

## [2.0.12] - 2026-12-05

### 修正 (Fixed)
- **Pins no longer vanish from the tree at startup or after switching files — this is the actual cause of the symptom 2.0.11 tried to fix.** The diagnostic build's log proved that every tree build after startup DID resolve all pins (the editor's pin wash was visible too); the pins were lost later, when VS Code asked for the children of an item built from an earlier parse. Pin resolution was keyed by node object, and each rebuild parses the document into fresh node objects, so a child item looked its node up in the newest parse's pin table and silently found nothing — the whole subtree rendered without pins until a refresh happened to rebuild every level from a single parse. Items now carry the pin table of their own parse generation (the same treatment pin anchors already had), and child items resolve against their parent item's table. A regression test reproduces the interleaving: two root builds, then children requested from the first build's items.
- **起動直後やファイル切り替えの後にピンがツリーから消える問題を、本当の原因から修正しました（2.0.11 で直したつもりだった症状です）。** 診断版のログで、起動後のすべてのツリー構築がピンを正しく解決していたこと（エディタ側のピンの色付けも表示されていました）が分かりました。ピンが消えたのはその後で、VS Code が「前の解析で作られた項目」の子を要求したときでした。ピンの解決はノードのオブジェクトそのものをキーにしていましたが、再構築のたびに文書は新しいノードへ解析し直されます。そのため子項目は、最新解析のピン表で自分のノードを探して静かに見つけ損ね、サブツリー全体がピンなしで描かれていました。手動の「最新の情報に更新」で直って見えたのは、全階層がたまたま1回の解析から作り直された場合だけです。今後は、各項目が自分の解析世代のピン表を持つようにしました（ピンのアンカーでは既に採っていた方式です）。子項目は親項目の表で解決します。2回のルート構築の後に1回目の項目から子を要求する、という重なり方を再現する回帰テストを追加しました。
- **The snapshot's tree diagram is now wrapped in a code fence, so a Markdown preview no longer collapses it into run-on lines.** The fence length is chosen from the content — one more backtick than the longest backtick run inside the tree — so a node name that itself contains backtick runs cannot close the block early. The bundled skill's snapshot description was updated to match.
- **スナップショットの樹形図をコードブロックで囲むようにし、Markdown プレビューで行がつながって見えることがないようにしました。** フェンスの長さは内容に合わせて決めます。ツリー内にあるバッククォートの最長連続より1個多くするため、ノード名自体にバッククォートの連続が含まれていても、ブロックが途中で閉じることはありません。同梱スキルのスナップショットの説明も合わせて更新しました。

## [2.0.11] - 2026-12-05

### 修正 (Fixed)
- **Pins that followed a re-parented node are no longer retired when the deletion is undone after saving.** Since 2.0.8 the save-time settlement rewrote a followed pin's stored anchor to the node's new position. If the heading deletion was then undone and the document saved again, the rewritten anchor no longer resolved in the restored text, and the follow back was rejected because the "lost" ancestor (the heading the node had been re-parented onto) still existed as a node in its own right — so the pin retired even though its node was back exactly where the pin was placed. Stored anchors are now never rewritten: a pin's anchor stays where it was born, and the follow is recomputed from it on every resolution, so an undo restores the pin whether it happens before or after a save. The agent-facing snapshot now resolves pins leniently as well and reports a followed pin at its node's current path, so agents keep working with paths that exist. Regression tests cover the save → undo → save sequence.
- **削除を保存した後に Undo すると、追随していたピンが退役してしまう問題を修正しました。** 2.0.8 以降、保存時の処理で、追随したピンのアンカーをノードの新しい位置へ書き換えていました。その後見出しの削除を Undo して再び保存すると、書き換え済みのアンカーは元に戻った本文で解決できず、逆方向の追随も「失われた祖先（付け替え先の見出し）がノードとして存在する」ために弾かれ、ノードがピンを付けた位置に戻っているのにピンが退役しました。今後はアンカーを決して書き換えません。アンカーはピンが生まれた場所のまま固定し、追随は解決のたびに元アンカーから計算します。これにより、Undo が保存の前でも後でもピンが戻ります。エージェント向けのスナップショットも同様に寛容な解決を行い、追随したピンはノードの現在のパスで報告するようにしたため、エージェントは存在するパスで作業できます。保存 → Undo → 保存の順序を験す回帰テストを追加しました。
- **Editing or undoing no longer collapses the tree nodes you had expanded.** Tree items carried the parser's parse-order counter as their id, which is what VS Code keys expansion state on: deleting one heading renumbered every node below it, so the rebuilt tree folded nodes that had been expanded (and could expand others in their place), forcing a manual re-expand after every delete or undo. Item ids are now derived from the node's anchor (its path and occurrence) — content, not position — so expansion survives edits for every node that did not itself move.
- **編集や Undo のたびに、展開していたノードが折りたたまれる問題を修正しました。** ツリー項目の ID に解析順の連番を使っていたため、見出しを1つ消すたびに後ろのノードの ID が全部ずれ、VS Code が展開状態を別のノードのものと取り違えていました。削除や Undo のたびに展開し直す必要があったのはこのためです。項目の ID を、位置ではなくノードのアンカー（パスと出現順）から作るようにしたため、自身が移動していないノードの展開状態は編集をまたいで保たれます。
- **Pins are no longer missing from the first tree shown after VS Code starts.** A tree built while the extension was still activating — before editor and workspace state had settled — could resolve no pins, and the tree then showed the file without any pin until Refresh was pressed by hand. The tree is now rebuilt once when the pin layer finishes activating, and again whenever the set of workspace folders changes, so the pins are present from the start.
- **VS Code の起動直後に表示される最初のツリーで、ピンが表示されないことがある問題を修正しました。** 拡張機能の有効化が終わる前に（エディタやワークスペースの状態が確定する前に）構築されたツリーではピンが解決できず、手動で「最新の情報に更新」を押すまで、ファイルだけがピンなしで表示されていました。ピン層の有効化が完了した時点でツリーを一度再構築し、ワークスペースフォルダーの構成が変わったときにも再構築するようにしたため、最初からピンが表示されます。
- **The bundled-skill buttons have a new icon and the Update button moved to the far left of the view title.** The Update Bundled Skill button used $(sync), whose circular arrows read almost the same as the neighbouring Refresh button, and Install used $(cloud-download), whose cloud suggests a network download even though deploying the bundled skill is a purely local file copy. Both commands now use $(package) — the same icon as WhatAbout-Jam's bundled-skill button — and Update Bundled Skill, the least frequently used button in the title bar, now sits at the far left, keeping the everyday buttons on the side nearer the editor tabs.
- **同梱スキルのボタンのアイコンを変え、「同梱スキルを更新」をビュータイトルの一番左へ移しました。** 「同梱スキルを更新」は $(sync) の円形の矢印で、隣の「最新の情報に更新」と非常に紛らわしく、「インストール」の $(cloud-download) は雲の形からネットワークからのダウンロードを連想させました（実際の配置はローカルのファイルコピーだけです）。両コマンドとも WhatAbout-Jam の同梱スキルのボタンと同じ $(package) に統一し、利用頻度の最も低い「同梱スキルを更新」はタイトルバーの一番左へ移動して、日常的に使うボタンをエディタタブ側（パネル右側）に残しました。

## [2.0.10] - 2026-12-05

### 修正 (Fixed)
- **Pins under a deleted heading now follow their nodes when the nodes are re-parented onto the preceding heading, not only when they are promoted.** The 2.0.8 follow covered the case where deleting a heading promotes its sub-items (their anchor paths get shorter). In Markdown, though, deleting a heading that has a preceding heading at the same level attaches the sub-items to that preceding heading instead: the path keeps its length and only the parent segment changes, so the follow did not recognise the move — the pins vanished from the tree while editing, and saving in that state would have retired them. The follow now accepts both shapes: at least one ancestor segment must be lost, the node's own name must match, every lost ancestor must really be gone, and the candidate must be unique — the same guards as before. From the tree alone, re-parenting onto a preceding heading is indistinguishable from renaming the parent heading, so a surviving node's pin now also follows a parent rename; renaming the pinned node itself still loses its pin, exactly as before. Regression tests cover the preceding-sibling shape (modelled on a real README) and the parent-rename follow; all pre-existing tests pass unmodified.
- **見出しを消した際、配下の項目が「繰り上がる」場合だけでなく、直前の見出しの配下へ「付け替わる」場合にも、ピンが項目へ追随するようにしました。** 2.0.8 の追随は、見出しを消すと配下の項目が繰り上がる（アンカーのパスの節が減る）場合だけを対象にしていました。しかし Markdown では、同じレベルの見出しが前にあれば、消した見出しの配下の項目は繰り上がらず、直前の見出しの配下に付きます。パスの長さは変わらず親の節だけが入れ替わるため、追随がこの移動を認識できず、編集中にピンがツリーから消え、そのまま保存すると退役してしまう状態でした。今後はどちらの形も追随します。条件は従来どおりで、祖先の節が少なくとも1つ失われていること、項目自身の名前が一致すること、失われた祖先が本当に消えていること、候補が1つに定まることです。なお、直前の見出しへの付け替えと親見出し自身の改名は、木だけからは区別できません。そのため、生存している項目のピンは、親の改名にも追随するようになります。項目自身の改名では、従来どおりピンは外れます。回帰テストとして、実在の README をモデルにした「前に同レベルの見出しがある」形と、親の改名への追随を追加しました。既存テストはすべて無変更で通過しています。

## [2.0.9] - 2026-12-04

### 修正 (Fixed)
- **A failed ledger save can no longer strand a file's pins in an unreadable ledger.** When the save-time settlement — the pass that persists anchor follows and retires pins whose targets are gone — failed to write the ledger file, the partial JSON it left behind was the only state on disk. Once the file watcher invalidated the in-memory cache, the next settlement could not load the ledger at all and returned early, before reaching the retry that had been recorded for exactly that failure, so the settled outcome was never written and the file's pins stayed unreadable. The store now keeps the unsaved ledger itself, not just its path: loads consult the kept ledger before the disk, so the pins stay readable, and the next settlement retries the write from it. A regression test drives the whole path — a settlement save forced to fail (the ledger path replaced by a directory, which fails even as root, where permission-based failures cannot be simulated), a truncated JSON left in its place, and a simulated cache invalidation — and verifies that the pins stay readable and the retry restores the ledger file. All pre-existing tests pass unmodified.
- **台帳の保存に失敗しても、そのファイルのピンが読めないまま残ることがないようにしました。** 保存時処理（ピンの追随と、対象が消えたピンの退役を確定させる処理）が台帳ファイルへの書き込みに失敗すると、不完全な JSON だけがディスクに残りました。その後、ファイル監視がメモリ上のキャッシュを無効化すると、次回の保存時処理は台帳をまったく読み込めず、まさにその失敗のために記録していた再試行に到達する前に終了していたため、確定済みの内容が二度と書き込まれず、そのファイルのピンは読めないまま残りました。今後は、未保存の台帳をパスだけでなく内容ごと保持し、読み込みではディスクより先に保持中の台帳を参照します。ピンは読める状態が保たれ、次回の保存時処理がその内容から書き込みを再試行します。回帰テストでは、保存の失敗（台帳の場所をディレクトリに置き換える方法で再現しています。権限不足による失敗は root 実行では模倣できませんが、この方法は root でも失敗します）、不完全な JSON の残置、キャッシュ無効化の模倣までを通しで再現し、ピンが読み続けられることと、再試行で台帳ファイルが回復することを検証しています。既存テストはすべて無変更で通過しています。

## [2.0.8] - 2026-12-04

### 修正 (Fixed)
- **Deleting a heading no longer retires the pins on the items under it, and pins are no longer retired while you are still editing.** A pin's anchor is the full path of its node, so deleting a heading re-parented everything below it: their paths changed, their anchors stopped resolving, and every pin under the deleted heading was retired at once. A pin now follows its node when an ancestor heading is deleted and the node is promoted: while editing, the follow is display-only, and the pin's anchor is rewritten to the node's new position only when the document is saved. The follow is accepted only when the promoted node is the one unambiguous candidate — when same-named nodes merge into a single anchor group, the pin is not carried onto a possibly wrong node, and renaming the pinned node itself still loses its pin. Retirement itself also moved: it used to happen on every re-parse while editing, which made it irreversible by the time you pressed Undo — the text came back, the pins did not. Pins are now retired only when the document is saved with their target still gone, so an edit undone before saving changes nothing in the ledger, and Undo restores the pins together with the text. One existing test that fixed the old retire-on-resolution behaviour was updated to the new save-time rule, and regression tests cover the re-parenting follow, the Undo restore, and save-time retirement.
- **見出しを消しても配下の項目のピンが巻き込まれて退役しなくなり、編集中にピンを退役させることもやめました。** ピンのアンカーはノードのフルパスであるため、見出しを1つ消すと配下の項目が繰り上がってパスが変わり、アンカーが解決できなくなって、配下のピンが一斉に退役していました。今後は、上位の見出しが消えて項目が繰り上がった場合に、ピンがその項目へ追随します。編集中の追随は表示だけで、ピンのアンカーが新しい位置へ書き換わるのは文書の保存時です。追随は、繰り上がった先の候補が1つに定まる場合に限ります。同名のノード同士が1つのアンカーグループに合体するような場合は、誤ったノードへ付け替えないため追随しません。ノード自体を改名した場合も、従来どおりピンは外れます。退役のタイミングも見直しました。従来は編集中の再パースのたびに退役していたため、Undo を押したときには退役が台帳へ保存済みで、本文は戻ってもピンは戻りませんでした。今後は、対象が消えたまま文書が保存されたときにだけ退役します。保存前に Undo すれば台帳は何も変わっておらず、ピンは本文と一緒に復活します。旧来の「解決時に退役する」動作を固定していた既存テスト1件は、保存時に退役する新しい仕様に合わせて更新し、再親子化への追随・Undo での復活・保存時退役を検証する回帰テストを追加しました。

## [2.0.7] - 2026-12-04

### 修正 (Fixed)
- **Pressing Esc at the Add Pin note prompt now cancels the pin instead of placing it.** The pin used to be created first and the note asked for afterwards, so dismissing the prompt with Esc — the natural way to cancel — still left the pin standing, with no note. The order is now reversed: **Add Pin** asks for the optional note first, confirming it (an empty note is fine) creates the pin, and Esc ends the operation without creating anything. The note prompt's wording no longer names a label, because the pin — and its label — does not exist yet when the prompt appears. The tests that fixed the old order (pin created before the prompt) were updated to the new one, and a regression test covers the Esc path.
- **ピンを付ける際のメモ入力で ESC を押すと、ピンごとキャンセルされるようにしました。** 従来は先にピンを作ってからメモを尋ねていたため、キャンセルのつもりで ESC を押しても、メモなしのピンが残ってしまいました。順序を入れ替え、**ピンを付ける** ではまず任意のメモを尋ね、確定（空でも可）した場合にだけピンを作ります。ESC を押せば、ピンを作らずに終わります。入力欄の文言は、表示時点ではピンもラベルもまだ存在しないため、ラベル名を含まない形に変えました。旧来の順序（ピン作成が先）を固定していたテストは新しい順序に合わせて更新し、ESC の経路を検証する回帰テストを追加しました。

## [2.0.6] - 2026-12-04

### 追加 (Added)
- **Deploying the bundled skill now offers a window reload when it finishes.** Agents load their skills at startup, so a freshly deployed skill does nothing in the window that is already open — a successful install could look like "installed but does not work" until the editor happened to be restarted. Whenever a deployment actually writes skill files — the first-run copy, the automatic refresh, an overwrite you approved, or the **Update Bundled Skill** command — a message now explains this and offers a **Reload Window** button next to **Later**. The offer appears only when at least one skill file really changed: declining the deployment, a failed deployment, and a redeploy that changes nothing but the deployment manifest's version field (an extension update shipping identical skill files) all stay silent. Whether the deployment changed anything is judged on the skill files' contents; the deployment itself — including how it treats a deployment you edited — works exactly as before.
- **同梱スキルの配置が終わったとき、ウィンドウの再読み込みを提案するようにしました。** スキルはエージェントが起動時に読み込むため、配置したばかりのスキルは、開いているウィンドウの中では動きません。配置に成功しても、エディタを再起動するまで「インストールしたけど動かない」状態に見えてしまうことがありました。初回のコピー、自動の更新、確認のうえでの上書き、**同梱スキルを更新** コマンドのいずれでも、スキルファイルが実際に書き込まれた場合は、その理由を説明するメッセージと **ウィンドウを再読み込み** ボタン（**後で** と並べて）を出すようにしました。この提案は、スキルファイルが1つでも実際に変わったときだけ出ます。配置を断った場合、配置に失敗した場合、そして配置マニフェストのバージョン欄だけが変わる再配置（同梱スキルの中身が同じままの拡張機能アップデート）では何も出ません。変わったかどうかの判定はスキルファイルの中身で行い、配置そのもの（編集済みの配置への扱いを含む）の動作は従来どおりです。

## [2.0.5] - 2026-12-04

### 追加 (Added)
- **Pinned sections are now visible in the editor.** Until now a pin existed only in the tree: clicking a pinned node centred the editor on it, but the document itself carried no mark, so it was hard to tell exactly which section a pin — especially one the agent had just placed — was pointing at. An open pin now lays a translucent plum wash over its node's whole section in the editor: the node's own line a step stronger, the rest of the section fainter. A node's section runs from its own line to the line just before the next node outside its subtree (for a Markdown heading, exactly its section; for a JSON/YAML key, the block it opens). Hovering the wash shows the pin's label, owner, note, and status; the note is rendered as inert text, never as a link. Clicking a pinned node in the tree pulses its section once so the landing spot is unmistakable, and a pin the agent adds through `.structmap/ops/` pulses the same way when its file is the one on screen. Pins the agent has declared handled (the "(done)" pins) are not washed, and neither is anything in a file without pins. The expression is deliberately a *range*, in a single colour: WhatAbout-Jam already speaks for point-like pins on code with gutter chips, left borders, end-of-line label text, and per-label colours, and StructMap-Jam uses none of those, so the two stay distinguishable even in the same editor. The new `structMap.pinHighlights` setting (default on) turns the wash and the pulse off. Existing behaviour is otherwise unchanged; all pre-existing tests pass unmodified.
- **ピンの付いた節が、エディタ内でも見えるようになりました。** 従来、ピンはツリーの中にしか存在せず、ピンの付いたノードをクリックするとエディタはその箇所へセンタリングするものの、文書自体には印がなかったため、とくにエージェントが付けたピンが「どの節を指しているのか」が分かりづらい状態でした。対応中のピンについて、そのノードの節全体にプラム色の薄い背景（ウォッシュ）を敷くようにしました。ノード自身の行は一段濃く、節の残りは淡くします。ノードの節とは、そのノードの行から、そのサブツリーの外にある次のノードの直前の行までです（Markdown の見出しならまさにその節、JSON/YAML のキーならそのキーが開くブロック）。ウォッシュにホバーすると、ピンのラベル・持ち主・メモ・状態が表示されます。メモはリンク化されない無害なテキストとして表示します。ツリーでピンの付いたノードをクリックすると、その節が一度だけ濃く光る（パルス）ため、着いた場所が一目で分かります。エージェントが `.structmap/ops/` 経由で付けたピンも、そのファイルが表示されていれば同じように光ります。エージェントが「対応済み」と申告したピン（「(済)」のピン）と、ピンのないファイルには何も表示されません。表現は意図的に「範囲」で、色も1色です。コード上の点を指すピンは、WhatAbout-Jam がガターのチップ・左ボーダー・行末のラベル文字・ラベルごとの色分けで既に担っているため、StructMap-Jam はそれらを一切使わず、同じエディタ内でも両者を見分けられます。新しい設定 `structMap.pinHighlights`（既定はオン）で、ウォッシュとパルスをまとめてオフにできます。その他の既存動作に変更はなく、既存テストはすべて無変更で通過しています。

## [2.0.4] - 2026-12-04

### 修正 (Fixed)
- Fixed **agent operation files written on Windows being rejected wholesale**. When an agent writes an operation file into `.structmap/ops/` with Windows PowerShell's `Set-Content -Encoding UTF8`, the file starts with a UTF-8 byte order mark (BOM), and the extension's JSON parser refused any text carrying one — so every such operation was recorded as `failed` / `invalid-op`, and on Windows the natural way of writing the file made the whole ops channel unusable. The operation parser now drops a leading BOM before parsing, and the ledger parser does the same: the extension writes ledgers without a BOM, but a ledger that was hand-edited and saved by a Windows editor gets the same tolerance instead of being treated as unreadable. The bundled skill now also documents how to write operation files without a BOM on PowerShell (`utf8NoBOM` on PowerShell 7, `WriteAllText` with a BOM-less encoding on Windows PowerShell 5.1) and lists the `invalid-op` failure reason. No behaviour changes for files without a BOM; all pre-existing tests pass unchanged.
- **Windows で書かれたエージェント操作ファイルが、すべて拒否されてしまう不具合を修正しました。** エージェントが Windows PowerShell の `Set-Content -Encoding UTF8` で `.structmap/ops/` へ操作ファイルを書くと、ファイルの先頭に UTF-8 の BOM が付き、拡張機能の JSON パーサーは BOM 付きのテキストを受け付けませんでした。そのため、そうして書かれた操作はすべて `failed` / `invalid-op` として記録され、Windows では自然な書き方をするだけで ops の経路全体が使えなくなっていました。操作パーサーは、パースの前に先頭の BOM を取り除くようにしました。台帳パーサーにも同じ処理を入れています。台帳は拡張機能自身が BOM なしで書きますが、Windows のエディタで手編集して保存された台帳が「読めない台帳」として扱われてしまわないようにするためです。あわせて同梱スキルには、PowerShell で BOM を付けずに操作ファイルを書く方法（PowerShell 7 では `utf8NoBOM`、Windows PowerShell 5.1 では BOM なしエンコーディングでの `WriteAllText`）と、失敗理由 `invalid-op` を追記しました。BOM のないファイルに対する動作変更はなく、既存テストはすべて無変更で通過しています。

## [2.0.3] - 2026-12-03

### 変更 (Changed)
- **The `.structmap/` folder now hides itself from git.** The extension used to append a `.structmap/` line to your workspace's `.gitignore` — editing a file that belongs to you, on a best-effort basis that could fail unnoticed. Like WhatAbout-Jam, the folder now carries its own `.gitignore` — placed when the folder is created, and added automatically on first access to folders created by 2.0.0–2.0.2, which do not have one yet — that ignores everything inside it, so pin ledgers, snapshots, and operation results stay out of git status without your `.gitignore` ever being touched. A `.gitignore` you placed inside `.structmap/` yourself is never overwritten; delete it if you would rather track the folder's contents. Lines that earlier versions appended to a workspace `.gitignore` are left as they are — they are harmless, and removing them is your call.
- **`.structmap/` フォルダが、自ら Git の対象外になるようにしました。** 従来はワークスペースの `.gitignore` へ `.structmap/` の行を追記していましたが、これは利用者のファイルを書き換える形であり、書き込みに失敗しても気づけないものでした。WhatAbout-Jam と同様に、フォルダの作成時に中身をすべて無視する `.gitignore` を `.structmap/` の中へ置く方式に切り替え、2.0.0〜2.0.2 で作成済みのフォルダにも、次にアクセスした時点で自動で補います。ワークスペースの `.gitignore` には一切触れません。`.structmap/` の中にご自身で置いた `.gitignore` は上書きしません。フォルダの中身を Git で管理したい場合は、そのファイルを削除してください。旧版がワークスペースの `.gitignore` へ追記した行は、そのまま残しています。害はなく、取り除くかどうかはご自身の判断にお任せします。

## [2.0.2] - 2026-12-03

### 修正 (Fixed)
- Fixed **Add Pin** sometimes doing nothing at all. The command used to locate the clicked node in the tree the provider had most recently built; whenever a refresh had re-parsed the document in the meantime, the clicked item belonged to an older parse, the lookup failed, and the command ended silently — no note prompt, no pin. Whether it worked depended on timing, and in some editors it never worked at all. Tree items now carry their own pin position, fixed when the tree was built, so pinning works regardless of later refreshes. Failures are no longer silent either: choosing **Add Pin** on a file outside any workspace now explains that pins are only available for files inside a workspace, and if a pin position ever cannot be determined, an error is shown instead of nothing happening. Invoking the command with no target (for example from the Command Palette) stays a quiet no-op, and all pre-existing tests pass unchanged.
- **ピンを付ける** を選んでも何も起きないことがあった不具合を修正しました。従来は、クリックされたノードをプロバイダが最後に構築したツリーの中で探していたため、その間に表示の更新で再パースが入ると、クリックされた項目は古いパースのものになり、照合に失敗して無言で終了していました（メモの入力欄も出ず、ピンも付きません）。成功するかどうかはタイミング次第で、エディタによっては常に失敗する状態でした。各項目がツリー構築時に自らのピン位置を持つようにし、後から更新が入ってもピン付けできるようにしました。あわせて、失敗が無言にならないようにしています。ワークスペース外のファイルで **ピンを付ける** を選ぶと、ピンはワークスペース内のファイルでのみ使える旨を表示します。ピン位置を特定できない場合も、無言で終わらずエラーを表示します。対象の無い呼び出し（コマンドパレットなど）は従来どおり静かなままです。既存テストはすべて無変更で通過しています。

## [2.0.1] - 2026-12-03

### 追加 (Added)
- **The bundled skill can now be deployed or updated from the tree view's title menu.** Like WhatAbout-Jam, the StructMap view's title bar now carries **Update Bundled Skill**: it deploys the bundled `structmap-jam` skill when it is missing and updates it when a new bundled version ships — asking before overwriting only if you edited the deployed copy yourself. The first-run offer and the Command Palette commands are unchanged.
- **ツリービューのタイトルメニューから同梱スキルを配置・更新できるようにしました。** WhatAbout-Jam と同様に、StructMap ビューのタイトルバーに **同梱スキルを更新** を置きました。未配置なら配置し、同梱スキルの新しい版があれば更新します（配置済みを自分で編集している場合のみ、上書き前に確認します）。初回起動時の確認プロンプトと、コマンドパレットのコマンドは従来どおりです。

## [2.0.0] - 2026-12-03

### 変更 (Changed)
- **StructMap-Solo is now StructMap-Jam.** The new name reflects what the extension has become: with pins, labels, and the bundled skill, the tree is now a shared board that you and your AI agent point at together — the Jam series idea behind WhatAbout-Jam. The extension ID (`masanori-satake.structmap-solo`) is unchanged, so existing installations update in place and keep their settings and ratings. The icon keeps its document-outline motif and moves to the Jam colours: a plum background with a lavender accent, the same palette as WhatAbout-Jam.
- **StructMap-Solo は StructMap-Jam に改名しました。** ピンとラベル、同梱スキルの追加によって、ツリーは AI エージェントと指し合うための盤面になりました。WhatAbout-Jam と同じ Jam シリーズへの昇格です。拡張 ID（`masanori-satake.structmap-solo`）は変更していないため、既存のインストールはそのまま更新され、設定や評価も引き継がれます。アイコンの図形（文書のアウトライン）はそのままに、色味を Jam のもの（プラム色の背景にラベンダーのアクセント、WhatAbout-Jam と同じ配色）へ変更しました。

### 追加 (Added)
- **Pins and labels for talking about structure with an AI agent.** Right-click a node and choose **Add Pin** to mark it with a label (A, B, C…) and an optional note — for example, to show your agent exactly which section to rework. A pin is anchored to the node's path: it follows edits while the node survives, and when the node disappears, its label is retired and never reused within the file. The extension keeps a per-file ledger under `.structmap/labels/` in your workspace (the `.structmap/` folder is added to `.gitignore` automatically, on a best-effort basis — if that write fails, add the line yourself so ledgers, which can contain pin notes, are not committed) and publishes a labelled snapshot of the tree under `.structmap/snapshot/`. Pins you place are yours: the agent can declare a pin handled, but it can never remove it.
- **Bundled `structmap-jam` skill.** The skill teaches your agent (GitHub Copilot / Kiro) how to read the labelled snapshot and how to request pin changes by dropping operation files into `.structmap/ops/`: the agent can add its own pins, remove its own pins, and declare your pins handled. On first run, the extension offers to copy the skill into your personal skill folders (`~/.agents/skills/structmap-jam` and `~/.kiro/skills/structmap-jam`); the **Install Bundled Skill**, **Update Bundled Skill**, and **Remove Bundled Skill** commands are available in the Command Palette whenever you need them. Everything the extension itself does stays on your machine: it makes no network calls, and pins, snapshots, and operation results are plain files in your workspace.
- **AI エージェントと構造について話すための、ピンとラベル。** ノードを右クリックして **ピンを付ける** を選ぶと、ラベル（A、B、C…）と任意のメモ付きでそのノードを指せます。たとえば「直してほしいのはこの節」とエージェントに正確に伝えるための印です。ピンはノードのパスにアンカーされ、ノードが残る限り編集に追従します。ノードが消えるとラベルは退役し、そのファイルの中では再利用されません。台帳はワークスペース内の `.structmap/labels/` にファイルごとに保存され（`.structmap/` は `.gitignore` へ自動で追加されますがベストエフォートのため、書き込みに失敗した場合は、メモを含む台帳が Git に入らないよう手動で追加してください）、ラベル付きのスナップショットが `.structmap/snapshot/` に出力されます。あなたが付けたピンはあなたのものです。エージェントは「対応済み」と申告できますが、削除することはできません。
- **同梱スキル `structmap-jam`。** エージェント（GitHub Copilot / Kiro）に、ラベル付きスナップショットの読み方と、`.structmap/ops/` へ操作ファイルを置いてピンの変更を依頼する方法を教えるスキルです。エージェントは自分のピンの追加・削除と、あなたのピンへの「対応済み」申告ができます。初回起動時に、スキルを個人のスキル置き場（`~/.agents/skills/structmap-jam` と `~/.kiro/skills/structmap-jam`）へコピーするか確認します。コマンドパレットの **同梱スキルをインストール** / **同梱スキルを更新** / **同梱スキルを削除** からもいつでも実行できます。拡張機能の側の処理はすべてこのマシンの中で完結します。外部接続を行うことはなく、ピン、スナップショット、操作結果はいずれもワークスペース内の通常のファイルです。

### 既存機能について (Existing features)
- **Nothing existing has changed.** If you do not use pins, the tree display, copy output, navigation, and settings behave exactly as in 1.9.7. This is verified mechanically: the pre-existing test suite passes unmodified, and golden tests lock the 1.9.7 outputs byte-for-byte when no labels are present. The pin layer is purely additive, and files outside a workspace are simply not pin targets.
- **既存機能に変更はありません。** ピンを使わない場合、ツリー表示、コピー出力、ジャンプ、設定はいずれも 1.9.7 とまったく同じ動作です。これは機械的にも確認しています。既存のテスト群は無変更で全通過し、ラベルの無い状態での出力は、1.9.7 の出力とバイト単位で一致することをゴールデンテストで固定しています。ピン機能は純粋な追加であり、ワークスペース外のファイルはピンの対象にならないだけです。

## [1.9.14] - 2026-12-03

### 修正 (Fixed)
- Follow-up fixes to the 1.9.13 pin/label hardening, from review of that change. A ledger file that exists but cannot be read (oversized, malformed, over the pin/retired caps, or recorded for a different file) was previously indistinguishable from a missing ledger, so adding a pin — from the tree UI or through `.structmap/ops/` — replaced it with a fresh ledger, silently discarding its pins, retired records, and label sequence. Loading now distinguishes "absent" from "unreadable": an unreadable ledger is preserved untouched and the add fails (ops records the reason as `ledger-unreadable`). The write side now enforces the same caps the parser checks: a pin add that would exceed the 10,000-pin ledger limit is refused without changing the ledger (ops reports `pin-limit`), and retired records beyond 10,000 are pruned oldest-first — labels are never reissued, because issuance depends only on the monotonic label counter, never on the retired records. Together these guarantee that a ledger the extension writes always passes its own parser on reload. A regression test for prototype pollution was also corrected so its `__proto__` fixture genuinely exercises the attack input. Behaviour for ordinary use is unchanged; all pre-existing tests pass unchanged.
- 1.9.13 のピン／ラベル層の堅牢化に対するレビュー指摘を受けてのフォローアップ修正。従来は、台帳ファイルが存在するのに読めない場合（サイズ超過、形式不正、ピン数・退役数の上限超過、別ファイルの台帳）と、台帳が存在しない場合を区別できず、ツリー UI からでも `.structmap/ops/` 経由でも、ピンを追加すると新しい台帳で上書きしてしまい、既存のピン・退役記録・ラベル採番の状態が失われていた。読込で「存在しない」と「読めない」を区別するようにし、読めない台帳は決して上書きせず、追加は失敗として返す（ops では理由を `ledger-unreadable` として記録する）。あわせて、保存側でも読込側と同じ上限を守るようにした。ピン数が台帳の上限（10,000件）に達した追加は台帳を変更せず拒否し（ops では `pin-limit` と記録する）、退役記録が10,000件を超える場合は最古のものから整理する。ラベルの払い出しは単調増加するカウンタのみに依存し、退役記録には依存しないため、整理によってラベルが再発行されることはない。これらにより、拡張が書いた台帳は必ず自らのパーサーで読み直せることを担保する。プロトタイプ汚染の回帰テストについても、フィクスチャが攻撃入力を実際に検査するよう修正した。通常の利用における動作変更はなく、既存テストはすべて無変更で通過する。

## [1.9.13] - 2026-12-03

### 修正 (Fixed)
- Hardened the pin/label layer against adversarial text, based on a focused audit of the 1.9.9–1.9.12 additions. A pin note or a document node name containing newlines could previously break the line structure of the `.structmap/snapshot/` file and forge pin entries or section headings for the agent reading it; snapshot rendering now escapes CR/LF (and strips other control characters) in node names, notes, and other free-text fields, so every value stays on its own line. Ordinary names and notes render exactly as before. The audit also added input bounds where outside text enters the layer: notes are limited to 1,000 characters, anchor paths and ledger pin/retired counts are capped at the parsers' node bound, oversized ops files (over 8 MiB) and ledger files (over 16 MiB) are refused before being read, and an over-limit note is refused at input instead of being stored. Inputs that were already safe were pinned down with regression tests: quotes and XML/HTML tags in notes stay inert literal text (tree tooltips are plain strings, never Markdown), `__proto__` keys in ledger/ops JSON do not pollute prototypes, and extremely deeply nested JSON is rejected without throwing. No behaviour changes for ordinary use; all pre-existing tests pass unchanged.
- ピン／ラベル層について、1.9.9〜1.9.12 で追加した部分を対象に敵対的テキストへの監査を行い、堅牢化した。従来は、ピンのメモやドキュメントのノード名に改行が含まれると `.structmap/snapshot/` の行構造が壊れ、エージェントが読むスナップショットに偽のピン行や節見出しを注入できた。スナップショット描画では、ノード名・メモなどの自由テキストについて CR/LF をエスケープし（その他の制御文字は除去し）、すべての値が自分の行の中に収まるようにした。通常の名前やメモの描画は従来と完全に同一である。あわせて、外からのテキストが層に入る箇所に入力上限を設けた。メモは1,000文字まで、アンカーパスと台帳のピン数・退役数はパーサーのノード上限に合わせた上限を設け、大きすぎる ops ファイル（8 MiB 超）と台帳ファイル（16 MiB 超）は読み込む前に拒否し、上限を超えるメモは保存せず入力時点で拒否する。もともと安全だった入力については回帰テストで固定した。メモ内のクォートや XML/HTML タグは無害なリテラルとして残ること（ツリーのツールチップはプレーン文字列で Markdown ではない）、台帳／ops の JSON に `__proto__` キーが含まれてもプロトタイプ汚染が起きないこと、極端に深いネストの JSON が例外なく拒否されることを確認した。通常の利用における動作変更はなく、既存テストはすべて無変更で通過する。

## [1.9.12] - 2026-12-03

### 追加 (Added)
- Bundled the `structmap-jam` skill for AI agents (GitHub Copilot / Kiro): the skill teaches the agent how to read the labelled tree snapshot in `.structmap/snapshot/`, how to request pin changes through `.structmap/ops/` (the three operations from 1.9.11), and the ownership rules (an agent can never remove a human's pin). The canonical copy lives in the repository's `.agents/skills/` with a `.kiro/skills/` mirror, and ships inside the extension package.
- Added the skill deployment mechanism: on first run the extension offers to copy the bundled skill into the personal skill folders (`~/.agents/skills/structmap-jam` and `~/.kiro/skills/structmap-jam`), where it works in every project. Deployments are tracked by a manifest (version and file hashes): an outdated unmodified deployment is refreshed automatically, an edited one asks before being overwritten, and the new "Install Bundled Skill" / "Update Bundled Skill" / "Remove Bundled Skill" commands run the same flows on demand (Remove is the pre-uninstall cleanup; edited files are kept unless deletion is confirmed). The pin feature itself is unchanged, and with no deployment the extension behaves exactly as before.
- AI エージェント（GitHub Copilot / Kiro）向けのスキル `structmap-jam` を同梱した。スキルは、`.structmap/snapshot/` のラベル付きツリー スナップショットの読み方、`.structmap/ops/` 経由のピン操作の依頼方法（1.9.11 の3操作）、所有権の原則（エージェントは人のピンを削除できない）をエージェントに教える。正本はリポジトリの `.agents/skills/` に置き、`.kiro/skills/` に写しを持ち、拡張パッケージにも同梱される。
- スキルの配置機構を追加した。初回起動時に、同梱スキルを個人のスキル置き場（`~/.agents/skills/structmap-jam` と `~/.kiro/skills/structmap-jam`）へコピーするか確認する。配置はマニフェスト（版数とファイルハッシュ）で管理し、古くなった未編集の配置は自動で更新し、編集済みの配置は上書き前に確認する。新コマンド「同梱スキルをインストール」「同梱スキルを更新」「同梱スキルを削除」から同じ処理をいつでも実行できる（削除はアンインストール前の後始末で、編集済みファイルは確認なしには消さない）。ピン機能自体に変更はなく、スキルを配置しなければ従来と完全に同じ動作である。

## [1.9.11] - 2026-12-02

### 追加 (Added)
- Added the agent-facing half of the pin layer: the extension now writes a per-file snapshot of the labelled tree to `.structmap/snapshot/` (metadata, the tree with pin labels/owners/states/notes, full anchor paths for every pin, and retired labels), and applies agent operations dropped into `.structmap/ops/`. Only three operations are accepted — `pin.add` (the extension issues the label), `pin.removeOwn`, and `pin.declareResolved` — and ownership is enforced by the extension: an op that would remove a human's pin is rejected. Every outcome (applied / failed / rejected) is recorded in `.structmap/ops-result.jsonl`. All ledger writes still go through the extension alone, and files outside any workspace remain outside the pin layer.
- ピン機能のエージェント側の受け口を追加した。拡張がファイル単位のスナップショット（メタ情報、ラベル・所有者・状態・メモを併記した木、全ピンのアンカー パス、退役ラベル）を `.structmap/snapshot/` に書き出すようになり、`.structmap/ops/` に置かれたエージェントの操作を適用するようになった。受理する操作は `pin.add`（ラベルの払い出しは拡張が行う）、`pin.removeOwn`、`pin.declareResolved` の3種のみで、所有権は拡張側で強制する（人のピンを削除しようとする操作は拒否する）。適用結果（applied / failed / rejected）はすべて `.structmap/ops-result.jsonl` に記録される。台帳の書き手は引き続き拡張のみであり、ワークスペース外のファイルはピン機能の対象外のままである。

## [1.9.10] - 2026-12-02

### 追加 (Added)
- Connected the label ledger to the tree view: nodes with a pin now show a `[A]` label prefix and a bookmark icon (a check icon once the agent has declared the pin handled, with a "(done)" suffix), while nodes without pins render exactly as before. Added the "Add Pin" / "Remove Pin" commands to the tree's right-click menu and the command palette; a pin is added immediately and an optional note can be entered afterwards. Ledgers are stored per file under the workspace's `.structmap/labels/` folder (the folder is added to `.gitignore` automatically), and files outside any workspace are not pin targets. When an edit makes a pinned node disappear, the pin is retired (its label is never reissued) and the retirement is reported in a single information message.
- 台帳をツリービューに接続した。ピン付きノードには `[A]` のラベル接頭とブックマークアイコン（エージェントが対応済みと申告したピンはチェックアイコンと「(済)」の接尾）が付くようになり、ピンの無いノードの表示は従来と完全に同一である。ツリーの右クリックメニューとコマンドパレットに「ピンを付ける」「ピンを外す」コマンドを追加した。ピンは即時に追加され、その後に任意のメモを入力できる。台帳はワークスペース直下の `.structmap/labels/` にファイル単位で保存され（フォルダは `.gitignore` へ自動追記して隠す）、ワークスペース外のファイルはピンの対象外である。編集でピンの対象ノードが消えた場合、そのピンは退役し（ラベルは再利用しない）、退役は1回の情報メッセージにまとめて通知される。

## [1.9.9] - 2026-12-02

### 追加 (Added)
- Added the label ledger core (`src/core/labels/`) for the upcoming pin feature: the per-file ledger model, deterministic label issuance (A…Z, AA…; never reissued within a ledger), anchor resolution by path + occurrence against the parsed tree, retirement judgement for pins whose anchors are gone, and validated JSON round-tripping that returns undefined instead of throwing on malformed ledgers. The module is pure logic with unit tests and is not yet connected to the tree view, so there is no user-visible change.
- ピン機能の土台となる台帳コア（`src/core/labels/`）を追加した。ファイル単位の台帳モデル、決定的なラベル採番（A…Z、AA…の順で、同一台帳内では再利用しない）、パース済みの木に対するパス＋出現順序でのアンカー照合、アンカーが消えたピンの退役判定、形式が不正な台帳では例外を投げず undefined を返す JSON 入出力を含む。VS Code 非依存の純粋ロジックとして単体テストを付けた。ツリービューにはまだ接続していないため、利用者から見える変更はない。

## [1.9.8] - 2026-12-02

### 追加 (Added)
- Added golden (characterization) tests that pin the exact outputs of the current implementation — tree structure, rendered copy text, and tree-view item labels — for representative samples of all eight supported formats, plus large YAML/JSON samples. No product code is changed; these tests are the non-degradation baseline for the upcoming StructMap-Jam 2.0.0 work.
- 現行実装の出力（ツリー構造、コピー用レンダリング文字列、ツリービューの項目ラベル）を、対応8形式の代表サンプルと比較的大きな YAML/JSON サンプルで固定するゴールデン（特性）テストを追加した。製品コードの変更はない。今後の StructMap-Jam 2.0.0 開発における非デグレードの証拠として使う。

## [1.9.7] - 2026-11-22

### セキュリティ (Security)
- Applied the shared 10,000-node budget (MAX_NODES) to the TOML, XML, Markdown, and Env parsers, which previously had no expanded-node limit. Documents exceeding the budget are now rejected with a parse error, consistent with the JSON/YAML behaviour.
- Changed the TOML range node to split large arrays by recursive binary chunking (like the JSON path) instead of expanding all remaining elements as direct children.
- Replaced the per-entry linear child search in the Env parser with a Map-based index, so inserting many entries is O(n) overall instead of O(n²).
- Masked .env values in the TreeView: env-format nodes now show a fixed-length mask in the description instead of the raw value, so secrets are not exposed in screenshots or screen shares.
- Declared Workspace Trust support explicitly in package.json (`capabilities.untrustedWorkspaces.supported: "limited"`).
- 共有の 10,000 ノード予算（MAX_NODES）を、これまで展開後ノード数の上限が無かった TOML／XML／Markdown／Env パーサにも適用した。予算を超過するドキュメントは、JSON／YAML と同様にパースエラーとして拒否する。
- TOML の範囲ノードを、残り全要素を直接の子として展開する方式から、JSON 経路と同じ再帰的な二分チャンク方式に変更した。
- Env パーサのエントリごとの線形な子探索を Map ベースの索引に置き換え、挿入全体が O(n²) ではなく O(n) になった。
- TreeView での .env 値の表示をマスクした。env 形式のノードは description に生値を出さず固定長マスクを表示し、スクリーンショットや画面共有での秘密情報の露出を防ぐ。
- package.json に Workspace Trust の対応を明示宣言した（`capabilities.untrustedWorkspaces.supported: "limited"`）。

## [1.9.6] - 2026-11-20

### セキュリティ (Security)
- **展開後ノード数の上限の抜け穴を修正（PR #73 のレビュー指摘対応）**:
  - NDJSON: 文書ルートと範囲ノードも共有の 10,000 ノード予算に含めた。10,000 行の `{}`（`maxArrayItems=2`）が範囲ノードの二分木分割で約 20,000 ノードに膨らみながら成功していた問題を修正し、超過時は `NDJSON_PARSE_ERROR` を返す。上限未満の文書は引き続き成功する
  - JSON Schema: `$ref` 解決時の予算計上にプリミティブも含め、生成する StructNode ツリーにも同じ共有予算を適用した。`$defs` に 10,000 個の `true` を置き 1,000 箇所から参照する小さい入力が 1,000 万超のノードを生成できていた問題を修正し、超過時はパースエラーにする。小規模な boolean スキーマは引き続き受理する

## [1.9.5] - 2026-11-20

### セキュリティ (Security)
- **customMappings の glob 照合における ReDoS（正規表現の破滅的バックトラッキング）を修正**:
  - glob から正規表現への変換を廃止し、トークン化＋動的計画法による照合に置き換えた。ワークスペース設定由来の細工したパターン（例: `*a` を繰り返す 22 文字のパターン）でも Extension Host が固まらない
  - パターン長（512 文字）とワイルドカード数（16 個）に上限を設け、超過したパターンは無視する。コンパイル結果はキャッシュし、評価するマッピング数にも上限（256 件）を設けた
- **展開後ノード数の上限を主経路にも導入（YAML エイリアス展開・巨大ドキュメント対策）**:
  - `objectConverter`（JSON／YAML／NDJSON の変換経路）に FrontmatterParser と同じ上限 10,000 ノードを導入し、超過時はパースエラーにする。375 バイト級の YAML エイリアス爆弾（論理的には数千万ノードに展開）が Extension Host を枯渇させない
  - NDJSON は行ごとの換算ではなく文書全体で上限を数え、変換エラーも `NDJSON_PARSE_ERROR` として返すようにした
- **JSON Schema の `$ref` ダイヤモンド参照による指数的膨張を修正**:
  - 循環ガード（祖先チェーン方式）は維持したまま、解決後の総ノード数に上限 10,000 を設けた。兄弟方向に同じ定義を繰り返し参照するスキーマ（1.7KB 入力が解決後 158MB に膨張するケース）でも展開を打ち切り、パースエラーにする
- **設定値のクランプ（ワークスペース設定でサイズ保護を無効化できないように）**:
  - `structMap.maxFileSizeMB` に範囲 0.1–50 を付け、0 以下は「無制限」ではなく既定値 5MB として扱う。`structMap.maxArrayItems` は上限 1000、`structMap.debounceMs` は範囲 0–5000 を追加
  - package.json のスキーマに加え、設定の読み取り箇所とサービス入口でも同じ範囲にクランプする

## [1.9.4] - 2026-11-11

### 修正 (Fixed)
- **Markdown プレビューにフォーカスがあるとツリーのノードをクリックしてもジャンプしない問題を修正**:
  - ジャンプ先を「フォーカスのあるエディタ」ではなく、ツリーが対象としている文書で解決するようにした。プレビューでクリックや文字列選択をした後でも、ノードクリックでジャンプする
  - 対象文書のエディタが表示されている場合（ソースとプレビューの横並び表示など）はそのエディタへジャンプし、表示されていない場合（プレビューのみ表示など）はソースを横に開いてジャンプする

## [1.9.3] - 2026-11-11

### 修正 (Fixed)
- **Markdown プレビューをクリックするとツリー表示が解除される問題を修正**:
  - プレビューなどの非テキストエディタにフォーカスが移っても、最後に対象だった文書のツリーと展開状態をそのまま維持するようにした。元の文書タブに戻ったときも展開状態はリセットされない
  - プレビュー表示中でも「ツリー構造をコピー」「可視ツリー構造をコピー」「型表示の切り替え」が、維持されている対象文書に対して動作するようにした
  - 対象の文書を閉じた場合は保持を破棄し、従来通り「アクティブなエディタがありません」の表示に戻る。別の対応ファイルを開いた場合の切り替えや、対応外ファイルを開いた場合の表示は従来通り

## [1.9.2] - 2026-11-09

### セキュリティ (Security)
- **XML パーサーにおける DOCTYPE 内部サブセットの終端判定および境界処理の堅牢化**:
  - `XmlParser` において、`<!...>` 宣言（DOCTYPE 宣言等）内の DTD 内部サブセット（`[...]`）およびクォート内の `>` を考慮して正確な終端位置を特定する `findDeclarationClosingBracket` を実装
  - 内部サブセット中のクォートやタグ定義による早期の閉じ判定を防ぎ、DTD 宣言内容の不正な要素タグ誤認（Parser Desync / 偽装ノード挿入）および未終了宣言の検出漏れを防止

## [1.9.1] - 2026-11-07

### 変更 (Changed)
- **アイコンを変更**: MeetDock-Solo のデザイン言語（角アールの四角形、横線・縦線を滑らかにつないだ白線、黄色のアクセント1点）に統一した新アイコンに差し替えた。背骨とインデントした横バーで、1つの文書・データのアウトライン構造を表す図案。従来の紫グラデーションをやめ、シリーズの他拡張（SkillMap-Solo、SkillTrace-Solo）とも背景色・角アール・線の文法を揃えている

## [1.9.0] - 2026-11-04

### 削除 (Removed)
- **重複していた設定項目 `structMapSolo.customMappings` を削除**:
  - `structMap.customMappings` と同一定義の重複項目が設定画面に並んでいたものを解消し、`structMap.*` への一本化を行った
  - コード側に残っていた `structMapSolo` へのフォールバック読みもあわせて削除した（`structMap` 側にデフォルト値があるため実質的には機能していなかった互換措置の整理）
  - `settings.json` に `structMapSolo.customMappings` を記述している場合は、今後は `structMap.customMappings` への移行が必要

## [1.8.1] - 2026-11-02

### セキュリティ (Security)
- **Env パーサーの引用符境界判定およびコメント除去の堅牢化**:
  - `EnvParser` において、エスケープされた引用符（`\"`）を含む値や未終了引用符の境界判定を共通ヘルパー（`extractQuotedString`）に集約
  - 未終了文字列や末尾エスケープ付き引用符に対する誤った閉じ引用符判定および不適切なコメント切断・アンエスケープを防止

## [1.8.0] - 2026-11-02

### 追加 (Added)
- **NDJSON (Newline Delimited JSON) フォーマットサポート**:
  - 改行区切り JSON（`.ndjson`, `.jsonl`）の各行を独立してパースし、`Line <物理行番号>` 形式でツリー表示する軽量・ゼロ依存パーサー（`NdjsonParser`）を実装
  - 大量行データに対応する配列同様の Chunking 機能（`maxArrayItems` に基づく `[Line 1 .. Line 50]` 形式の範囲ノード化）をサポート
  - 構文エラー発生行を特定した `NDJSON_PARSE_ERROR` の伝播および多言語エラー表示
  - `NodeNavigator` による NDJSON 行およびプロパティ位置へのジャンプに対応
- **Env (.env / Dotfile) フォーマットサポート**:
  - `.env`, `.env.*`（例: `.env.local`, `.env.production`）の設定ファイル解析に対応したゼロ依存パーサー（`EnvParser`）を実装
  - キーのプレフィックス（アンダースコア `_` またはドット `.` 区切り）に基づく再帰的な自動グループ化・階層化表示
  - 引用符（`"..."`, `'...'`）のアンエスケープ処理および型推論（number, boolean, null, string）に対応
  - `NodeNavigator` による Env キーへのジャンプに対応

## [1.7.3] - 2026-11-01

### 修正 (Fixed)
- **「可視ツリー構造をコピー」でカスタムマッピングが反映されない不具合を修正**:
  - `structmap-solo.copyVisibleTree` が `structMap.customMappings` の設定をパーサーに渡しておらず、カスタムマッピングで紐付けたファイルを正しく解析できない問題を修正
  - 「ツリー構造をコピー」と「可視ツリー構造をコピー」の両方がカスタムマッピングを使うことを確認するテストを追加

### 変更 (Changed)
- **パッケージ作成時の重複した Lint 実行を削減**:
  - `vscode:prepublish` をビルド（`tsc -p ./`）のみに変更。Lint・型チェック・版チェックは `npm test` の `pretest` で 1 回だけ実行し、リリース時の Lint 実行回数を 2 回から 1 回に削減

## [1.7.2] - 2026-11-01

### 変更 (Changed)
- **README.md の構成を MeetDock-Solo と統一**:
  - バッジを Version / Marketplace / Open VSX / GitHub Release の4種に揃え、バッジ直下のロゴ画像を削除
  - 目次、インストール/アップデート方法、使い方、コマンド一覧表、設定一覧表、動作要件、開発者向けドキュメントの各セクションを追加
  - 見出しに絵文字を付与し、日本語側の見出しを日本語のみに統一
  - スクリーンショットを日本語セクションにも掲載
- **言語切り替えリンクのアンカーを修正**:
  - `<a name="...">` を `<a id="...">` に変更し、アンカー名を ASCII（`english` / `japanese`）に変更
  - 目次の各見出しにも ASCII の ID（`en-*` / `ja-*`）を付与し、目次のリンク先を変更
- **README のアンカーチェックスクリプトを追加**:
  - `scripts/check-readme-anchors.js` を追加し、`##` / `###` 見出しへの ID 付け忘れ、目次リンク先の不一致、ID の重複を検出
  - `npm run lint`（CI）および pre-commit フック（`scripts/run-pre-commit-check.sh`）から実行

## [1.7.1] - 2026-11-01

### 修正 (Fixed)
- **VSIX パッケージから不要なファイルを除外**:
  - `.vscodeignore` を見直し、テストコード（`__tests__/`）、ソースマップ（`*.map`）、AI エージェント関連ファイル（`AGENTS.md`、`.jules/`、`.agents/`、`.kilo/`）、アイコンの元データ（`assets/icon.svg`）を同梱しないよう変更
- **開発用依存関係の脆弱性を修正**:
  - `npm audit fix` により `@azure/msal-node` / `@azure/identity`（`@vscode/vsce` 経由、high）を修正版へ更新
  - 拡張機能本体の動作に影響する依存関係の変更はなし

## [1.7.0] - 2026-11-01

### 変更 (Changed)
- **CI/CD ワークフローの共通化**:
  - 単一の `build-and-publish.yml` を廃止し、`masanori-satake/common-workflows` の再利用可能ワークフローを呼び出す構成へ移行
  - `code-quality.yml`（`base-ci-vscode.yml` 呼び出し: 版チェック・Lint・テスト・ビルド）を追加
  - `release-package.yml`（`base-release-vscode.yml` 呼び出し: 手動実行による VSIX 再生成と Marketplace / Open VSX / GitHub Release への公開）を追加
  - `security-scan.yml`（`base-security.yml` 呼び出し: `package.json` / `package-lock.json` の脆弱性スキャン）を新規導入
- **npm スクリプトの追加・統一**:
  - `check-version`、`check-version-bump`、`update-version`、`check-types`（`tsc --noEmit`）を追加
  - `compile` および `pretest` で `check-version` → `check-types` → `lint` → `tsc -p ./` を順に実行するよう変更（`package`（`vsce package`）は `vscode:prepublish` 経由で `compile` の検証を実行）
  - バージョン一括更新スクリプト `scripts/update-version.js` を共通テンプレートから導入

## [1.6.2] - 2026-11-01

### ドキュメント (Documentation)
- **README.md の多言語化対応**:
  - 英語圏ユーザー向けに README.md を多言語構成（英語・日本語）へと刷新
  - 英語セクションを上部に配置し、言語切り替えナビゲーションを追加
  - 各種機能説明、利用例、プライバシーポリシー等の英語記述を追加

## [1.6.1] - 2026-11-01

### ドキュメント (Documentation)
- **README.md の更新**:
  - 対応フォーマットおよび型表示（Type Mode）の説明に XML、TOML、JSON Schema を追加
  - 設定およびコマンドに関する概要セクションを追加
  - ロードマップから完了済みの TOML サポート項目を削除
- **設計ドキュメント (`docs/`) の最新化**:
  - `docs/ARCHITECTURE.md`, `docs/DATA_MODEL_AND_PARSERS.md`, `docs/VIEWSTATE_AND_CONFIG.md`, `docs/ADDING_NEW_FORMAT.md` において、実装済み機能（XML, TOML, JSON Schema, カスタムマッピング）との記述乖離を解消

## [1.6.0] - 2026-10-31

### 追加 (Added)
- **TOML フォーマットサポート**:
  - 外部依存ゼロ（Vanilla TS/JS）の安全で決定論的な TOML パーサー（`TomlParser`, `parseTomlToStructNode`）を実装
  - テーブル（`[table]`）、ネストしたテーブル、テーブルの配列（`[[table]]`）、インラインテーブル、インライン配列に対応
  - `NodeNavigator` による TOML セクションおよびキー位置へのジャンプに対応
- **カスタムマッピング（settings.json）連携**:
  - `structMap.customMappings` および `structMapSolo.customMappings` のデフォルト設定に `"*.toml": "toml"` を統合
  - `StructMapService` での TOML 自動拡張子・カスタムマッピングルーティングおよび型表示（`supportsTypes`）対応

## [1.5.1] - 2026-10-31

### セキュリティ (Security)
- JSON Schema パーサーの `$ref` ポインター解決（`resolveJsonPointer`）において、`__proto__`, `prototype`, `constructor` 等のプロトタイププロパティへの走査防止および `Object.prototype.hasOwnProperty` による厳格なプロパティ検証を追加し、Prototype Pollution および意図しない組み込みプロパティ走査を防止

## [1.5.0] - 2026-10-31

### 追加 (Added)
- JSON Schema フォーマットの構造解析およびツリー表示サポートを追加
- ルートプロパティの `$schema`, `properties`, `definitions`, `$defs` に基づく JSON と JSON Schema の自動識別を実装
- `$ref` ポインターのインライン展開および参照元メタデータバッジ（`🔗 [Ref: ...]`）の付与に対応
- 祖先チェーン追跡による循環参照ガード（`[Circular Reference]`）を実装し、無限ループ・スタックオーバーフローを防止
- `definitions` / `$defs` を専用ルートグループ（`[Definitions]`）へ集約、および `oneOf` などの複合型インデックス展開に対応
- settings.json での汎用カスタムマッピング設定（`structMap.customMappings`）を追加し、任意のグロブパターン（例: `*_config.json`, `*.xlf`）と各フォーマット（JSON, YAML, XML, Markdown, JSON Schema）の紐付けに対応

## [1.4.0] - 2026-10-31

### 追加 (Added)
- XML フォーマット (`.xml`) の構造解析およびツリー表示サポートを追加
- 外部ライブラリ非依存（Vanilla JS）の軽量な XML パーサー / トークナイザーを実装
- XML タグ属性の保持・TreeView への表示（`@attr`）およびテキストノードの決定論的マッピングに対応
- XML ドキュメントにおける型情報表示（Toggle Types）およびノードクリックによるエディタジャンプ（Node Navigation）に対応

## [1.3.1] - 2026-10-30

### 追加 (Added)
- Open VSX Registry への自動パブリッシュ（`npx ovsx publish`）対応を CI ワークフローに追加

## [1.3.0] - 2026-10-26

### 追加 (Added)
- 「可視ツリー構造をコピー（Copy Visible Tree）」コマンド (`structmap-solo.copyVisibleTree`) を追加
- TreeView で現在展開されている可視ノードのみを対象としてツリー構造テキスト（Unicode/ASCII罫線）をクリップボードにコピーする機能を実装

## [1.2.3] - 2026-10-26

### 変更・最適化 (Changed / Optimized)
- NodeNavigator (`NodeNavigator.ts`) における Markdown・YAML の行スキャンおよびインデント計算にファストパス文字チェックを適用し、大容量ドキュメントでのツリージャンプ処理速度を大幅に向上

## [1.2.2] - 2026-10-26

### 修正 (Fixed)
- パッチバージョンを `1.2.2` に更新
- CI ワークフロー (`build-and-publish.yml`) のビルドジョブにバージョン昇格チェックステップを追加し、VSIX 包含ファイルの更新時におけるバージョン昇格漏れを自動検知するよう改善

## [1.2.1] - 2026-10-25

### 変更・最適化 (Changed / Optimized)
- Markdownパーサー (`MarkdownParser.ts`) における行スキャンのファストパス処理を追加し、大規模文書の解析時間を約31%短縮

## [1.2.0] - 2026-10-25

### 追加 (Added)
- ツリービューのタイトルバーに「すべて展開（Expand All）」および「すべて集約（Collapse All）」ボタンを追加
- 配列の要素数が `maxArrayItems` を超える場合の範囲ノード（例: `[50 .. 99]`）に対する自動展開制限機能を実装（範囲ノードは折りたたんだ状態で保持）
- 一部展開／一部集約状態からの「すべて展開」および「すべて集約」操作をサポート

## [1.1.0] - 2026-10-25

### 追加 (Added)
- 配列構造の全要素表示および範囲ノード（例: `[1 .. 999]`）による分割表示をサポート
- 拡張機能設定 `structMap.maxArrayItems`（デフォルト 50）を追加し、配列要素を直接表示する上限数を設定可能に改善
- 範囲ノードを選択した際のエディタジャンプ（Jump to Node）およびツリーコピー（Copy Tree）に対応

## [1.0.2] - 2026-10-25

### 修正 (Fixed)
- 対象ファイル（Markdown、JSON、YAML 等）に応じて「Toggle Types」ボタンの有効/無効（Enable/Disable）を切り替えるように対応
- Markdown など型情報の表示に対応していないファイルを開いている場合に「Toggle Types」ボタンを無効化（グレーアウト）するよう改善

## [1.0.1] - 2026-10-25

### 修正 (Fixed)
- `.vscodeignore` による `node_modules` の誤除外を修正し、パッケージに実行時依存パッケージ（`js-yaml`）が含まれるように修正
- 拡張機能のアクティベーション失敗により `structmap-solo.refresh` 等のコマンドが見つからなくなる不具合（`command 'structmap-solo.refresh' not found`）を解消
- `activationEvents` に対象言語（`onLanguage:markdown`, `onLanguage:json`, `onLanguage:yaml`）を追加

## [1.0.0] - 2026-10-25

### 初版リリース (Initial Release)
- StructMap-Solo の初版リリース (v1.0.0)
- Markdown、JSON、YAML ファイルのツリー構造可視化（サイドバー Explorer View）
- Unicode / ASCII 罫線切り替え機能
- データ型表示（Type Mode）トグル機能
- ツリーテキストコピー機能（Copy Tree）
- ノードクリックによるエディタジャンプ機能（Node Navigation）
- リアルタイム自動更新機能（Auto Refresh）
- ローカル処理・完全プライバシー保護（No Telemetry, No Cloud, No AI）

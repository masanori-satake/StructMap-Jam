# StructMap-Jam

[![Version](https://img.shields.io/badge/version-v2.0.11-blue.svg)](package.json)
[![Visual Studio Marketplace](https://vsmarketplacebadges.dev/version/masanori-satake.structmap-solo.svg?label=Marketplace&color=blue)](https://marketplace.visualstudio.com/items?itemName=masanori-satake.structmap-solo)
[![Open VSX](https://img.shields.io/open-vsx/v/masanori-satake/structmap-solo?label=Open%20VSX)](https://open-vsx.org/extension/masanori-satake/structmap-solo)
[![GitHub release (latest by date)](https://img.shields.io/github/v/release/masanori-satake/StructMap-Jam)](https://github.com/masanori-satake/StructMap-Jam/releases)

<p align="center">
  <strong>Language / 言語:</strong> <a href="#english">English</a> | <a href="#japanese">日本語</a>
</p>

---

<a id="english"></a>
## English

**StructMap-Jam** is a lightweight, 100% local VS Code extension that visualizes the structure of Markdown, JSON, YAML, XML, TOML, JSON Schema, NDJSON, and Env (.env) files as a tree in your Explorer sidebar.

As documents and configuration files grow larger and more complex, grasping the overall structure and getting to a specific node or heading becomes harder. StructMap-Jam parses the active file in real time, so you can explore and navigate object trees and document outlines interactively. Everything runs locally — the extension itself uses no AI and calls no external services. New in 2.0: pin nodes with labels (A, B, C…) and point at the same structure together with your AI agent, through the bundled `structmap-jam` skill. If you never use pins, nothing changes: every existing feature works exactly as before.

![StructMap View Screenshot](docs/screenshot.png)

---

<a id="en-toc"></a>
### 📑 Table of Contents

- [💡 Key Features](#en-key-features)
- [📂 Supported Formats](#en-supported-formats)
- [📦 Installation & Updates](#en-installation)
- [🚀 How to Use](#en-how-to-use)
- [⌨️ Commands](#en-commands)
- [🔧 Settings](#en-settings)
- [📋 Requirements](#en-requirements)
- [🔒 Data Storage & Privacy](#en-privacy)
- [🧭 Roadmap](#en-roadmap)
- [🛠️ Developer Documentation](#en-developer-docs)
- [📄 License](#en-license)

---

<a id="en-key-features"></a>
### 💡 Key Features

1. **Real-Time Structure Visualization**
   - **TreeView**: Displays the document structure of the active editor file in the `StructMap` view of the Explorer sidebar.
   - **Auto Refresh**: Debounced real-time automatic re-rendering upon editor changes.

2. **Node Navigation**
   - Click any node in the tree to instantly jump to the corresponding line and position in the editor.

3. **Expand All / Collapse All**
   - Bulk expand or collapse tree nodes (auto-expansion is safely limited for large arrays exceeding `maxArrayItems`).

4. **Copy Tree as Text**
   - Copy the entire tree or the visible (expanded) tree as plain text to your clipboard.
   - Switch tree drawing styles between Unicode lines (`└─`, `├─`) and ASCII lines (`--`, `|--`) with a single click.

5. **Display Toggles**
   - **Type Mode**: Toggle data type visibility for supported formats (JSON, YAML, XML, TOML, JSON Schema, NDJSON, Env).
   - **Root Display**: Show or hide the root node.
   - Display settings are preserved across editor restarts.

6. **Local First / Privacy First**
   - All parsing and rendering run entirely on your local machine, with zero telemetry and zero external network calls. The extension contains no AI of its own — the optional agent collaboration (feature 7) works entirely through plain files on your machine.

7. **Pins & Labels for Agent Collaboration (Optional)**
   - Pin nodes in the tree with labels (A, B, C…) and optional notes, so you and your AI agent can point at the same structure.
   - The bundled `structmap-jam` skill lets the agent read a labelled snapshot of the tree and pin nodes of its own. The agent can declare your pins handled, but it can never delete them.
   - In the editor, an open pin washes its whole section in plum — details on hover, and a pulse when you jump to it (toggle: `structMap.pinHighlights`).
   - Everything lives in plain files on your machine: pins and snapshots in your workspace, the skill in your personal folders — and the extension itself still makes no network calls.

---

<a id="en-supported-formats"></a>
### 📂 Supported Formats

- **Markdown** (`.md`, `.markdown`)
- **Markdown + Frontmatter** (Markdown with YAML Frontmatter)
- **JSON** (`.json`)
- **JSON Schema** (Auto-detection for `.json`, `$ref` inline expansion, circular reference protection, `[Definitions]` grouping)
- **YAML** (`.yml`, `.yaml`)
- **XML** (`.xml`)
- **TOML** (`.toml`)
- **NDJSON** (`.ndjson`, `.jsonl` - Newline Delimited JSON with physical line index and chunking)
- **Env** (`.env`, `.env.*` - Dotfiles with recursive prefix grouping and type inference)
- **Custom Mappings** (Bind any custom file extension, prefix, or suffix via `structMap.customMappings` in `settings.json`)

---

<a id="en-installation"></a>
### 📦 Installation & Updates

#### Method 1: Install from Visual Studio Marketplace (Recommended)

##### A. Install via VS Code UI
1. Open VS Code and click the **Extensions icon** on the Activity Bar (`Ctrl+Shift+X` / `Cmd+Shift+X`).
2. Search for `StructMap-Jam`.
3. Click the **Install** button.

##### B. Install via Web Browser
1. Visit the [StructMap-Jam Marketplace Page](https://marketplace.visualstudio.com/items?itemName=masanori-satake.structmap-solo).
2. Click **Install** and follow the browser prompts to open and install in VS Code.

---

#### Method 2: Install from Open VSX Registry

For VSCodium, Gitpod, Eclipse Theia, or environments configured with Open VSX:
1. Visit the [StructMap-Jam Open VSX Page](https://open-vsx.org/extension/masanori-satake/structmap-solo).
2. Install via your editor's extension manager or download the `.vsix` package directly.

---

#### Method 3: Install from VSIX Package File (Offline / Manual)

1. Go to the [GitHub Releases](https://github.com/masanori-satake/StructMap-Jam/releases) page.
2. Download the `.vsix` file (e.g., `structmap-solo-2.0.11.vsix`) under Assets.
3. In VS Code Extensions view (`Ctrl+Shift+X`), click the **"..." (Views and More Actions)** icon at the top right, select **Install from VSIX...**, and choose the downloaded file.

---

<a id="en-how-to-use"></a>
### 🚀 How to Use

#### 1. Viewing the Structure
1. Open a supported file (Markdown, JSON, YAML, XML, TOML, etc.) in the editor.
2. Open the **Explorer** view and expand the `StructMap` view. The structure of the active file is displayed as a tree.
3. Click any node to jump to the corresponding position in the editor.

#### 2. Operating the Tree
- Use the icons on the `StructMap` view title bar to copy the tree, expand/collapse all nodes, and toggle types, tree style, or root display.
- All commands are also available from the Command Palette (`Ctrl+Shift+P` / `Cmd+Shift+P`) under the `StructMap` category.

#### 3. Examples

##### Markdown
```markdown
# Project
## Design
### Database
```
**StructMap View:**
```text
Project
└─ Design
   └─ Database
```

##### JSON
```json
{
  "users": []
}
```
**StructMap View:**
```text
users []
```

#### 4. Pins and the Agent Skill

Right-click a node in the tree and choose **Add Pin** to mark it with a label (A, B, C…) and an optional note — for example, to tell your AI agent exactly which section to rework. Choosing **Add Pin** first asks for the note: confirming it (an empty note is fine) places the pin, while pressing Esc cancels and places nothing. Choose **Remove Pin** to take a pin off. A pin follows edits while its node survives; when the node disappears, the label is retired and never reused within the file. Pins are stored per file under `.structmap/labels/` in your workspace (the `.structmap/` folder carries its own `.gitignore` that ignores everything inside it, so it stays out of git without your workspace's `.gitignore` ever being touched), and a labelled snapshot of the tree is published under `.structmap/snapshot/` for the agent to read.

Pinned sections are marked in the editor, too: an open pin lays a translucent plum wash over the node's whole section — its own line a step stronger, the rest fainter — so you can see at a glance which section a pin points at. Hovering the wash shows the pin's label, owner, note, and status. Jumping to a pinned node pulses its section once, and so does an agent pin arriving for the file on screen. Pins the agent has declared handled are not washed. To keep the editor unmarked, turn this off with the `structMap.pinHighlights` setting.

The bundled `structmap-jam` skill teaches the agent this shared board: the agent reads the snapshot, pins nodes of its own, and can declare your pins handled — but it can never delete them; removing a pin is always your call. On first run the extension offers to copy the skill into your personal skill folders (`~/.agents/skills/structmap-jam` and `~/.kiro/skills/structmap-jam`), where it works in every project. You can also run **Install Bundled Skill**, **Update Bundled Skill**, or **Remove Bundled Skill** from the Command Palette at any time.

---

<a id="en-commands"></a>
### ⌨️ Commands

| Command Name | Command ID | Description |
| :--- | :--- | :--- |
| **Copy Tree** | `structmap-solo.copyTree` | Copy the entire tree as text |
| **Copy Visible Tree** | `structmap-solo.copyVisibleTree` | Copy only the currently expanded (visible) nodes as text |
| **Expand All** | `structmap-solo.expandAll` | Expand all tree nodes |
| **Collapse All** | `structmap-solo.collapseAll` | Collapse all tree nodes |
| **Toggle Types** | `structmap-solo.toggleTypes` | Toggle data type visibility (supported formats only) |
| **Toggle Tree Style** | `structmap-solo.toggleTreeStyle` | Switch between Unicode and ASCII tree lines |
| **Toggle Root** | `structmap-solo.toggleRoot` | Show or hide the root node |
| **Refresh** | `structmap-solo.refresh` | Refresh the StructMap view |
| **Add Pin** | `structmap-solo.pinNode` | Pin the selected node with a label and an optional note |
| **Remove Pin** | `structmap-solo.unpinNode` | Remove the pin from the selected node |
| **Install Bundled Skill** | `structmap-solo.installSkills` | Copy the bundled `structmap-jam` skill into your personal skill folders |
| **Update Bundled Skill** | `structmap-solo.updateSkills` | Update the deployed skill to the bundled version |
| **Remove Bundled Skill** | `structmap-solo.removeSkills` | Remove the deployed skill from your personal skill folders |

---

<a id="en-settings"></a>
### 🔧 Settings

| Setting | Default | Description |
| :--- | :--- | :--- |
| `structMap.autoRefresh` | `true` | Enable automatic refresh of the StructMap view |
| `structMap.debounceMs` | `500` | Debounce delay for view updates (milliseconds) |
| `structMap.maxFileSizeMB` | `5` | Maximum file size to process (MB) |
| `structMap.maxArrayItems` | `50` | Maximum number of array items to display directly before chunking |
| `structMap.customMappings` | `{ "*.toml": "toml" }` | Custom glob pattern mappings to parser formats (e.g. `{ "*_config.json": "json", "*.xlf": "xml" }`) |
| `structMap.pinHighlights` | `true` | Highlight pinned sections in the editor with a plum wash, a hover card, and a pulse on jump |

Settings can be changed via VS Code Settings (`Ctrl+,` / `Cmd+,`).

---

<a id="en-requirements"></a>
### 📋 Requirements

- **VS Code**: `v1.85.0` or later
- **OS**: Windows, macOS, Linux

---

<a id="en-privacy"></a>
### 🔒 Data Storage & Privacy

All parsing and rendering occur locally. The extension itself has no telemetry, uses no cloud service, and contains no AI — and it **never** transmits your input text or active document contents over any network. Only display settings (type mode, tree style, root display) are stored locally via `ExtensionContext.globalState`.

Pin data, tree snapshots, and operation results are stored only in the `.structmap/` folder inside your workspace, and the bundled skill is copied only into your personal skill folders (`~/.agents/skills`, `~/.kiro/skills`) on this machine. The `.structmap/` folder carries its own `.gitignore` that ignores everything inside it, so pin notes are not committed by accident; your workspace's `.gitignore` is never modified. When you use the agent collaboration, the snapshot reaches your agent through these local files; what your agent itself sends over the network is governed by that agent's own settings and terms, not by this extension.

---

<a id="en-roadmap"></a>
### 🧭 Roadmap

- **Workspace Mode**: Overview and structural visualization across entire workspace folders or multiple files.

---

<a id="en-developer-docs"></a>
### 🛠️ Developer Documentation

- Architecture: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- Data Flow & Events: [docs/DATA_FLOW_AND_EVENTS.md](docs/DATA_FLOW_AND_EVENTS.md)
- Data Model & Parsers: [docs/DATA_MODEL_AND_PARSERS.md](docs/DATA_MODEL_AND_PARSERS.md)
- View State & Config: [docs/VIEWSTATE_AND_CONFIG.md](docs/VIEWSTATE_AND_CONFIG.md)
- Adding a New Format: [docs/ADDING_NEW_FORMAT.md](docs/ADDING_NEW_FORMAT.md)

---

<a id="en-license"></a>
### 📄 License

[MIT License](LICENSE)

---

<a id="japanese"></a>
## Japanese (日本語)

**StructMap-Jam** は、Markdown、JSON、YAML、XML、TOML、JSON Schema、NDJSON、Env (.env) ファイルの構造を、エクスプローラーのサイドバーにツリーで表示する、軽量で 100% ローカル動作の VS Code 拡張機能です。

ドキュメントや設定ファイルが大規模化・複雑化すると、全体構造の把握や特定のノード・見出しへのアクセスが困難になります。StructMap-Jam は、エディタで開いているファイルをリアルタイムに解析し、アウトラインやオブジェクトのツリー構造を対話的に表示・操作できるようにします。処理はすべてローカルで完結し、拡張機能自体が AI や外部サービスを使うことはありません。2.0 では、ノードにラベル（A、B、C…）付きのピンを付け、同梱スキル `structmap-jam` を通じて AI エージェントと「同じ構造」を指し合えるようになりました。ピンを使わない場合、既存機能の見た目も動作も従来と変わりません。

![StructMap ビューのスクリーンショット](docs/screenshot.png)

---

<a id="ja-toc"></a>
### 📑 目次

- [💡 主な機能](#ja-key-features)
- [📂 対応フォーマット](#ja-supported-formats)
- [📦 インストール/アップデート方法](#ja-installation)
- [🚀 使い方](#ja-how-to-use)
- [⌨️ コマンド](#ja-commands)
- [🔧 設定](#ja-settings)
- [📋 動作要件](#ja-requirements)
- [🔒 データの保存について](#ja-privacy)
- [🧭 ロードマップ](#ja-roadmap)
- [🛠️ 開発者向けドキュメント](#ja-developer-docs)
- [📄 ライセンス](#ja-license)

---

<a id="ja-key-features"></a>
### 💡 主な機能

1. **リアルタイムの構造可視化**
   - **ツリー表示**: エディタで開いているドキュメントの構造を、エクスプローラーサイドバーの `StructMap` ビューに表示します。
   - **自動更新**: ドキュメントの編集内容をデバウンス処理付きでリアルタイムに自動追従・再描画します。

2. **ノードジャンプ**
   - ツリー内のノードをクリックすると、エディタの対応する行・位置へ即座にカーソルが移動します。

3. **すべて展開・すべて集約**
   - ツリーノードの一括展開・一括集約に対応しています（※配列要素数が `maxArrayItems` を超える場合の範囲ノード等は自動展開を制限）。

4. **ツリーのテキストコピー**
   - ツリー全体、または表示中（展開済み）のツリーをテキストとしてクリップボードにコピーできます。
   - ツリー描画スタイルを Unicode 罫線（`└─`, `├─`）と ASCII 罫線（`--`, `|--`）でワンクリックで切り替えられます。

5. **表示の切り替え**
   - **型表示**: 対応フォーマット（JSON、YAML、XML、TOML、JSON Schema、NDJSON、Env）のデータ型の表示/非表示を切り替えられます。
   - **ルート表示**: ルートノードの表示/非表示を切り替えられます。
   - 表示設定はエディタを再起動しても保持されます。

6. **ローカルファースト・プライバシーファースト**
   - すべての解析・描画処理がローカル環境で完結します。テレメトリや外部接続は行いません。拡張機能自体に AI は組み込まれておらず、エージェントとの連携（機能 7）も、このマシン上の通常のファイルを介して行われます。

7. **ピンとラベルによるエージェント連携（任意）**
   - ツリーのノードにラベル（A、B、C…）と任意のメモ付きのピンを付け、AI エージェントと「同じ構造」を指し合えます。
   - 同梱スキル `structmap-jam` により、エージェントはラベル付きツリーのスナップショットを読んで自分のピンも付けられます。あなたのピンへ「対応済み」を申告することはできますが、削除することはできません。
   - エディタ内では、対応中のピンの節全体にプラム色の背景が敷かれ、ホバーで詳細が見え、ジャンプすると一度だけ光ります（切り替えは `structMap.pinHighlights`）。
   - いずれもこのマシン上の通常のファイルです。ピンとスナップショットはワークスペース内、スキルは個人フォルダ内にあり、拡張機能自体が外部接続を行うことはありません。

---

<a id="ja-supported-formats"></a>
### 📂 対応フォーマット

- **Markdown** (`.md`, `.markdown`)
- **Markdown + Frontmatter** (YAML Frontmatter 付き Markdown)
- **JSON** (`.json`)
- **JSON Schema** (`.json` 自動識別、`$ref` インライン展開、循環参照保護、`[Definitions]` 集約)
- **YAML** (`.yml`, `.yaml`)
- **XML** (`.xml`)
- **TOML** (`.toml`)
- **NDJSON** (`.ndjson`, `.jsonl` - 改行区切り JSON、物理行番号表示・チャンキング対応)
- **Env** (`.env`, `.env.*` - プレフィックスによる再帰的グループ化・型推論対応)
- **カスタムマッピング** (`settings.json` での `structMap.customMappings` による任意の拡張子・プレフィックス・サフィックスの紐付け)

---

<a id="ja-installation"></a>
### 📦 インストール/アップデート方法

本拡張機能は **Visual Studio Marketplace** または **Open VSX Registry** から直接インストールできます（推奨）。Marketplace からインストールした場合、VS Code によって拡張機能のバージョン確認および自動アップデートが自動的に行われます。

#### 方法 1: Visual Studio Marketplace からのインストール（推奨）

##### A. VS Code UI からインストール
1. VS Code を開き、左側のアクティビティバーにある **拡張機能アイコン**（`Ctrl+Shift+X` / `Cmd+Shift+X`）をクリックします。
2. 検索窓に `StructMap-Jam` と入力します。
3. 一覧に表示された **StructMap-Jam** の **「インストール (Install)」** ボタンをクリックします。

##### B. VS Code Marketplace Web ページからインストール
1. [Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=masanori-satake.structmap-solo) の StructMap-Jam ページにアクセスします。
2. **「Install」** ボタンをクリックし、ブラウザの指示に従って VS Code で開いてインストールします。

---

#### 方法 2: Open VSX Registry からのインストール

VSCodium や Gitpod、Eclipse Theia など Open VSX を利用する環境の場合：
1. [Open VSX Registry の StructMap-Jam ページ](https://open-vsx.org/extension/masanori-satake/structmap-solo) にアクセスします。
2. エディタの拡張機能ビューから検索してインストールするか、`.vsix` パッケージをダウンロードしてインストールします。

---

#### 方法 3: VSIX パッケージファイルからのインストール（オフライン環境等）

ネットワーク制限のある環境やテスト目的で `.vsix` ファイルから直接インストール・更新を行う手順は以下の通りです。

##### 手順 1: VSIX ファイルのダウンロード
1. 本リポジトリの [GitHub Releases](https://github.com/masanori-satake/StructMap-Jam/releases) ページにアクセスします。
2. 最新リリースの **Assets** セクションから、`.vsix` ファイル（例: `structmap-solo-2.0.11.vsix`）をダウンロードします。

##### 手順 2: VS Code へのインストール
1. VS Code の拡張機能ビュー（`Ctrl+Shift+X` / `Cmd+Shift+X`）を開きます。
2. 右上の **「...」（その他の操作）アイコン** をクリックし、**「VSIX からのインストール... (Install from VSIX...)」** を選択します。
3. ダウンロードした `.vsix` ファイルを選択してインストールします。

インストール完了後、エクスプローラービューに **StructMap** ビューが表示されれば準備完了です。

---

<a id="ja-how-to-use"></a>
### 🚀 使い方

#### 1. 構造を表示する
1. 対応フォーマット（Markdown、JSON、YAML、XML、TOML など）のファイルをエディタで開きます。
2. **エクスプローラー** ビューを開き、`StructMap` ビューを展開します。アクティブなファイルの構造がツリーで表示されます。
3. ノードをクリックすると、エディタの対応する位置へジャンプします。

#### 2. ツリーを操作する
- `StructMap` ビューのタイトルバーのアイコンから、ツリーのコピー、すべて展開・集約、型表示・ツリースタイル・ルート表示の切り替えを行えます。
- すべてのコマンドは、コマンドパレット（`Ctrl+Shift+P` / `Cmd+Shift+P`）の `StructMap` カテゴリからも実行できます。

#### 3. 利用例

##### Markdown
```markdown
# Project
## Design
### Database
```
**StructMap 表示:**
```text
Project
└─ Design
   └─ Database
```

##### JSON
```json
{
  "users": []
}
```
**StructMap 表示:**
```text
users []
```

#### 4. ピンとエージェントスキル

ツリーのノードを右クリックして **ピンを付ける** を選ぶと、ラベル（A、B、C…）と任意のメモ付きでそのノードを指せます。たとえば「この節を直してほしい」とエージェントに正確に伝えるための印です。**ピンを付ける** を選ぶと、まずメモの入力欄が出ます。確定（空でも可）するとピンが付き、ESC を押すとキャンセルされてピンは付きません。外すときは **ピンを外す** を選びます。ピンはノードが残る限り編集に追従し、ノードが消えるとラベルは退役してファイル内では再利用されません。ピンのデータはワークスペース内の `.structmap/labels/` にファイルごとに保存され（`.structmap/` フォルダの中には、中身をすべて無視する `.gitignore` が置かれるため、ワークスペースの `.gitignore` を書き換えることなく Git の対象外になります）、エージェントが読むためのラベル付きスナップショットが `.structmap/snapshot/` に出力されます。

ピンの付いた節は、エディタ内でも印が付きます。対応中のピンは、そのノードの節全体にプラム色の薄い背景を敷きます（ノード自身の行は一段濃く、残りは淡く）。どの節を指すピンなのかが一目で分かり、背景にホバーするとピンのラベル・持ち主・メモ・状態が表示されます。ピンの付いたノードへジャンプしたときや、表示中のファイルにエージェントのピンが届いたときは、その節が一度だけ光ります。エージェントが「対応済み」と申告したピンは対象外です。エディタ内に印を出したくない場合は、設定 `structMap.pinHighlights` でオフにできます。

同梱スキル `structmap-jam` は、この共有ボードの使い方をエージェントに教えるものです。エージェントはスナップショットを読み、自分のピンを付け、あなたのピンへ「対応済み」を申告できますが、あなたのピンを削除することはできません。ピンを外すのは常にあなたの判断です。初回起動時に、スキルを個人のスキル置き場（`~/.agents/skills/structmap-jam` と `~/.kiro/skills/structmap-jam`）へコピーするか確認します。コマンドパレットから **同梱スキルをインストール**、**同梱スキルを更新**、**同梱スキルを削除** をいつでも実行できます。

---

<a id="ja-commands"></a>
### ⌨️ コマンド

| コマンド名 | コマンド ID | 説明 |
| :--- | :--- | :--- |
| **ツリー構造をコピー** | `structmap-solo.copyTree` | ツリー全体をテキストとしてコピーする |
| **可視ツリー構造をコピー** | `structmap-solo.copyVisibleTree` | 現在展開されている（表示中の）ノードのみをテキストとしてコピーする |
| **すべて展開** | `structmap-solo.expandAll` | すべてのツリーノードを展開する |
| **すべて集約** | `structmap-solo.collapseAll` | すべてのツリーノードを集約する |
| **型表示の切り替え** | `structmap-solo.toggleTypes` | データ型の表示/非表示を切り替える（対応フォーマットのみ） |
| **ツリースタイルの切り替え** | `structmap-solo.toggleTreeStyle` | Unicode 罫線と ASCII 罫線を切り替える |
| **ルート表示の切り替え** | `structmap-solo.toggleRoot` | ルートノードの表示/非表示を切り替える |
| **更新** | `structmap-solo.refresh` | StructMap ビューを更新する |
| **ピンを付ける** | `structmap-solo.pinNode` | 選択中のノードにラベルと任意のメモ付きのピンを付ける |
| **ピンを外す** | `structmap-solo.unpinNode` | 選択中のノードからピンを外す |
| **同梱スキルをインストール** | `structmap-solo.installSkills` | 同梱スキル `structmap-jam` を個人のスキル置き場へコピーする |
| **同梱スキルを更新** | `structmap-solo.updateSkills` | 展開済みスキルを同梱版へ更新する |
| **同梱スキルを削除** | `structmap-solo.removeSkills` | 個人のスキル置き場から展開済みスキルを削除する |

---

<a id="ja-settings"></a>
### 🔧 設定

| 設定キー | 既定値 | 説明 |
| :--- | :--- | :--- |
| `structMap.autoRefresh` | `true` | StructMap ビューの自動更新を有効にする |
| `structMap.debounceMs` | `500` | ビュー更新のデバウンス遅延（ミリ秒） |
| `structMap.maxFileSizeMB` | `5` | 解析処理を行う最大ファイルサイズ（MB） |
| `structMap.maxArrayItems` | `50` | 範囲ノードに分割する前に直接表示する配列要素の最大数 |
| `structMap.customMappings` | `{ "*.toml": "toml" }` | パーサーフォーマットへのカスタムグロブパターンマッピング（例: `{ "*_config.json": "json", "*.xlf": "xml" }`） |
| `structMap.pinHighlights` | `true` | ピンの付いた節をエディタ内でプラム色の背景・ホバー表示・ジャンプ時のパルスでハイライトする |

設定は VS Code の設定エディタ（`Ctrl+,` / `Cmd+,`）から変更できます。

---

<a id="ja-requirements"></a>
### 📋 動作要件

- **VS Code**: `v1.85.0` 以降
- **対応 OS**: Windows, macOS, Linux

---

<a id="ja-privacy"></a>
### 🔒 データの保存について

すべての解析・描画処理はローカルで完結します。テレメトリ（利用状況送信）やクラウドサービスは使用しておらず、拡張機能自体に AI 機能も組み込まれていません。拡張機能が、入力テキストや編集中のドキュメントをネットワーク経由で送信することは**絶対にありません**。表示設定（型表示・ツリースタイル・ルート表示）のみが VS Code の `ExtensionContext.globalState` を通じてローカル環境に保存されます。

ピンのデータ、ツリーのスナップショット、操作結果はワークスペース内の `.structmap/` フォルダにのみ保存され、同梱スキルはこのマシンの個人のスキル置き場（`~/.agents/skills`、`~/.kiro/skills`）にのみコピーされます。`.structmap/` フォルダの中には、中身をすべて無視する `.gitignore` が置かれるため、メモを含むピン情報が誤って Git に入ることはなく、ワークスペースの `.gitignore` が書き換えられることもありません。エージェントとの連携を使う場合、スナップショットはこれらのローカルファイル経由でエージェントに渡ります。その先でエージェント自身が何を送信するかは、本拡張機能ではなく、利用するエージェントの設定と仕様に依存します。

---

<a id="ja-roadmap"></a>
### 🧭 ロードマップ

- **Workspace Mode**: ワークスペース全体または複数ファイルの構造概要一覧表示

---

<a id="ja-developer-docs"></a>
### 🛠️ 開発者向けドキュメント

- アーキテクチャ: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- データフローとイベント: [docs/DATA_FLOW_AND_EVENTS.md](docs/DATA_FLOW_AND_EVENTS.md)
- データモデルとパーサー: [docs/DATA_MODEL_AND_PARSERS.md](docs/DATA_MODEL_AND_PARSERS.md)
- ビューステートと設定: [docs/VIEWSTATE_AND_CONFIG.md](docs/VIEWSTATE_AND_CONFIG.md)
- 新しいフォーマットの追加手順: [docs/ADDING_NEW_FORMAT.md](docs/ADDING_NEW_FORMAT.md)

---

<a id="ja-license"></a>
### 📄 ライセンス

[MIT License](LICENSE)

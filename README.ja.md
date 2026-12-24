# fixwords

[English](README.md)

ページの文言を読みながらその場で推敲し、直した内容を AI に渡すための小さな道具です。

**[紹介ページで試す](https://hiroshigeaoki.github.io/fixwords/ja/)**：ページそのものがデモで、その場で直せます。
AI に導入を頼むためのプロンプトもあります。

- 静的な HTML のページなら、読んでいる場所でそのまま書き換えられます。ボタンを1つ押して、できた一覧を AI に貼ります。
  コードを書かない同僚に同じように直してもらい、一覧を送ってもらうこともできます。
- 書き換えとコメントを1つの一覧にまとめて渡せます。直す人は、拡張機能もアカウントも要りません。
- スクリプトのファイル1つだけで動きます。ビルドもサーバーも要りません。スクリプトがどこかへ送信することはありません。
- 表示は日本語と英語です。ページの言語に合わせて切り替わります。

## ページに入れる

[`fixwords.js`](fixwords.js) を HTML と同じ場所に置き、`</body>` の前に1行足します。

```html
<script src="fixwords.js"></script>
```

ページを開くと、下に「文言を直す」のバーが出ます。ファイルを直接開いても動きます。

## 使い方

1. 「文言を直す」を押し、直したい文字を押して書き換えます。文字を押すと出るツールバーから、コメントを付けたり、
   まとまりごと削除の対象にしたりもできます。
2. 「直した内容を送る」を押します。パソコンでは一覧がコピーされ、スマホやタブレットでは共有の画面が開きます。
3. 一覧を AI に貼るか、ページを作った人に送ります。元のファイルは自動では変わりません。

取り消すときは「元に戻す」を押します。1件ずつでも、まとめてでも戻せます。直した内容は、取り消すまでそのブラウザーの中（localStorage）に残ります。

## 設定（任意）

JSON を入れた meta タグを足します。どの項目も省けます。

```html
<meta name="fixwords" content='{"title": "春のメニュー案", "skip": ".legal, nav"}'>
```

| 項目 | 意味 |
|---|---|
| `title` | 一覧の題名。省くとページの題名。 |
| `send_to` | コピーや共有のあとに出す、送り先の案内（60文字まで）。 |
| `skip` | 直させない場所の CSS セレクター。要素に `data-no-edit` 属性を付けても同じです。 |
| `genre` | 自由な文字列（40文字まで）。一覧に「種類：…」の行を足します。 |
| `lang` | `"ja"` か `"en"`。省くとページの `<html lang>` に従い、それもなければブラウザーの言語に従います。 |
| `marks` | 判定の選択肢。`["OK", "NG"]` のように1〜6個、それぞれ12文字まで。下の「判定」を見てください。 |
| `markNote` | 選ぶと理由の欄が開く選択肢。省くと `?` か `？` を含む選択肢。`[]` で無効。 |

### 判定

`marks` を設定すると、`data-fixwords-mark="番号"` を付けた要素に選択肢のボタンが並びます。判定は一覧の先頭に載ります。

- ボタンを1行並べられる要素（`li`、`div`、`p`、`td` など）に付けます。`tr` には付けません。
- 同じ番号の項目は判定を共有します。番号が空なら並び順の番号になるので、番号は全項目に付けるか、どれにも付けないかにします。
- `"markTap": true` を指定すると、項目全体をタップでき、画面下のバーに選択肢と「文言を直す」「コメント」が並びます。理由の入力欄は自動では開かず、「理由を書く」で開きます。判定ラベル用に項目の間を少し空けてください。

### `markTap` のバーの文言とデザイン

バーの文言とデザインは、ページを作る人や AI が、ページに合わせて決められます。書かなかったものは既定のままです。
次の例は書き方を示すだけです。値は写さず、文言、色、形をそのページに合わせて考えてください。

```html
<meta name="fixwords" content='{"marks": ["札どおり", "違う"], "markTap": true,
  "labels": {"card": "{id}番の札", "edit": "札の文字を直す", "next": "次の札へ", "send": "お店に渡す"}}'>
<style>
:root { --fixwords-surface: #fffaf0; --fixwords-ink: #3b2a1a; --fixwords-muted: #6b5744; --fixwords-edge: #a8927a;
  --fixwords-accent: #7a3b00; --fixwords-accent-ink: #fffaf0; --fixwords-amber: #8a4a00; --fixwords-danger: #a32116; --fixwords-mark-2: #8a1c4a; }
#fixwords-bar#fixwords-bar { border-radius: 0; font-family: serif; }
#fixwords-bar#fixwords-bar button { border-radius: 4px; }
</style>
```

- 判定の選択肢: `marks` の言葉です。届く一覧にも同じ言葉が載るので、一覧だけを読んでも意味がわかる言葉にします。
- `labels`（それぞれ30文字まで、`hide` は10文字まで）: `card`（`{id}` を残す）、`edit`、`editDone`、`comment`、`commentEdit`、`reason`、`next`、`done`、
  `status`（`{k}` と `{all}` を残す）、`send`（`{parts}` に件数が入る）、`continue`、`pageComment`、`undo`、`hide`。使えない値は無視します。
- 色は `--fixwords-` で始まる CSS 変数で指定します。`surface`（背景）、`ink`（文字）、`muted`、`edge`（枠線）、`accent`、`accent-ink`、`amber`（未送信）、
  `danger`、`mark-1`〜`mark-6`（判定の色。`marks` の順）、`mark-ink`（その上の文字）。指定した色はダークモードでも同じで、省いた色だけがダークモード用の既定に変わります。`mark` 以外はまとめて指定してください。
- ほかのスタイルは、上の例のようにバーの id を2回重ねて書くと、既定より優先されます。ボタンの背景を変えるときは、`[aria-checked=true]`（選んだ判定）と `#fixwords-send` の背景も指定してください。項目に付く判定ラベルは `[data-fixwords-mark] .fixwords-stamp` です。
- 守ること: バーは画面の下に固定、ボタンの高さは44px 以上、フォーカスの枠が見える、文字のコントラストは 4.5:1 以上、選んだものと選んでいないものが見分けられる。
- 変えられないもの: ボタンの動作、「まだ送っていません」の表示、送ったあとの画面の文言、一覧の形式（`fixwords.py log` が読み取るため）。

## CSP が厳しいページ、1ファイルにまとめたい場合

`fixwords.py`（Python 3 だけで動きます）を使うと、スクリプトを HTML に埋め込み、そのハッシュをページの CSP
（スクリプトの実行を制限する設定）の meta タグに足せます。`fixwords.js` を更新したら、もう一度実行します。

```sh
python3 fixwords.py inject page.html -o page-with-fixwords.html
python3 fixwords.py hash     # CSP を HTTP ヘッダーで送っている場合に足すハッシュ
```

`--in-place` の実行中に変わったページはそのまま残し、終了コード 2 で終わります。もう一度実行してください。

フォルダーの処理、上書き、確認だけの実行は `inject --help` を見てください。インラインのスタイルを禁止している
CSP では、バーの見た目が崩れます。

## 届いた直しから学ぶ

`fixwords.py` は、届いた一覧をためて、繰り返し直された点を書き方のルールにまとめることもできます。
記録は手元の `~/.local/share/fixwords/`（`FIXWORDS_HOME` で変更可）に残り、外部には送信しません。

```sh
python3 fixwords.py log report.txt    # 一覧を記録する。チャットの文面ごとでも可
python3 fixwords.py learn             # 下の3ファイルを作る
python3 fixwords.py stats             # 月ごとの直しの数と、繰り返しの割合
```

- `prh.yml`：2文書以上で合計3回以上、同じように直された語。[prh](https://github.com/prh/prh) の辞書なので、
  手元の辞書から `imports:` で読み込めます。
- `candidates.md`：それ以外の語の候補と、採用・却下のコマンド（`accept` / `reject`）。文脈を確かめてから採用してください。
- `digest.md`：種類ごとの削除、短縮、コメント。LLM にスタイルガイドとしてまとめさせ、確認したうえで
  AGENTS.md や CLAUDE.md から参照します。

種類、題名、受け取った日時の指定は `log --help` を見てください。同時に実行すると記録が失われることがあるので、コマンドは1つずつ実行してください。文書は題名で区別します。

## できないこと

- 途中にリンクや太字がある文は、分けて直します。そのために文字を `<fixwords-text>` 要素で包むので、子要素を数える
  スタイル（`:first-child` など）に影響することがあります。
- 画像や canvas に描かれた文字は直せません。インライン SVG の文字は1行ずつ直せます。
- 確認は Chromium で行っています。Safari と Firefox での確認は十分ではありません。

## 似た道具

[EditCopy](https://github.com/coreyrab/editcopy) はほぼ同じことができます。Overwrite などのブラウザー拡張も、
直す人の側から同じ用途に応えています。ほかの道具のほうが合うなら、そちらを使ってください。

## 開発

```sh
npm ci && npx playwright install chromium-headless-shell
npm test                                                  # ブラウザーのテスト
python3 -m unittest discover -s tests -p 'test_*.py'     # コマンドのテスト
```

## ライセンス

[MIT](LICENSE)

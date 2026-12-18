# アルバイト管理 スマホ版

シフト・実績・支給額・スタッフをスマホから管理する画面です。PC版とは別のアプリです。

## URL

| 使う人 | 開くページ | 使えるメニュー |
|---|---|---|
| スタッフ | `index.html`（URLの末尾は省略可） | シフト・実績 |
| 管理者 | `admin.html` | シフト・実績・支給額・スタッフ・CSVの受け渡し |

## リポジトリ

| 置くもの | リポジトリ | 公開 |
|---|---|---|
| 画面（このフォルダ） | `arubaito-app` | 公開（GitHub Pages） |
| シフト・実績・表示名・標準休憩時間 | `arubaito-data` | **非公開** |
| 氏名・時給・交通費 | `arubaito-data-admin` | **非公開** |

- 管理者用のリポジトリ名は、共用の名前の後ろに `-admin` を付けたものにします。
- データをこのリポジトリに入れないでください（`.gitignore` で CSV を除外しています）。
- 保存のたびに、データ側のリポジトリに変更履歴が残ります。間違えて消しても前の状態に戻せます。

## スマホの設定（1台につき1回）

1. 管理者が GitHub の Settings → Developer settings → Personal access tokens → Fine-grained tokens で、アクセスキーを作る
   - Repository access：Only select repositories を選び、次のリポジトリだけを指定する
     - スタッフ用：`arubaito-data` だけ
     - 管理者用：`arubaito-data` と `arubaito-data-admin`
   - Permissions：Contents を Read and write にする
2. スマホで上のURLを開き、リポジトリ名（`ユーザー名/arubaito-data`）とアクセスキーを入れて「接続する」
3. ブラウザの「ホーム画面に追加」でアプリのように使える

アクセスキーは端末ごとに分けて作ってください。紛失や退職のときは、GitHub でその人のキーだけを削除すると使えなくなります。

スタッフ用のキーを持つ人は、全員分のシフトと実績を見て変更できます（PC版と同じ）。時給・支給額・氏名は見られません。

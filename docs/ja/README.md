# luci-app-radsecproxy（日本語）

OpenWrt の [radsecproxy](https://github.com/radsecproxy/radsecproxy) を、LuCI の Web 画面から設定・操作するためのパッケージです。

[English README](../../README.md)

> **状態: 開発の初期段階です。** 本番の機器で使う前に、検証環境で試してください。

## できること

- グローバル設定、TLS、書き換え（rewrite）、クライアント、サーバー、レルムを画面で設定できる
  - レルムはドラッグで並べ替えられる
- 概要ページ
  - サービスの状態を表示し、開始・停止・再起動と自動起動の切り替えができる
  - 前回の起動時に生成された設定ファイルを表示する（共有鍵と鍵のパスフレーズは、表示を選ぶまで伏せる）
  - システムログをもとに、サーバーごとの接続状態と radsecproxy の直近のメッセージを表示する
  - 適用済みの設定を `radsecproxy -p` で検証し、よくあるエラーや警告には対処の案内を出す
- 証明書ページ
  - PEM 形式の証明書、CRL、秘密鍵をアップロードできる
    - 証明書は `/etc/radsecproxy/certs` に、秘密鍵は root だけが読める `/etc/radsecproxy/private` に保存する
  - 有効期限、どの TLS ブロックが使っているか、秘密鍵が証明書に対応しているかを表示する
  - 使われていないファイルを削除できる
  - 秘密鍵の中身は表示しない
- 既存の設定を壊さない
  - `Include` で読み込んでいる外部ファイルは、読み取り専用で表示するだけで、変更も変換もしない
  - この画面で扱わないオプションはそのまま残す
  - 書き換えるのは、画面で変更したオプションだけ
- LuCI から最初に保存する前に、元の `/etc/config/radsecproxy` を `/etc/radsecproxy/backup/radsecproxy.uci.orig` にバックアップする（LuCI から保存すると、ファイル内のコメントが消えるため）
- 画面は英語が基本で、日本語訳のパッケージ（`luci-i18n-radsecproxy-ja`）を用意している

## 仕組み

- このパッケージが編集するのは `/etc/config/radsecproxy`（UCI 設定）だけです。公式の `radsecproxy` パッケージが、サービスの起動のたびにこれを `/var/etc/radsecproxy.conf` に変換します。
- 公式の `radsecproxy` パッケージには手を加えません（依存関係として使うだけです）。
- CPU アーキテクチャに依存するバイナリを含まないので、同じパッケージがどの機種でも動きます。

## 動作環境

- OpenWrt 25.12（25.12.6 で確認）。24.10 以前には対応していません。
- 公式フィードの `radsecproxy` と `openssl-util`（依存関係として自動でインストールされます）

## インストール

[Releases](https://github.com/oyaguma3/luci-app-radsecproxy/releases) から apk をダウンロードし、ルーターにコピーします。署名のないパッケージなので、`--allow-untrusted` を付けてインストールします。

```sh
apk update
apk add --allow-untrusted ./luci-app-radsecproxy-<バージョン>.apk
# 日本語訳（任意）
apk add --allow-untrusted ./luci-i18n-radsecproxy-ja-<バージョン>.apk
```

画面は **サービス → RadSec Proxy** にあります。

## はじめかた

`radsecproxy` をインストールした直後は、存在しない外部ファイル `/etc/radsecproxy.conf` を読み込む設定になっています。そのため、サービスは起動に失敗します。

1. **概要** で、`/etc/radsecproxy.conf` の **このファイルの読み込みをやめる** を押し、変更を適用します。外すのは `Include` の設定だけで、ファイルは削除しません。
2. TLS・DTLS を使う場合は、**証明書** で CA 証明書、証明書、秘密鍵をアップロードします。
3. **TLS** でブロックを作り（たとえば名前を `default` にする）、それらのファイルを指定します。
4. **クライアント**、**サーバー**、**レルム** を追加します。レルム `*` は最後に置きます。
5. 保存して適用し、**概要** で radsecproxy を開始します。動き続けない場合は **設定を検証** を使います。

## 制約

次の制約は、この画面が前提にしている OpenWrt の `radsecproxy` 起動スクリプトによるものです。

- 設定できるのは、起動スクリプトが変換するオプションだけです。それ以外のオプションは UCI ファイルに残し、概要ページに一覧を出します。
- 値はエスケープされずにシングルクォートで囲まれるので、シングルクォートと改行は使えません。
- 値はシェルで展開されるので、`*`、`?`、`[` を含む値が、一致するファイル名に置き換わることがあります。実際に置き換わった値は、概要ページで警告します。
- `StatusServer` はオンとオフだけが使えます（`minimal` と `auto` は使えません）。
- サービスは radsecproxy をフォアグラウンドで起動します。そのため `LogDestination` は効かず、設定のエラーもシステムログに残りません。代わりに **設定を検証** を使ってください。
- radsecproxy が停止しているときは、設定を適用しても起動せず、設定ファイルも生成し直しません。

ホスト、待ち受けアドレス、書き換える属性などのリスト形式の欄には、LuCI 標準のリスト部品を使っています。一度追加した値は、その場では編集できません。**×**（または Backspace / Delete キー）で削除してから、正しい値を追加し直してください。並べ替えはドラッグでできます。

## ファイルの場所

| パス | 内容 |
|---|---|
| `/etc/config/radsecproxy` | UCI 設定（所有者は `radsecproxy` パッケージ） |
| `/etc/radsecproxy/certs/` | アップロードした証明書、CA 証明書、CRL |
| `/etc/radsecproxy/private/` | アップロードした秘密鍵（root のみ） |
| `/etc/radsecproxy/backup/` | 元の UCI 設定ファイルのバックアップ |

`/etc/radsecproxy/` は sysupgrade の後も残ります。パッケージを削除しても消えません。

## ライセンス

Apache License 2.0。[LICENSE](../../LICENSE) を参照してください。

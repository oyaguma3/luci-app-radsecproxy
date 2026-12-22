# luci-app-radsecproxy（日本語）

OpenWrt の [radsecproxy](https://github.com/radsecproxy/radsecproxy) を、LuCI の Web 画面から設定・操作するためのパッケージです。

[English README](../../README.md)

> **状態: 開発の初期段階です。** 本番の機器で使う前に、検証環境で試してください。

**ドキュメント**

- [クイック設定ガイド](quick-setup-guide.md): RADIUS に詳しくない方向け。アクセスポイントを上流の RadSec サーバーにつなぐ構成を、クイック設定で作る手順
- [参考: Raspberry Pi 4 で試用機を作る](sample-device-setup.md): 試す機器がない方向け。空の microSD カードから OpenWrt の試用機を作り、クイック設定ガイドにつなげる手順の一例
- [設定リファレンス](configuration-reference.md): radsecproxy を使ったことがある方向け。画面の各項目と radsecproxy.conf の対応、変換の仕組みと制約

## できること

- よくある構成のクイック設定: アクセスポイントから UDP で RADIUS を受け取り、上流の RadSec（TLS）サーバー1〜2台へ転送する構成を、1画面で作成できる
  - TLS ブロック、クライアント、サーバー、レルム `*` をまとめて作る
  - アクセスポイント用のランダムな共有鍵を生成できる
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
  - 秘密鍵（EC P-256/P-384、RSA 2048/3072/4096）と証明書署名要求（CSR）を機器の上で作成できる。秘密鍵は機器の外に出さず、署名済みの証明書をアップロードすると鍵との対応を自動で確かめる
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

- OpenWrt 25.12（25.12.6 と 25.12.7 で確認）。24.10 以前には対応していません。
- 公式フィードの `radsecproxy` と `openssl-util`（依存関係として自動でインストールされます）

### 必要なストレージとメモリ（目安）

性能の低いルーターで使えるかを判断するための、おおよその値です。OpenWrt 25.12 を入れた Raspberry Pi 4 での測定値と、公式のパッケージ索引（`mipsel_24kc`。MT7621 系の一般的なルーター）の値をもとにしています。ほかのアーキテクチャでは多少変わります。

**ストレージ**（LuCI 自体はインストール済みとします。リリース版のイメージには含まれています）

| パッケージ | ダウンロード | インストール後 |
|---|---|---|
| `luci-app-radsecproxy`（+ `luci-i18n-radsecproxy-ja`） | 34 KiB（+ 13 KiB） | 113 KiB（+ 34 KiB） |
| 依存パッケージ: `radsecproxy`、`libopenssl3`、`libopenssl-conf`、`openssl-util`、`libnettle8`、`libgmp10` | 約 2.9 MiB | 約 6.8 MiB |

- 大半を占めるのは `libopenssl3` で、標準のイメージには含まれていません。
- オーバーレイのファイルシステムがどれだけ圧縮するかによって、空き容量は 3〜7 MiB ほど必要です。パッケージの更新やログの分も含め、余裕を持たせてください。
- フラッシュが 16 MiB の機器は、LuCI を入れた状態だと多くの場合で足りません。32 MiB 以上あれば余裕があります。
- `/etc/radsecproxy/` に置く証明書、鍵、CSR は、数 KiB しか使いません。

**メモリ**

- 上流へ2本の TLS 接続を張った radsecproxy の常駐メモリは、約 7 MiB です。そのうち radsecproxy 自身の分は約 1.5 MiB で、残りは共有ライブラリ（OpenSSL）のページです。接続やクライアントが増えても、増える量はわずかです。
- この画面は、証明書のページを開くときや鍵を作るときに、`openssl` を短時間だけ実行します（1回あたり約 6 MiB。大半は同じ共有ライブラリです）。
- RSA 4096 の鍵の作成は、Raspberry Pi 4 では数秒でしたが、性能の低い MIPS のルーターでは数分かかることがあります。EC P-256 は、どの機器でも短時間で終わります。

RAM が 128 MiB あれば十分な余裕があります。RAM が 64 MiB しかない機器は、OpenWrt 自身が現行の版での利用を勧めていません。

## インストール

[Releases](https://github.com/oyaguma3/luci-app-radsecproxy/releases) から、パソコンに apk をダウンロードします。署名のないパッケージなので、LuCI の「システム → ソフトウェア」からはインストールできません。ルーターにコピーして、SSH でインストールします。

パソコンのターミナル（Windows では PowerShell）で、ダウンロードしたフォルダーに移動して実行します。

```sh
scp -O luci-app-radsecproxy-<バージョン>.apk luci-i18n-radsecproxy-ja-<バージョン>.apk root@<ルーターのアドレス>:/tmp/
ssh root@<ルーターのアドレス>
```

続けて、ルーターの上で実行します。依存パッケージを取得するため、ルーターがインターネットにつながっている必要があります。

```sh
cd /tmp
apk update
apk add --allow-untrusted ./luci-app-radsecproxy-<バージョン>.apk
# 日本語訳（任意）
apk add --allow-untrusted ./luci-i18n-radsecproxy-ja-<バージョン>.apk
```

画面は **サービス → RadSec Proxy** にあります。

アップグレードするときも、同じ方法で新しいパッケージを入れます。日本語訳を入れている場合は、2つを1回の `apk add` でまとめて入れてください。設定と `/etc/radsecproxy/` のファイルはそのまま残り、radsecproxy も動き続けます。入れた後は、ブラウザで開いている LuCI のページを再読み込みしてください。ログインし直す必要はありません。変更点は [CHANGELOG.md](../../CHANGELOG.md)（英語）にあります。

## はじめかた

`radsecproxy` をインストールした直後は、存在しない外部ファイル `/etc/radsecproxy.conf` を読み込む設定になっています。そのため、サービスは起動に失敗します。

アクセスポイントを上流の RadSec サーバーにつなぐ構成なら、**クイック設定** を使います。先に **証明書** で証明書を保存し（アップロードするか、鍵と CSR を作成する）、そのあと **クイック設定** に入力します。`/etc/radsecproxy.conf` の読み込みも、ここでやめられます。

それ以外の構成の場合:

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
- 起動時の設定エラーは、システムログに残りません。代わりに **設定を検証** を使ってください。
- 概要ページのログと接続状態は、システムログから読み取っています。`LogDestination` をファイルにすると表示できません。
- radsecproxy が停止しているときは、設定を適用しても起動せず、設定ファイルも生成し直しません。

ホスト、待ち受けアドレス、書き換える属性などのリスト形式の欄には、LuCI 標準のリスト部品を使っています。一度追加した値は、その場では編集できません。**×**（または Backspace / Delete キー）で削除してから、正しい値を追加し直してください。並べ替えはドラッグでできます。

## セキュリティ

- **この画面の書き込み権限は、root 権限と同じものとして扱ってください。** radsecproxy は root で動き、実行するコマンドや書き込むファイルを設定で指定できます（`dynamicLookupCommand`、`LogDestination` など）。root 以外の LuCI アカウントに `luci-app-radsecproxy` の権限を与える場合、書き込み権限は信頼できる管理者だけに与えてください。読み取り権限があれば、共有鍵を見られます。
- **OpenWrt を最新に保ってください。** OpenWrt 25.12.7 では、LuCI が使う Web サーバー uhttpd の深刻な問題が修正されています（[GHSA-788h-w5m4-j5xv](https://github.com/openwrt/uhttpd/security/advisories/GHSA-788h-w5m4-j5xv)）。
- **radsecproxy 1.11.2**（25.12.7 の時点で OpenWrt 25.12 が提供している版）には、新しい版で修正された既知の問題があります。
  - [GHSA-mf4w-p52g-j253](https://github.com/radsecproxy/radsecproxy/security/advisories/GHSA-mf4w-p52g-j253)（1.11.5 で修正）: `modifyAttribute` を含む書き換えブロックを使っていると、細工されたパケットで radsecproxy が停止することがあります。該当するブロックは、概要ページで警告します。クライアントのホストには、自分の機器のアドレスだけを指定してください。
  - [CVE-2026-104201](https://github.com/radsecproxy/radsecproxy/security/advisories/GHSA-wj29-mxmc-q98c)（1.11.4 で修正）: 悪意のある上流サーバーが、radsecproxy のメモリを壊せます。回避策はないので、信頼できるサーバーだけに接続してください。

## ファイルの場所

| パス | 内容 |
|---|---|
| `/etc/config/radsecproxy` | UCI 設定（所有者は `radsecproxy` パッケージ） |
| `/etc/radsecproxy/certs/` | アップロードした証明書、CA 証明書、CRL |
| `/etc/radsecproxy/private/` | アップロードまたは作成した秘密鍵（root のみ） |
| `/etc/radsecproxy/csr/` | 機器の上で作成した証明書署名要求（CSR） |
| `/etc/radsecproxy/backup/` | 元の UCI 設定ファイルのバックアップ |

`/etc/radsecproxy/` は sysupgrade の後も残ります。パッケージを削除しても消えません。

## ライセンス

Apache License 2.0。[LICENSE](../../LICENSE) を参照してください。

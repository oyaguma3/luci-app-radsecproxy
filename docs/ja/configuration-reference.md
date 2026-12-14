# 設定リファレンス

radsecproxy をすでに使ったことがある方に向けて、luci-app-radsecproxy の画面の各項目が radsecproxy.conf のどの行になるか、またその変換の仕組みと制約を説明します。

RADIUS に詳しくなく、まずはよくある構成を作りたい方は、[クイック設定ガイド](quick-setup-guide.md) から読んでください。

この文書は OpenWrt 25.12 の `radsecproxy` パッケージ（radsecproxy 1.11.2）を前提にしています。

## 1. 仕組み

```
LuCI の画面
   │ 保存（UCI の変更）
   ▼
/etc/config/radsecproxy（UCI）
   │ OpenWrt の起動スクリプト /etc/init.d/radsecproxy が変換
   ▼
/var/etc/radsecproxy.conf（生成ファイル）
   │
   ▼
radsecproxy -f -c /var/etc/radsecproxy.conf（procd が監視）
```

- この画面が書き換えるのは **UCI（`/etc/config/radsecproxy`）だけ** です。radsecproxy.conf を直接編集することはありません。
- 生成ファイルは、**サービスの開始時に毎回作り直されます**。
  - 稼働中に設定を適用すると、procd の reload トリガーで生成ファイルが作り直され、内容が変わった場合だけ radsecproxy が再起動します。
  - **停止中に適用しても、生成も起動もされません。** 「概要」で開始したときに反映されます。
- radsecproxy はフォアグラウンド（`-f`）で動きます。
  - 動作中のメッセージは syslog（daemon ファシリティ）に出ます。`logread | grep radsecproxy` か、「概要 → 接続とログ」で見られます。
  - 起動時の設定エラーは syslog に残りません。「概要 → 設定を検証」で確かめます。
- 生成ファイルの中身は「概要 → サービス → 生成された設定を表示」で見られます（共有鍵と鍵のパスワードは、選ぶまで伏せて表示します）。

## 2. UCI と radsecproxy.conf の対応の規則

### 2.1 セクションとブロック

| UCI | radsecproxy.conf |
|---|---|
| `config options` | ブロックの外（トップレベル）のオプション |
| `config tls` + `option name 'x'` | `tls 'x' { … }` |
| `config rewrite` + `option name 'x'` | `rewrite 'x' { … }` |
| `config client` + `option name 'x'` | `client 'x' { … }` |
| `config server` + `option name 'x'` | `server 'x' { … }` |
| `config realm` + `option name 'x'` | `realm 'x' { … }` |

生成ファイルの中では、**種類ごとにまとめて** 次の順に並びます。同じ種類の中では、UCI での順序のままです。

1. トップレベル（`options`）
2. `tls`
3. `rewrite`
4. `client`
5. `server`
6. `realm`

### 2.2 値の書き方

- `option` は1行に、`list` は値ごとに同じキーの行を繰り返して出力されます。

  ```
  list host '192.0.2.10'          →   host '192.0.2.10'
  list host '192.0.2.11'               host '192.0.2.11'
  ```

- 値は **シングルクォートで囲まれ、エスケープされません**。そのため、シングルクォートと改行は値に使えません（画面で入力を拒否します）。
- 値は **シェルで展開されます**。`*`、`?`、`[` を含む値が、一致するファイル名に置き換わることがあります。
  - 画面では、ファイルパスの欄でこれらの文字を拒否しています。
  - それ以外の欄で実際に置き換わった値は、「概要 → 確認が必要な設定」で警告します。
- 空の値は出力されません。radsecproxy の既定値が使われます。

### 2.3 真偽値

UCI の値が `1`/`yes`/`on`/`true`/`enabled` なら `on`、`0`/`no`/`off`/`false`/`disabled` なら `off` が出力されます。

画面の真偽値の欄は3択です。

| 画面 | UCI | radsecproxy.conf |
|---|---|---|
| 既定 | 設定なし | 出力しない（radsecproxy の既定値） |
| オン | `1` | `on` |
| オフ | `0` | `off` |

### 2.4 オプション名の綴り

起動スクリプトは、各オプションを **次の表の綴り** で探し、なければ **すべて小文字の綴り** で探します。それ以外の綴り（例: `listenudp` ではなく `ListenUdp`）は **無視されます**。

- 画面から保存するときは、表の綴りで書き込み、同じ意味の小文字の重複は消します。
- 無視される綴りの項目は、「概要 → 確認が必要な設定」に一覧で出ます。

### 2.5 対応の例

UCI:

```
config options
	list ListenUDP '*:1812'
	list ListenUDP '*:1813'

config tls
	option name 'default'
	option CACertificateFile '/etc/radsecproxy/certs/upstream-ca.pem'
	option certificateFile '/etc/radsecproxy/certs/radsecproxy.pem'
	option certificateKeyFile '/etc/radsecproxy/private/radsecproxy.key'

config client
	option name 'ap'
	option type 'udp'
	list host '192.0.2.0/24'
	option secret 'example-secret-0123456789'

config server
	option name 'upstream'
	option type 'tls'
	option host 'radsec.example.org'
	option port '2083'
	option tls 'default'
	option statusServer '1'

config realm
	option name '*'
	list server 'upstream'
	list accountingServer 'upstream'
```

生成される radsecproxy.conf:

```
# auto-generated config file from /etc/config/radsecproxy
    ListenUDP '*:1812'
    ListenUDP '*:1813'
tls 'default' {
    CACertificateFile '/etc/radsecproxy/certs/upstream-ca.pem'
    certificateFile '/etc/radsecproxy/certs/radsecproxy.pem'
    certificateKeyFile '/etc/radsecproxy/private/radsecproxy.key'
}
client 'ap' {
    host '192.0.2.0/24'
    type 'udp'
    secret 'example-secret-0123456789'
}
server 'upstream' {
    host 'radsec.example.org'
    port '2083'
    type 'tls'
    tls 'default'
    statusServer on
}
realm '*' {
    server 'upstream'
    accountingServer 'upstream'
}
```

ブロックの中の行の順序は、UCI での順序ではなく、起動スクリプトが決めた順序（次の章の表の順に近い）になります。

## 3. 画面の項目との対応表

表の「UCI / conf」は、UCI のオプション名と radsecproxy.conf のキーです（同じ名前）。「リスト」は複数の値を持てる項目です。

### 3.1 グローバル設定（`config options`）

グローバル設定のセクションは1つだけ扱います。ない場合だけ、画面から追加できます。

| タブ | 画面の項目 | UCI / conf | 備考 |
|---|---|---|---|
| 全般 | ログレベル | `LogLevel` | 1〜5。既定は 2 |
| 全般 | ログの出力先 | `LogDestination` | `-f` で動くため、radsecproxy のドキュメント上は無視される |
| 待ち受けと送信元 | 待ち受け（UDP/TCP/TLS/DTLS） | `ListenUDP` / `ListenTCP` / `ListenTLS` / `ListenDTLS` | リスト。例: `*:1812`、`[2001:db8::1]:2083` |
| 待ち受けと送信元 | 送信元（UDP/TCP/TLS/DTLS） | `SourceUDP` / `SourceTCP` / `SourceTLS` / `SourceDTLS` | 上流へ接続するときの、自分側のアドレスとポート |
| 詳細設定 | ループ防止 | `LoopPrevention` | 真偽値 |
| 詳細設定 | IPv4 のみ / IPv6 のみ | `IPv4Only` / `IPv6Only` | 真偽値。両方オンにはできない |
| 詳細設定 | TTL の付加 | `AddTTL` | 1〜255 |
| 詳細設定 | TTL 属性 | `TTLAttribute` | 属性番号か `vendor:attribute` |
| 詳細設定 | PID ファイル | `PidFile` | procd が監視するので、通常は不要 |
| F-Ticks | F-Ticks の記録 | `FTicksReporting` | None / Basic / Full |
| F-Ticks | F-Ticks での MAC アドレス | `FTicksMAC` | |
| F-Ticks | F-Ticks の鍵 | `FTicksKey` | |
| F-Ticks | F-Ticks の syslog ファシリティ | `FTicksSyslogFacility` | |
| （概要） | 外部設定ファイル | `Include` | 画面では表示と削除だけ（5章） |

### 3.2 TLS（`config tls`）

| 画面の項目 | UCI / conf | 備考 |
|---|---|---|
| 名前 | `name` → ブロック名 | 必須。重複不可。`default`、`defaultClient`、`defaultServer` は、radsecproxy が既定として使う名前 |
| CA 証明書ファイル | `CACertificateFile` | 「証明書」ページに保存したファイルを候補に出す |
| 証明書ファイル | `certificateFile` | 同上 |
| 秘密鍵ファイル | `certificateKeyFile` | 同上 |
| 秘密鍵のパスワード | `certificateKeyPassword` | 伏せ字で入力 |
| CA 証明書ディレクトリ | `CACertificatePath` | 手入力のまま。この画面は管理も検査もしない |
| CRL の検査 | `CRLCheck` | 真偽値 |
| CA キャッシュの有効期間 | `cacheExpiry` | |
| ポリシー OID | `policyOID` | リスト |

ファイルパスの欄は、絶対パスで、`*`、`?`、`[` を含まない値だけを受け付けます。

### 3.3 書き換え（`config rewrite`）

| 画面の項目 | UCI / conf | 備考 |
|---|---|---|
| 名前 | `name` → ブロック名 | |
| 属性の削除 | `removeAttribute` | リスト |
| ベンダー属性の削除 | `removeVendorAttribute` | リスト |
| 属性の変更 | `modifyAttribute` | リスト |
| 属性の追加 | `addAttribute` | リスト |
| ベンダー属性の追加 | `addVendorAttribute` | リスト |

### 3.4 クライアント（`config client`）とサーバー（`config server`）

両方に共通の項目です。「サーバー」だけの項目には、その旨を書いています。

| タブ | 画面の項目 | UCI / conf | 備考 |
|---|---|---|---|
| 全般 | 名前 | `name` → ブロック名 | 必須。重複不可 |
| 全般 | 通信方式 | `type` | udp / tcp / tls / dtls |
| 全般 | ホスト | `host` | リスト。サーバーでは、証明書の名前の照合に使う |
| 全般 | ポート | `port` | サーバーだけ |
| 全般 | 共有鍵 | `secret` | 伏せ字で入力。UDP・TCP で10文字以下なら注意を出す |
| 全般 | 重複判定の期間 | `duplicateInterval` | クライアントだけ |
| 全般 | Status-Server | `statusServer` | サーバーだけ。真偽値（`minimal`、`auto` は使えない） |
| 全般 | 再送回数 / 再送間隔 | `retryCount` / `retryInterval` | サーバーだけ |
| 全般 | 動的検索 | `dynamicLookupCommand` | サーバーだけ |
| TLS | TLS ブロック | `tls` | 既定は `defaultClient`/`defaultServer`、なければ `default` |
| TLS | 証明書の名前の検査 | `certificateNameCheck` | 真偽値 |
| TLS | 証明書の属性の照合 | `matchCertificateAttribute` | リスト |
| 詳細設定 | 受信時の書き換え / 送信時の書き換え | `rewriteIn` / `rewriteOut` | 書き換えブロックの名前 |
| 詳細設定 | 書き換え（非推奨） | `rewrite` | |
| 詳細設定 | TTL の付加 | `AddTTL` | |
| 詳細設定 | IPv4 のみ / IPv6 のみ | `IPv4Only` / `IPv6Only` | 真偽値 |
| 詳細設定 | ループ防止 | `LoopPrevention` | サーバーだけ。真偽値 |
| 詳細設定 | User-Name の書き換え | `rewriteAttribute` | クライアントだけ |
| 詳細設定 | F-Ticks の国 / F-Ticks の機関 | `fticksVISCOUNTRY` / `fticksVISINST` | クライアントだけ |

TLS タブの項目は、通信方式が TLS か DTLS のときだけ表示されます。ほかの方式に切り替えても、入力済みの値は消しません。

### 3.5 レルム（`config realm`）

| 画面の項目 | UCI / conf | 備考 |
|---|---|---|
| レルム | `name` → ブロック名 | `*` や、`/正規表現/` も使える |
| サーバー | `server` | リスト。サーバーブロックの名前 |
| アカウンティングサーバー | `accountingServer` | リスト。**指定しないと、アカウンティング要求は転送されない** |
| アカウンティング応答 | `accountingResponse` | 真偽値 |
| 応答メッセージ | `replyMessage` | |

### 3.6 証明書ページ

証明書ページは、ファイルを管理するだけで、radsecproxy.conf には直接出てきません。TLS の設定から、パスで参照します。

| 場所 | 内容 | 権限 |
|---|---|---|
| `/etc/radsecproxy/certs/` | 証明書、CA 証明書、CRL | 0755 / 0644 |
| `/etc/radsecproxy/private/` | 秘密鍵（アップロードまたは作成したもの） | 0700 / 0600 |
| `/etc/radsecproxy/csr/` | この機器で作成した CSR | 0755 / 0644 |

- アップロードしたファイルは、中身（PEM の見出し）を見て、証明書と秘密鍵を自動で振り分けます。
- 鍵と証明書の対応は、公開鍵を比べて表示します。
- 有効期限が30日を切った証明書は、強調表示します。
- TLS ブロックが使っているファイルは削除できません。
- `/etc/radsecproxy/` 全体が、sysupgrade の後も残ります。

## 4. 変換されないもの

起動スクリプトが変換するのは、3章の表にあるオプションだけです。radsecproxy 1.11 にはあっても、この仕組みでは設定できないものがあります。例:

- `ServerName`、`SNI`、`SNIservername`（接続先の名前を、ホストと別に指定する）
- `PSKidentity`、`PSKkey`（TLS-PSK）
- `TlsVersion`、`DtlsVersion`、`CipherList`、`CipherSuites`、`DhFile`
- `requireMessageAuthenticator`、`tcpKeepalive`
- `LogThreadId`、`LogFullUsername`、`LogMAC`、`LogKey`
- `StatusServer` の `minimal` と `auto`

ほかに、次の点にも注意してください。

- `LogDestination` は、`-f` で動くため効きません。
- 名前の照合に `ServerName` が使えないので、サーバーの「ホスト」には、相手の証明書に書かれている名前を入れます。IP アドレスで指定する場合は、証明書の SAN にその IP が必要です。
- 画面で扱わないオプションやセクションが UCI にあっても、**消さずにそのまま残します**。一覧は「概要 → 確認が必要な設定」に出ます。

**回避策（ブロックの中の Include）:** radsecproxy の `Include` は、ブロックの中でも使えます。たとえば TLS ブロックに `TlsVersion` を設定したい場合は、次のようにします。

1. `/etc/radsecproxy/tls-extra.conf` に、次の1行を書きます。

   ```
   TlsVersion TLS1_2:TLS1_3
   ```

2. TLS ブロックの UCI に `Include` を加えます（この画面では編集できないので、`uci` コマンドを使います）。

   ```
   uci add_list radsecproxy.@tls[0].Include='/etc/radsecproxy/tls-extra.conf'
   uci commit radsecproxy
   ```

3. 「概要」で radsecproxy を再起動し、「設定を検証」で確かめます。

ブロックの中の Include も、「概要 → 外部設定ファイル」に読み取り専用で表示されます。`/etc/radsecproxy/` に置けば、sysupgrade の後も残ります。

## 5. 既存の radsecproxy.conf からの移行

OpenWrt の `radsecproxy` パッケージは、インストール直後、グローバル設定で `Include '/etc/radsecproxy.conf'` を読み込む設定になっています。手持ちの radsecproxy.conf を使う方法は2つあります。

**A. Include のまま使う**

- `/etc/radsecproxy.conf` に手持ちの設定を置けば、そのまま読み込まれます。
- 外部ファイルの中身は、「概要 → 外部設定ファイル」に読み取り専用で表示されます。この画面がそのファイルを書き換えたり、UCI に変換したりすることはありません。
- **評価順に注意してください。** グローバル設定の Include は生成ファイルの先頭に置かれるので、外部ファイルのブロックは、画面で作ったブロックより先に読まれます。外部ファイルに `realm *` があると、画面で作ったレルムに届く前に、すべての要求がそこで処理されます（「概要」で警告します）。

**B. UCI に書き直す**

1. 3章の表を見ながら、各ブロックを画面で作り直します。表にないオプションは、4章の回避策を使います。
2. 「概要 → 外部設定ファイル」で「このファイルの読み込みをやめる」を押し、Include を外します。ファイルは削除しません。
3. 保存して適用し、「概要」で開始します。「設定を検証」と「生成された設定を表示」で、元の radsecproxy.conf と比べます。

**バックアップとコメント:** この画面から最初に保存する前に、元の `/etc/config/radsecproxy` を `/etc/radsecproxy/backup/radsecproxy.uci.orig` にコピーします。LuCI から保存すると、UCI ファイルの中のコメントは消えます。

## 6. レルムの順序

- radsecproxy は、レルムを **設定に書かれた順に** 照合し、最初に一致したものを使います。
- 生成ファイルでのレルムの順序は、UCI でのレルムの順序と同じです。「レルム」の画面でドラッグして並べ替えられます。
- `*` は、すべてに一致するので **最後に** 置きます。特定のレルム（例: `example.org`）を別の上流へ送る場合は、その行を `*` より上に置きます。
- グローバル設定の Include で読み込んだレルムは、画面で作ったレルムより先に照合されます（5章）。

## 7. 運用の機能と radsecproxy の対応

| 画面 | 実際の動作 |
|---|---|
| 概要 → 開始 / 停止 / 再起動 / 自動起動 | `/etc/init.d/radsecproxy` の start / stop / restart / enable / disable（procd） |
| 概要 → 設定を検証 | 最後の起動時に生成された `/var/etc/radsecproxy.conf` に対して `radsecproxy -c … -p` を実行。証明書と鍵も読み込んで確かめる。終了コードが 0 でも `warning` の行があれば強調する |
| 概要 → 生成された設定を表示 | `/var/etc/radsecproxy.conf` の中身（共有鍵と鍵のパスワードは伏せる） |
| 概要 → 接続とログ | syslog の radsecproxy の行（直近 100 行）。サーバーごとの接続状態は、稼働中のプロセスが出した `tlsconnect`、`closeh` などの行から判定する |
| 概要 → 確認が必要な設定 | 綴りのせいで無視される項目、画面で扱わない項目、シェルの展開で書き換わった値 |
| 証明書 → 鍵と CSR を作成 | `openssl genpkey` と `openssl req` を、裏で実行する |

ログの量は、グローバル設定の「ログレベル」で変わります。

## 8. クイック設定が作る UCI

クイック設定は、次のセクションを追加します（名前は既定値の場合）。

| セクション | 内容 |
|---|---|
| `options`（既存のものを変更） | `ListenUDP` を `*:1812`、`*:1813` に置き換える。同意した場合は `Include` を外す。ほかのオプションは変えない |
| `tls 'default'` | CA 証明書、証明書、秘密鍵のファイル（既存の TLS ブロックを選んだ場合は作らない） |
| `client 'ap'` | `type udp`、`host`（入力したアドレス）、`secret` |
| `server 'upstream'`（と `upstream2`） | `type tls`、`host`、`port`、`tls`、`statusServer`、指定があれば `secret` |
| `realm '*'` | `server` と `accountingServer` に、上流のサーバーを順に入れる |

クイック設定を使えるのは、クライアント、サーバー、レルムがまだ1つもないときだけです。作った後の変更は、通常のページで行います。

# Configuration reference

This document is for readers who have used radsecproxy before. It explains
which line of radsecproxy.conf each field of luci-app-radsecproxy produces,
how the conversion works, and what its limits are.

If you are not familiar with RADIUS and want to build a common setup first,
start with the [Quick Setup guide](quick-setup-guide.md).

This document assumes the OpenWrt 25.12 `radsecproxy` package
(radsecproxy 1.11.2).

## 1. How it works

```
LuCI pages
   │ save (UCI changes)
   ▼
/etc/config/radsecproxy (UCI)
   │ converted by the OpenWrt init script /etc/init.d/radsecproxy
   ▼
/var/etc/radsecproxy.conf (generated file)
   │
   ▼
radsecproxy -f -c /var/etc/radsecproxy.conf (supervised by procd)
```

- This interface changes **only UCI (`/etc/config/radsecproxy`)**. It never
  edits radsecproxy.conf directly.
- The generated file is **rewritten every time the service starts**.
  - When you apply changes while the service runs, procd's reload trigger
    regenerates the file, and radsecproxy is restarted only if the file
    changed.
  - **Applying while the service is stopped neither generates the file nor
    starts the service.** The changes take effect when you start it on
    **Overview**.
- radsecproxy runs in the foreground (`-f`).
  - Runtime messages go to syslog (daemon facility). See them with
    `logread | grep radsecproxy` or under **Overview → Connections and log**.
  - Configuration errors at startup do not reach syslog. Use **Overview →
    Check configuration**.
- **Overview → Service → Show the generated configuration** shows the
  generated file (shared secrets and key passwords are hidden until you choose
  to show them).

## 2. Rules for UCI and radsecproxy.conf

### 2.1 Sections and blocks

| UCI | radsecproxy.conf |
|---|---|
| `config options` | Options outside of blocks (top level) |
| `config tls` + `option name 'x'` | `tls 'x' { … }` |
| `config rewrite` + `option name 'x'` | `rewrite 'x' { … }` |
| `config client` + `option name 'x'` | `client 'x' { … }` |
| `config server` + `option name 'x'` | `server 'x' { … }` |
| `config realm` + `option name 'x'` | `realm 'x' { … }` |

In the generated file, blocks are **grouped by type** in this order. Within a
type they keep their UCI order.

1. top level (`options`)
2. `tls`
3. `rewrite`
4. `client`
5. `server`
6. `realm`

### 2.2 Values

- An `option` becomes one line; a `list` repeats the same key for each value.

  ```
  list host '192.0.2.10'          →   host '192.0.2.10'
  list host '192.0.2.11'               host '192.0.2.11'
  ```

- Values are **put in single quotes without escaping**. Single quotes and line
  breaks therefore cannot be used in values (the interface rejects them).
- Values are **expanded by the shell**. A value with `*`, `?` or `[` may be
  replaced by matching file names.
  - The interface rejects these characters in file path fields.
  - Values in other fields that were actually replaced are reported under
    **Overview → Settings to review**.
- Empty values are not written; radsecproxy's defaults apply.

### 2.3 Booleans

A UCI value of `1`/`yes`/`on`/`true`/`enabled` is written as `on`, and
`0`/`no`/`off`/`false`/`disabled` as `off`.

Boolean fields in the interface have three choices:

| Interface | UCI | radsecproxy.conf |
|---|---|---|
| Default | not set | not written (radsecproxy default) |
| On | `1` | `on` |
| Off | `0` | `off` |

### 2.4 Option name spelling

The init script looks for each option **in the spelling used in the tables
below**, and if that is not set, **in all lowercase**. Any other spelling (for
example `ListenUdp`) is **ignored**.

- When saving, the interface writes the table spelling and removes a
  lowercase duplicate of the same option.
- Options ignored because of their spelling are listed under **Overview →
  Settings to review**.

### 2.5 Example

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

Generated radsecproxy.conf:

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

Lines inside a block follow the order fixed by the init script (close to the
order of the tables in the next section), not the UCI order.

## 3. Fields and options

"UCI / conf" is the UCI option name and the radsecproxy.conf key (they are the
same). "List" means the field can hold several values.

### 3.1 Global Options (`config options`)

Only one global options section is handled. It can be added from the
interface only when there is none.

| Tab | Field | UCI / conf | Notes |
|---|---|---|---|
| General | Log level | `LogLevel` | 1–5; default 2 |
| General | Log destination | `LogDestination` | Ignored according to the radsecproxy documentation, because the service runs with `-f` |
| Listen and Source | Listen (UDP/TCP/TLS/DTLS) | `ListenUDP` / `ListenTCP` / `ListenTLS` / `ListenDTLS` | List, e.g. `*:1812`, `[2001:db8::1]:2083` |
| Listen and Source | Source (UDP/TCP/TLS/DTLS) | `SourceUDP` / `SourceTCP` / `SourceTLS` / `SourceDTLS` | Local address and port for outgoing connections |
| Advanced | Loop prevention | `LoopPrevention` | Boolean |
| Advanced | IPv4 only / IPv6 only | `IPv4Only` / `IPv6Only` | Boolean; not both on |
| Advanced | Add TTL | `AddTTL` | 1–255 |
| Advanced | TTL attribute | `TTLAttribute` | Attribute number or `vendor:attribute` |
| Advanced | PID file | `PidFile` | Usually not needed; procd supervises the process |
| F-Ticks | F-Ticks reporting | `FTicksReporting` | None / Basic / Full |
| F-Ticks | MAC address in F-Ticks | `FTicksMAC` | |
| F-Ticks | F-Ticks key | `FTicksKey` | |
| F-Ticks | F-Ticks syslog facility | `FTicksSyslogFacility` | |
| (Overview) | External configuration files | `Include` | Shown and removable only (section 5) |

### 3.2 TLS (`config tls`)

| Field | UCI / conf | Notes |
|---|---|---|
| Name | `name` → block name | Required, unique. `default`, `defaultClient` and `defaultServer` are the names radsecproxy uses by default |
| CA certificate file | `CACertificateFile` | Files stored on the Certificates page are offered |
| Certificate file | `certificateFile` | Same |
| Private key file | `certificateKeyFile` | Same |
| Private key password | `certificateKeyPassword` | Entered as a password field |
| CA certificate directory | `CACertificatePath` | Free text; not managed or checked by the interface |
| CRL check | `CRLCheck` | Boolean |
| CA cache expiry | `cacheExpiry` | |
| Policy OIDs | `policyOID` | List |

File path fields accept only absolute paths without `*`, `?` or `[`.

### 3.3 Rewrites (`config rewrite`)

| Field | UCI / conf | Notes |
|---|---|---|
| Name | `name` → block name | |
| Remove attribute | `removeAttribute` | List |
| Remove vendor attribute | `removeVendorAttribute` | List |
| Modify attribute | `modifyAttribute` | List |
| Add attribute | `addAttribute` | List |
| Add vendor attribute | `addVendorAttribute` | List |

### 3.4 Clients (`config client`) and Servers (`config server`)

Fields shared by both. Fields for one of them are marked.

| Tab | Field | UCI / conf | Notes |
|---|---|---|---|
| General | Name | `name` → block name | Required, unique |
| General | Transport | `type` | udp / tcp / tls / dtls |
| General | Host | `host` | List. For servers, also used for the certificate name check |
| General | Port | `port` | Servers only |
| General | Shared secret | `secret` | Password field. A note is shown for UDP/TCP secrets of 10 characters or fewer |
| General | Duplicate interval | `duplicateInterval` | Clients only |
| General | Status-Server | `statusServer` | Servers only. Boolean (`minimal` and `auto` are not available) |
| General | Retry count / Retry interval | `retryCount` / `retryInterval` | Servers only |
| General | Dynamic lookup | `dynamicLookupCommand` | Servers only |
| TLS | TLS block | `tls` | Default: `defaultClient`/`defaultServer`, otherwise `default` |
| TLS | Certificate name check | `certificateNameCheck` | Boolean |
| TLS | Match certificate attribute | `matchCertificateAttribute` | List |
| Advanced | Rewrite in / Rewrite out | `rewriteIn` / `rewriteOut` | Name of a rewrite block |
| Advanced | Rewrite (deprecated) | `rewrite` | |
| Advanced | Add TTL | `AddTTL` | |
| Advanced | IPv4 only / IPv6 only | `IPv4Only` / `IPv6Only` | Boolean |
| Advanced | Loop prevention | `LoopPrevention` | Servers only. Boolean |
| Advanced | Rewrite User-Name | `rewriteAttribute` | Clients only |
| Advanced | F-Ticks country / F-Ticks institution | `fticksVISCOUNTRY` / `fticksVISINST` | Clients only |

Fields on the TLS tab are shown only for the TLS and DTLS transports. Their
values are kept when you switch to another transport.

### 3.5 Realms (`config realm`)

| Field | UCI / conf | Notes |
|---|---|---|
| Realm | `name` → block name | `*` and `/regular expressions/` can be used |
| Servers | `server` | List of server block names |
| Accounting servers | `accountingServer` | List. **Without it, accounting requests are not forwarded** |
| Accounting response | `accountingResponse` | Boolean |
| Reply message | `replyMessage` | |

### 3.6 Certificates page

The Certificates page only manages files; they do not appear in
radsecproxy.conf themselves. TLS blocks refer to them by path.

| Location | Contents | Permissions |
|---|---|---|
| `/etc/radsecproxy/certs/` | Certificates, CA certificates, CRLs | 0755 / 0644 |
| `/etc/radsecproxy/private/` | Private keys (uploaded or created) | 0700 / 0600 |
| `/etc/radsecproxy/csr/` | CSRs created on the router | 0755 / 0644 |

- Uploaded files are sorted into certificates and private keys by their PEM
  headers.
- Whether a key matches a certificate is shown by comparing public keys.
- Certificates that expire within 30 days are highlighted.
- Files used by a TLS block cannot be deleted.
- All of `/etc/radsecproxy/` is kept across sysupgrade.

## 4. What is not converted

The init script converts only the options in the tables of section 3. Some
radsecproxy 1.11 options cannot be set this way, for example:

- `ServerName`, `SNI`, `SNIservername` (a name to check other than the host)
- `PSKidentity`, `PSKkey` (TLS-PSK)
- `TlsVersion`, `DtlsVersion`, `CipherList`, `CipherSuites`, `DhFile`
- `requireMessageAuthenticator`, `tcpKeepalive`
- `LogThreadId`, `LogFullUsername`, `LogMAC`, `LogKey`
- the `minimal` and `auto` values of `StatusServer`

Also note:

- `LogDestination` has no effect because the service runs with `-f`.
- As `ServerName` is not available, put the name found in the peer's
  certificate into the server's **Host**. If you use an IP address, the
  certificate must contain it as a subjectAltName.
- Options and sections in UCI that the interface does not handle are **kept as
  they are**. They are listed under **Overview → Settings to review**.

**Workaround: Include inside a block.** radsecproxy's `Include` also works
inside a block. For example, to set `TlsVersion` for a TLS block:

1. Write this line to `/etc/radsecproxy/tls-extra.conf`:

   ```
   TlsVersion TLS1_2:TLS1_3
   ```

2. Add an `Include` to the TLS block in UCI (the interface does not edit it, so
   use the `uci` command):

   ```
   uci add_list radsecproxy.@tls[0].Include='/etc/radsecproxy/tls-extra.conf'
   uci commit radsecproxy
   ```

3. Restart radsecproxy on **Overview** and run **Check configuration**.

Includes inside blocks are also shown read-only under **Overview → External
configuration files**. Files in `/etc/radsecproxy/` are kept across
sysupgrade.

## 5. Moving from an existing radsecproxy.conf

Right after installation, the OpenWrt `radsecproxy` package reads
`Include '/etc/radsecproxy.conf'` from the global options. There are two ways
to use your existing radsecproxy.conf.

**A. Keep using it through Include**

- Put your configuration in `/etc/radsecproxy.conf`; it is read as it is.
- **Overview → External configuration files** shows its contents read-only.
  The interface never changes the file or converts it to UCI.
- **Mind the order.** The Include of the global options is placed at the top
  of the generated file, so blocks in the external file are read before the
  blocks created in the interface. A `realm *` in the external file catches all
  requests before they reach the realms created in the interface (Overview
  warns about this).

**B. Move it to UCI**

1. Recreate each block in the interface, using the tables of section 3. For
   options that are not in the tables, use the workaround in section 4.
2. Under **Overview → External configuration files**, click **Stop reading
   this file** to remove the Include. The file itself is not deleted.
3. Save and apply, then start the service on **Overview**. Compare the result
   with your original radsecproxy.conf using **Check configuration** and
   **Show the generated configuration**.

**Backup and comments:** before the first save from the interface, the
original `/etc/config/radsecproxy` is copied to
`/etc/radsecproxy/backup/radsecproxy.uci.orig`. Saving from LuCI removes
comments from the UCI file.

## 6. Realm order

- radsecproxy matches realms **in the order they appear in the
  configuration** and uses the first match.
- The order of realms in the generated file is their order in UCI. Reorder
  them by dragging on the **Realms** page.
- `*` matches everything, so put it **last**. To send a specific realm (for
  example `example.org`) to another server, put it above `*`.
- Realms read through the Include of the global options are matched before
  the realms created in the interface (section 5).

## 7. Operation features and radsecproxy

| Interface | What happens |
|---|---|
| Overview → Start / Stop / Restart / autostart | start / stop / restart / enable / disable of `/etc/init.d/radsecproxy` (procd) |
| Overview → Check configuration | Runs `radsecproxy -c … -p` on `/var/etc/radsecproxy.conf` as generated at the last start. Certificates and keys are loaded too. Lines with `warning` are highlighted even when the exit code is 0 |
| Overview → Show the generated configuration | Contents of `/var/etc/radsecproxy.conf` (shared secrets and key passwords hidden) |
| Overview → Connections and log | The radsecproxy lines of syslog (last 100). The connection state of each server comes from lines such as `tlsconnect` and `closeh` written by the running process |
| Overview → Settings to review | Options ignored because of their spelling, options the interface does not handle, values changed by shell expansion |
| Certificates → Create key and CSR | Runs `openssl genpkey` and `openssl req` in the background |

The amount of logging depends on **Log level** in the global options.

## 8. What Quick Setup creates in UCI

Quick Setup adds the following sections (names are the defaults).

| Section | Contents |
|---|---|
| `options` (existing one changed) | Replaces `ListenUDP` with `*:1812` and `*:1813`. Removes `Include` if you agree. Other options are not changed |
| `tls 'default'` | CA certificate, certificate and private key files (not created if you choose an existing TLS block) |
| `client 'ap'` | `type udp`, `host` (the addresses entered), `secret` |
| `server 'upstream'` (and `upstream2`) | `type tls`, `host`, `port`, `tls`, `statusServer`, and `secret` if given |
| `realm '*'` | `server` and `accountingServer` list the upstream servers in order |

Quick Setup is available only while no client, server or realm exists. Later
changes are made on the regular pages.

# luci-app-radsecproxy

LuCI web interface for [radsecproxy](https://github.com/radsecproxy/radsecproxy)
on OpenWrt.

[日本語のドキュメント](docs/ja/README.md)

> **Status: early development.** Test it before using it on production devices.

**Documentation**

- [Quick Setup guide](docs/en/quick-setup-guide.md): for readers new to
  RADIUS. How to connect access points to upstream RadSec servers with Quick
  Setup.
- [Configuration reference](docs/en/configuration-reference.md): for readers
  who know radsecproxy. How the fields map to radsecproxy.conf, and how the
  conversion works and where it stops.

## Features

- Quick setup for a common layout: access points send RADIUS over UDP to this
  device, which forwards everything to one or two upstream RadSec (TLS)
  servers. It creates the TLS block, client, servers and realm `*` in one
  step, and can generate a random shared secret for the access points.
- Pages for global options, TLS, rewrites, clients, servers and realms
  (realms can be reordered by dragging).
- Overview page: service state, start/stop/restart and autostart, the
  configuration file generated at the last start (shared secrets and key
  passphrases hidden until you choose to show them), the connection state of
  each server and the latest radsecproxy messages from the system log, and a
  check of the applied configuration with `radsecproxy -p`, with hints for
  common errors and warnings.
- Certificates page: upload PEM certificates, CRLs and private keys (stored in
  `/etc/radsecproxy/certs` and the root-only `/etc/radsecproxy/private`), see
  expiry dates and which TLS block uses each file, check that keys match
  certificates, and delete unused files. Private keys are never displayed.
  A private key (EC P-256/P-384 or RSA 2048/3072/4096) and a certificate
  signing request can also be created on the device, so that the key never
  leaves it; the signed certificate is then matched with the key on upload.
- Existing configurations are respected: files pulled in with `Include` are
  shown read-only and never converted, options this interface does not edit
  are kept, and only the options you change are rewritten.
- Before the first save, the original `/etc/config/radsecproxy` is backed up
  to `/etc/radsecproxy/backup/radsecproxy.uci.orig`, because saving from LuCI
  removes comments.
- English user interface with a Japanese translation
  (`luci-i18n-radsecproxy-ja`).

## How it works

- It edits `/etc/config/radsecproxy`, the UCI configuration that the official
  OpenWrt `radsecproxy` package converts into `/var/etc/radsecproxy.conf`
  each time the service starts.
- It does not modify or replace the official `radsecproxy` package; it only
  depends on it.
- It contains no architecture-specific binaries (`PKGARCH:=all`), so the same
  package works on every target.

## Requirements

- OpenWrt 25.12 (tested on 25.12.6). OpenWrt 24.10 and older are not
  supported.
- `radsecproxy` and `openssl-util` from the official package feeds (installed
  automatically as dependencies).

### Storage and memory (approximate)

Rough figures to judge whether a small router can run this. They were
measured with OpenWrt 25.12.6 on a Raspberry Pi 4 and taken from the official
package index for `mipsel_24kc` (typical MT7621 routers); other targets differ
somewhat.

**Storage.** LuCI itself is assumed to be installed already (release images
include it).

| Packages | Download | Installed |
|---|---|---|
| `luci-app-radsecproxy` (+ `luci-i18n-radsecproxy-ja`) | 33 KiB (+ 12 KiB) | 106 KiB (+ 32 KiB) |
| Dependencies: `radsecproxy`, `libopenssl3`, `libopenssl-conf`, `openssl-util`, `libnettle8` | about 2.4 MiB | about 5.9 MiB |

`libopenssl3` accounts for most of it; default images do not include it.
Depending on how well the overlay file system compresses, plan for about
3–6 MiB of free space, and keep some margin for package updates and logs.
Devices with 16 MiB of flash are usually too tight once LuCI is installed;
32 MiB or more is comfortable. Certificates, keys and requests in
`/etc/radsecproxy/` take only a few KiB.

**Memory.**

- radsecproxy with two upstream TLS connections uses about 7 MiB of resident
  memory, of which about 1.5 MiB is its own; the rest are shared library
  pages (OpenSSL). Each further connection and client adds little.
- The interface runs `openssl` briefly when certificate pages load and when a
  key is created (about 6 MiB each, mostly the same shared library).
- Creating an RSA 4096 key took a few seconds on the Raspberry Pi 4 and can
  take minutes on slow MIPS routers; EC P-256 is fast everywhere.

A router with 128 MiB of RAM has ample room. OpenWrt's own guidance already
discourages devices with only 64 MiB of RAM for current releases.

## Installation

Download the packages from the
[Releases](https://github.com/oyaguma3/luci-app-radsecproxy/releases) page and
copy them to the router. The packages are not signed, so install them with
`--allow-untrusted`:

```sh
apk update
apk add --allow-untrusted ./luci-app-radsecproxy-<version>.apk
# Optional: Japanese translation
apk add --allow-untrusted ./luci-i18n-radsecproxy-ja-<version>.apk
```

The interface is under **Services → RadSec Proxy**.

To upgrade, install the new packages in the same way, both in one `apk add`
if the translation is installed. The configuration and the files in
`/etc/radsecproxy/` are kept, and radsecproxy keeps running. Reload the LuCI
pages that are open in the browser afterwards; logging in again is not
needed. Changes are listed in [CHANGELOG.md](CHANGELOG.md).

## Getting started

A fresh installation of `radsecproxy` reads an external file,
`/etc/radsecproxy.conf`, that does not exist, so the service fails to start.

For access points behind upstream RadSec servers, use **Quick Setup**: store
the certificates on **Certificates** (upload them, or create a key and a CSR),
then fill in **Quick Setup**. It also stops reading `/etc/radsecproxy.conf`.

For other layouts:

1. On **Overview**, click **Stop reading this file** for
   `/etc/radsecproxy.conf` and apply the change. Only the `Include` setting is
   removed; no file is deleted.
2. On **Certificates**, upload your CA certificate, certificate and private key
   (for TLS/DTLS).
3. On **TLS**, create a block (for example named `default`) that uses them.
4. Add your **Clients**, **Servers** and **Realms** (put the realm `*` last).
5. Save and apply, then start radsecproxy on **Overview** and use
   **Check configuration** if it does not stay running.

## Limitations

These come from the OpenWrt `radsecproxy` init script, which this interface
deliberately relies on:

- Only the options that the init script converts can be set. Other options are
  kept in the UCI file and listed on the overview page.
- Values are written in single quotes without escaping, so single quotes and
  line breaks are not allowed.
- Values are expanded by the shell, so a value with `*`, `?` or `[` may be
  replaced by matching file names. The overview page reports values that were
  changed this way.
- `StatusServer` can only be on or off (not `minimal` or `auto`).
- The service runs radsecproxy in the foreground, so `LogDestination` has no
  effect and configuration errors do not reach the system log. Use
  **Check configuration** instead.
- While radsecproxy is stopped, applying changes neither starts it nor
  regenerates its configuration file.

List fields (hosts, listen addresses, rewrite attributes and so on) use LuCI's
standard dynamic list. An entry cannot be edited in place once added: remove it
with **×** (or Backspace/Delete) and add the corrected value. Entries can be
reordered by dragging.

## Files

| Path | Contents |
|---|---|
| `/etc/config/radsecproxy` | UCI configuration (owned by the `radsecproxy` package) |
| `/etc/radsecproxy/certs/` | Uploaded certificates, CA certificates and CRLs |
| `/etc/radsecproxy/private/` | Uploaded or created private keys (root only) |
| `/etc/radsecproxy/csr/` | Certificate signing requests created on the device |
| `/etc/radsecproxy/backup/` | Backup of the original UCI file |

`/etc/radsecproxy/` is kept across system upgrades. Removing the package does
not delete it.

## Building

The repository is an OpenWrt package feed; the package lives in the
`luci-app-radsecproxy/` subdirectory. CI builds it with
[openwrt/gh-action-sdk](https://github.com/openwrt/gh-action-sdk). Pushing a
tag such as `v0.1.0` publishes the packages as a GitHub release.

To build locally with the OpenWrt SDK, add this repository as a feed next to
the `luci` feed and run `make package/luci-app-radsecproxy/compile`.

## License

Apache License 2.0. See [LICENSE](LICENSE).

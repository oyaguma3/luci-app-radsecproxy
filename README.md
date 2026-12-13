# luci-app-radsecproxy

LuCI web interface for [radsecproxy](https://github.com/radsecproxy/radsecproxy)
on OpenWrt.

> **Status: early development.** Do not use it on production devices yet.

## Features

- Pages for global options, TLS, rewrites, clients, servers and realms
  (realms can be reordered by dragging).
- Overview page: service state, start/stop/restart and autostart, and a check
  of the applied configuration with `radsecproxy -p`, with hints for common
  errors.
- Existing configurations are respected: files pulled in with `Include` are
  shown read-only and never converted, options this interface does not edit
  are kept, and only the options you change are rewritten.
- Certificates page: upload PEM certificates, CRLs and private keys (stored in
  `/etc/radsecproxy/certs` and the root-only `/etc/radsecproxy/private`), see
  expiry dates and which TLS block uses each file, check that keys match
  certificates, and delete unused files. Private keys are never displayed.
- Before the first save, the original `/etc/config/radsecproxy` is backed up
  to `/etc/radsecproxy/backup/radsecproxy.uci.orig`, because saving from LuCI
  removes comments.

## What it does

- Edits `/etc/config/radsecproxy`, the UCI configuration that the official
  OpenWrt `radsecproxy` package converts into `radsecproxy.conf` at service
  start.
- Does not modify or replace the official `radsecproxy` package. It only depends
  on it.
- Contains no architecture-specific binaries (`PKGARCH:=all`).

## Requirements

- OpenWrt 25.12 (tested on 25.12.6). OpenWrt 24.10 and older are not supported.
- The `radsecproxy` package from the official package feed (installed
  automatically as a dependency).

## Installation

Release packages will be published on the
[GitHub Releases](https://github.com/oyaguma3/luci-app-radsecproxy/releases)
page. They are not signed, so install them with:

```sh
apk add --allow-untrusted ./luci-app-radsecproxy-<version>.apk
```

## Building

The repository is an OpenWrt package feed: the package lives in the
`luci-app-radsecproxy/` subdirectory. CI builds it with
[openwrt/gh-action-sdk](https://github.com/openwrt/gh-action-sdk).

To build locally with the OpenWrt SDK, add this repository as a feed next to
the `luci` feed and run `make package/luci-app-radsecproxy/compile`.

## License

Apache License 2.0. See [LICENSE](LICENSE).

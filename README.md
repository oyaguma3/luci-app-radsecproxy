# luci-app-radsecproxy

LuCI web interface for [radsecproxy](https://github.com/radsecproxy/radsecproxy)
on OpenWrt.

> **Status: early development.** Only the global options page exists so far.
> Do not use it on production devices yet.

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

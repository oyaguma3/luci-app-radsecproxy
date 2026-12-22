# Changelog

All notable changes to luci-app-radsecproxy are listed here.

## [0.2.1] - 2026-12-22

### Security

- LuCI accounts other than root that may use this interface could read files
  that only root can read. The contents of included files are now shown only
  for `/etc/radsecproxy.conf` and files in `/etc/radsecproxy/`, except private
  keys and the backup, and the messages of **Check configuration** are not
  shown if another file is included. Setups where only root logs in to LuCI
  are not affected.
- Messages in notifications are inserted as text, not as HTML.

### Added

- **Overview** warns about rewrite blocks that let a crafted packet stop
  radsecproxy before 1.11.5 (GHSA-mf4w-p52g-j253).
- **Overview** warns when radsecproxy ignores requests because the sender does
  not match any client, or because the shared secret is probably different.
  The server states do not show these mistakes. The setup guides explain them
  as well.
- README: security notes, and how to copy the packages to the router and
  install them.

### Fixed

- `LogDestination` does work with the OpenWrt package; the interface and the
  documentation said that it is ignored. **Overview** now says that the log
  and the connection states are not available if the log does not go to
  syslog.
- **Overview** evaluates the latest 500 log messages instead of 100 for the
  connection states, so that repeated messages do not hide them.
- README: `libgmp10` was missing from the dependencies and their size.

### Changed

- Packages are built with the OpenWrt 25.12.7 SDK.

## [0.2.0] - 2026-12-14

### Added

- **Quick Setup** page for a common layout: access points send RADIUS over
  UDP to the router, which forwards everything to one or two upstream RadSec
  (TLS) servers. It creates the TLS block, client, servers and realm `*` in
  one step, can generate a random shared secret, checks that the private key
  matches the certificate, and can start radsecproxy with autostart enabled.
  It is offered only while no client, server or realm exists.
- **Certificates**: create a private key (EC P-256 by default, EC P-384,
  RSA 2048/3072/4096) and a certificate signing request on the router, so
  that the key never leaves it. Requests are stored in
  `/etc/radsecproxy/csr/` and listed with their key and, once uploaded, the
  signed certificate.
- **Overview**: the configuration file generated at the last start, with
  shared secrets and key passphrases hidden until shown; the connection
  state of each server and the latest radsecproxy messages from the system
  log; warnings printed by `radsecproxy -p` are highlighted with hints.
- Client and server dialogs note shared secrets of 10 characters or fewer on
  UDP and TCP blocks, which radsecproxy warns about.

### Changed

- The rpcd plugin rejects values containing control characters before
  checking them against patterns.
- New rpcd methods: `getLog` (read), `createKey` and `getKeyJob` (write).
  Existing LuCI sessions can use them after the upgrade; reload open pages.

### Documentation

- README: quick setup, key and CSR creation, upgrading, and the fact that
  entries of list fields cannot be edited in place (LuCI dynamic lists).

## [0.1.0] - 2026-12-14

First release: pages for global options, TLS, certificates, rewrites,
clients, servers and realms; overview with service control and
configuration check; Japanese translation.

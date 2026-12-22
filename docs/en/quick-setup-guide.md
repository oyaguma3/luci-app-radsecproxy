# Quick Setup guide

This guide is for readers who are not familiar with RADIUS. It shows how to
build the following setup with the **Quick Setup** page of
luci-app-radsecproxy, and how to check that it works.

If you have used radsecproxy before and want to know how the LuCI fields map
to radsecproxy.conf, read the [Configuration reference](configuration-reference.md)
instead.

## 1. What you will build

```
 Devices (phones, PCs)
   │  Wi-Fi (WPA2/WPA3-Enterprise)
   ▼
 Access points (APs)
   │  RADIUS (UDP 1812/1813) … inside your LAN only
   ▼
 OpenWrt router (radsecproxy)
   │  RadSec (RADIUS over TLS, TCP; port 2083 by default) … may cross the Internet
   ▼
 Upstream RADIUS servers (one or two)
```

- The APs ask the OpenWrt router whether a device may join. Between the APs
  and the router, RADIUS is not encrypted (UDP).
- radsecproxy on the router encrypts these requests with TLS and forwards them
  to the upstream RADIUS servers.
- radsecproxy does not take part in the authentication method between the
  device and the upstream server (EAP-TLS, EAP-AKA, PEAP, …). It forwards the
  messages unchanged.

## 2. A few terms

| Term | Meaning |
|---|---|
| RADIUS | A protocol for authentication (may this user join the network?) and accounting (records of the sessions) |
| Shared secret | A password agreed between two RADIUS peers. The APs and the router use the same value |
| RadSec | RADIUS carried over TCP and encrypted with TLS; also called RADIUS over TLS |
| CA certificate | Used to check that the other side's certificate is genuine. Use the CA that issued the upstream servers' certificates |
| Client certificate and private key | Prove the router's identity to the upstream servers. The private key must never leave the router |
| CSR | Certificate signing request. Lets you ask for a certificate while keeping the private key on the router |
| Realm | The part of a user name after `@` (`example.org` in `user@example.org`). Used to choose the upstream server |
| Status-Server | A way to check regularly that the upstream server answers |

## 3. Before you start

### 3.1 Ask the upstream operator

Ask the operator of the upstream RADIUS servers (your provider or service) for
the following. The list can be sent as it is.

```
To connect with RadSec, please tell us:
1. The host name (or IP address) and port to connect to
2. The CA certificate to check your server certificate
3. How we get a client certificate
   (do you issue a certificate and private key, or do we send a CSR?)
   If we send a CSR, is a specific common name (CN) or other field required?
4. The RadSec shared secret, if any (otherwise we use the default "radsec")
5. Whether your servers support Status-Server
6. Which realm (the part of user names after @) to use, if any
7. Whether there is a second (backup) server
```

### 3.2 About your access points

- The IP addresses of the APs (for several APs, their address range, for
  example `192.0.2.0/24`)
- The APs must be able to provide a WPA2-Enterprise or WPA3-Enterprise SSID

### 3.3 Prepare OpenWrt

- If you do not have an OpenWrt device yet, see the
  [example with a Raspberry Pi 4](sample-device-setup.md).
- Install luci-app-radsecproxy (see **Installation** in the
  [README](../../README.md)).
- **Make sure the clock is correct.** Certificates are checked against the
  current time. Check that NTP is enabled under **System → System**.

## 4. Steps

### 4.1 Prepare the certificates

Open **Services → RadSec Proxy → Certificates**. Follow one of the two ways
below, as the upstream operator asks.

**Way 1: you received a certificate and a private key**

1. Click **Upload file…** and upload the CA certificate, the client
   certificate and the private key, one at a time.
2. Each file is stored by its contents: certificates in
   `/etc/radsecproxy/certs/`, private keys in `/etc/radsecproxy/private/`,
   which only root can read.
3. If the row of the private key says "Matches (certificate name)", the key and
   the certificate belong together.

**Way 2: create the key and a CSR on the router (recommended)**

This keeps the private key on the router.

1. Click **Create key and CSR…**.
2. Fill in the fields and click **Create**.

   | Field | What to enter |
   |---|---|
   | File name | For example `radsecproxy`. Creates `<name>.key` and `<name>.csr` |
   | Key type | **EC P-256 (recommended)** unless told otherwise |
   | Common name (CN) | The value the upstream operator asks for; otherwise the router's host name |
   | Organization (O) | Optional |
   | Subject alternative names | Optional; enter them if the upstream operator asks |

3. The new CSR is shown. Click **Download** and send it to the upstream
   operator.
4. When you receive the signed certificate, upload it with **Upload file…**.
   Upload the CA certificate too, if you have not yet.
5. In the **Certificate signing requests** list, the **Signed certificate**
   column shows the uploaded file when it belongs to the request.

Creating an RSA 4096 key can take minutes on slow routers. Choose EC P-256
unless the upstream operator asks for something else.

### 4.2 Fill in Quick Setup

Open **Services → RadSec Proxy → Quick Setup**. The page has five parts.

> Quick Setup is available only while no client, server or realm exists. If
> you already have some, use the regular pages (Clients, Servers, Realms).

**1. Listen**

| Field | Setting |
|---|---|
| UDP 1812 (authentication) | On (default) |
| UDP 1813 (accounting) | On (default). Needed if the APs send accounting |
| External configuration file | If shown, keep it on (a fresh installation reads a file that does not exist) |

radsecproxy listens on all addresses. The firewall is not changed; APs in the
LAN zone can usually reach the router as is.

**2. Access points (RADIUS over UDP)**

| Field | Setting |
|---|---|
| Name | The default `ap` is fine |
| Addresses | Enter the IP address or prefix of the APs and click "+". Several are allowed |
| Shared secret | Click **Generate** for a random 24-character value. Set the same value on the APs later |

radsecproxy warns about shared secrets of 10 characters or fewer. They still
work, but a generated value is safer.

**3. Upstream servers (RadSec)**

| Field | Setting |
|---|---|
| Name | The default `upstream` is fine |
| Host | The upstream **host name** (item 1 in 3.1) |
| Port | As given by the upstream operator (standard: 2083) |
| Status-Server | On if the upstream supports it, otherwise off |
| Second server | Turn on and fill in if there is a backup server. Requests go to it when the first one does not respond |
| Shared secret | Leave empty unless the upstream operator gives one (the default `radsec` is used) |

**Enter the name that appears in the upstream server's certificate as the
host.** radsecproxy checks that the host matches the CN or a subjectAltName of
the certificate. If you use an IP address, the certificate must contain that
IP address as a subjectAltName.

**4. TLS**

| Field | Setting |
|---|---|
| TLS block | **Create a new TLS block** (default) |
| CA certificate file | The certificate of the CA that issued the upstream servers' certificates |
| Certificate file | The client certificate of the router |
| Private key file | The private key of the client certificate |

After choosing the key, "The private key matches the certificate." is shown.
If it says that the key does not match, check the files.

**5. Create**

1. Keep **Start radsecproxy** on (radsecproxy is started after applying, and
   autostart is enabled).
2. Click **Review…** to see the settings that will be created. Shared secrets
   are hidden.
3. Check them and click **Save & Apply**.
4. The page reloads. When it says "The configuration was applied and
   radsecproxy was started with autostart enabled.", you are done.

Quick Setup creates all of the following at once:

- a TLS block (`default`)
- a client (the APs)
- servers (one or two upstream servers)
- a realm `*` that sends all authentication and accounting requests upstream

### 4.3 Configure the access points

The screens differ between AP models, but the settings are the same.

| Setting | Value |
|---|---|
| SSID security | WPA2-Enterprise or WPA3-Enterprise |
| RADIUS (authentication) server | The LAN IP address of the OpenWrt router, port 1812 |
| RADIUS accounting server | The LAN IP address of the OpenWrt router, port 1813 (if you use accounting) |
| Shared secret | The value from "2. Access points" in 4.2 |

## 5. Check that it works

1. On **Overview**, look at the **Connection** column under **Connections and
   log**.

   | Shown | Meaning |
   |---|---|
   | Connected | The TLS connection to the upstream server is up |
   | Not connected yet | No connection yet. Without Status-Server, radsecproxy connects when the first request arrives |
   | Connecting | A connection is being opened |
   | Connection failed / Connection lost / No response | Something is wrong (see section 6) |

2. Click **Check configuration** and check that it says "No errors were
   found."
3. Connect a device to the SSID. Configure the device (EAP method,
   certificates, …) as the upstream service tells you.
4. **Show the log** under **Connections and log** shows the latest
   radsecproxy messages.

## 6. Troubleshooting

**The upstream server does not become "Connected"**

| Cause | What to check |
|---|---|
| Name mismatch | Does **Host** match the CN or a subjectAltName of the upstream certificate? If you use an IP address, is it in the certificate's subjectAltName? |
| Wrong CA | Is the **CA certificate file** the CA that issued the upstream server certificate? |
| Client certificate refused | Was the certificate issued (or signed) by the upstream operator? Does it match the private key? |
| Port or path | Is the port correct? Is a firewall in front of the upstream server blocking it? |
| Clock | Is the router's time correct? (Otherwise certificates look "not yet valid" or "expired".) |

Log lines such as `certificate verification failed` point to a certificate
problem.

**The upstream server is "Connected", but authentication fails (requests from
the APs do not arrive, or are refused)**

"Connected" only describes the connection between the router and the upstream
server. It stays "Connected" when something is wrong between the APs and the
router. When radsecproxy ignores requests from an AP, **Connections and log**
on **Overview** shows a warning with the sender's address and the reason. The
warning disappears once you have corrected and applied the settings.

| Cause | What to check |
|---|---|
| AP address | Is the source address the APs use for RADIUS inside the **Addresses** you entered? (A management VLAN can make it differ from what you expect.) If not, correct **Host** on the **Clients** page. |
| Shared secret mismatch | Do the APs and the router use the same shared secret? |
| Firewall | If the APs are not in the LAN zone, is UDP 1812/1813 from their zone to the router allowed? |

These log lines help to find the cause (the wording can differ between
radsecproxy versions):

| Log line | Meaning |
|---|---|
| `got packet from wrong or unknown UDP peer <address>, ignoring` | No client is configured for this address |
| `ignoring request from <client> (<address>), message-authenticator invalid.` | Usually, the shared secret is different |

If there is neither a warning nor such a log line, the requests do not reach
the router, or the upstream server refuses them. Check the server settings of
the APs and the firewall; if they are correct, ask the upstream operator.

**The service does not keep running**

If **Overview** shows "Stopped because of an error", look at the result of
**Check configuration**. Configuration errors are not written to the system
log, so this is the place to see them.

**Authentication works, but accounting does not reach the upstream server**

Check that the APs have an accounting server (port 1813) and that UDP 1813 was
on in Quick Setup.

## 7. Afterwards

- **Certificate expiry:** 30 days before a certificate expires, **Overview**
  shows a warning and the **Certificates** page highlights it. Upload the new
  certificate under the same name (you are asked to confirm the replacement),
  then restart radsecproxy on **Overview**. If you create a new CSR, use a new
  name and switch the files in the TLS settings.
- **Changing settings:** Quick Setup only creates a new configuration. Later
  changes are made on the regular pages (Clients, Servers, Realms, …).
- **Adding a second server:** add it on **Servers**, then add it to the
  servers and accounting servers of the realm `*` on **Realms**.
- **Upgrading OpenWrt:** `/etc/config/radsecproxy` and `/etc/radsecproxy/`
  (certificates, keys, CSRs) are kept across sysupgrade.

## 8. Security notes

- RADIUS between the APs and the router (UDP) is not encrypted. Keep this part
  inside a trusted LAN. Do not open UDP 1812/1813 to the Internet (WAN).
- Use long shared secrets, such as the ones made with **Generate**.
- This interface never shows or exports private keys. A key created with Way 2
  never leaves the router.
- Do not put production certificates or keys on test devices.

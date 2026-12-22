# Example: build a test device with a Raspberry Pi 4

This is one way to prepare a device for trying luci-app-radsecproxy, for
example in a home lab. It starts with an empty microSD card and ends when the
app is installed. The certificates and the RADIUS settings come after that, in
the [Quick Setup guide](quick-setup-guide.md).

> **About this document:** it is reference material based on a setup that the
> developer actually ran. It does not guarantee the same result in your
> environment. It was checked with a Raspberry Pi 4 Model B, OpenWrt 25.12.7
> and luci-app-radsecproxy 0.2.1.
>
> If you already have a device running OpenWrt, you do not need this document.
> Start with **Installation** in the [README](../../README.md).

## 1. What you will build

The Raspberry Pi is used **as an ordinary device on your home LAN, not as a
router**. Your present router and LAN stay as they are.

```
 Internet ─── upstream RADIUS server (RadSec)
   │
 Home router (unchanged)
   │
   ├── Raspberry Pi (OpenWrt + radsecproxy)   <- built in this document
   ├── Access point (AP)
   └── Computer (used for the setup)
```

- The Raspberry Pi opens the connection to the upstream server, so you **do not
  need to open any port** on your home router. Do not make this device
  reachable from the Internet either (for example with port forwarding).
- The Wi-Fi of the Raspberry Pi is not used. It is off by default in OpenWrt.

## 2. What you need

| Item | Notes |
|---|---|
| Raspberry Pi 4 Model B and power supply | For other models, choose the image for that model (not tested) |
| microSD card | **Everything on it will be erased.** A small one is enough |
| LAN cable | The Raspberry Pi is connected by cable |
| Computer with a card reader | Windows, macOS or Linux |
| AP with WPA2-Enterprise or WPA3-Enterprise | Many home routers and APs do not support it, so check first |
| Upstream RADIUS server | It must accept RadSec connections. Section 3.1 of the Quick Setup guide lists what to ask its operator |

**This document does not cover building the upstream server.** Use the service
you subscribe to, or a server that you have set up separately.

## 3. Create the OpenWrt image

The OpenWrt [Firmware Selector](https://firmware-selector.openwrt.org/) builds
an image with the initial settings included. It runs on the web site; you need
no development tools on your computer.

1. Type "Raspberry Pi 4" as the model and choose **Raspberry Pi 4B/400/CM4
   (64bit)**.
2. Choose the latest 25.12 version.
3. Open **Customize installed packages and/or first boot script**.
4. Leave the list of packages as it is. If you want LuCI in another language,
   add its package **at the end** of the list, separated by a space (for
   example `luci-i18n-base-de` for German). This app itself is available in
   English and Japanese.
5. Paste the following into **Script to run on first boot (uci-defaults)**:

   ```sh
   uci set network.lan.proto='dhcp'
   uci -q delete network.lan.ipaddr
   uci -q delete network.lan.netmask
   uci -q delete network.lan.ip6assign

   uci set dhcp.lan.ignore='1'
   uci set dhcp.lan.dhcpv6='disabled'
   uci set dhcp.lan.ra='disabled'

   uci set system.@system[0].hostname='radsecproxy'
   uci commit

   exit 0
   ```

6. Click **REQUEST BUILD** and wait a few minutes.
7. Under **Custom Downloads**, download **FACTORY (SQUASHFS)**. The
   **SYSUPGRADE** files are for updating a running OpenWrt.

**What the script does**

| Part | Purpose |
|---|---|
| The four `network.lan` lines | Get an IP address from your home router. By default, OpenWrt uses the fixed address `192.168.1.1`, which may already be in use in your home |
| The three `dhcp.lan` lines | Do not hand out IP addresses and other settings to the devices on your LAN. **This keeps your home network working** |
| `hostname` | Name of the device. You can choose another one (letters, digits and hyphens) |

> The script is sent to the build server of OpenWrt. Do not put passwords or
> private keys in it.

## 4. Write the card and start

1. Check that the downloaded file is not damaged. The SHA256 value shown by the
   Firmware Selector must be the same as the result of this command:

   | Computer | Command |
   |---|---|
   | Windows (PowerShell) | `Get-FileHash <file name>` |
   | macOS | `shasum -a 256 <file name>` |
   | Linux | `sha256sum <file name>` |

2. Write the file to the microSD card, for example with
   [Raspberry Pi Imager](https://www.raspberrypi.com/software/).
   - As the operating system, choose the option to use a custom image, and
     select the downloaded `.img.gz` file. You do not need to unpack it.
   - Make sure that the selected storage is the microSD card.
   - **Do not use** the OS customisation (user name, Wi-Fi and so on). It is
     for Raspberry Pi OS.
3. Insert the card into the Raspberry Pi, connect it to your home router with
   the LAN cable, and turn on the power.
4. Wait one or two minutes, then open the list of connected devices in the
   admin page of your home router. Find `radsecproxy` (the name set by the
   script) and note its IP address.

The rest of this document calls this address `<device address>`.

## 5. First settings

### 5.1 Set the root password

**Do this as soon as the device has started.** It has no password at first, so
anyone on the same LAN can control it.

1. Open `http://<device address>/` in the browser of your computer.
2. Log in with the user name `root` and an empty password.
3. Under **System → Administration → Router Password**, set a password that is
   hard to guess, and save it.

### 5.2 Keep the IP addresses fixed

The AP needs the IP address of this device as its RADIUS server, and this
device needs the IP address of the AP. If one of them changes, authentication
stops working.

In the admin page of your home router, **always assign the same IP address to
the Raspberry Pi and to the AP**. Depending on the router, this is called
"DHCP reservation", "address reservation" or "static DHCP".

If this changes an address, restart that device and note the new address.

### 5.3 Check the clock

Check **Local Time** under **Status → Overview**. By default it is shown in
UTC, so it can differ from the time where you live by the time difference; that
is fine. To show your local time, set the **Timezone** under **System →
System**.

The Raspberry Pi 4 does not keep the time while it is powered off. It sets its
clock over the Internet each time it starts. If the clock is far off,
certificates look "expired" or "not yet valid".

## 6. Install the app

Follow **Installation** in the [README](../../README.md). Use
`<device address>` where it says `<router address>`.

- At the first connection you are asked whether you trust the device. Type
  `yes`.
- When you are asked for a password, enter the one from 5.1. Nothing is shown
  while you type.
- radsecproxy and the other packages it needs are installed automatically.

Then reload LuCI in the browser. If **Services → RadSec Proxy** appears, the
installation worked.

At this point, **Overview** says "Stopped because of an error". This is
expected, because nothing is configured yet.

## 7. Configure RADIUS

Continue with the [Quick Setup guide](quick-setup-guide.md) from section 3. In
this setup, use these values:

| In the guide | In this setup |
|---|---|
| 4.1 Certificates | Way 2 (create the key and the CSR on the device) is recommended |
| 4.2 Access points, **Addresses** | **The IP address of the AP itself**, as fixed in 5.2 |
| 4.2 Access points, **Shared secret** | Click **Generate**, and keep the value until you have entered it on the AP |
| 4.3 RADIUS server | `<device address>` (the IP address of the Raspberry Pi, not of your home router) |

**Common mistakes**

- **Address of the AP:** even if you manage your APs with an application or a
  controller, it is usually the AP itself that sends RADIUS. Enter the address
  of the AP, not of the controller.
- **"Connected", but authentication fails:** "Connected" only describes the
  connection to the upstream server. If the address of the AP or the shared
  secret is wrong, a warning appears under **Connections and log** on
  **Overview**.
- **Signing the CSR with your own CA:** include client authentication
  (`clientAuth`) in the extended key usage (EKU) of the certificate.

## 8. Keep using it

- **Turning it off:** pulling the plug while the device is running can damage
  the contents of the card. Log in over SSH, run `poweroff`, wait about 30
  seconds, and then disconnect the power.
- **Restarting:** use **System → Reboot**. The settings and certificates stay,
  and radsecproxy starts automatically.
- **Updating OpenWrt:** new versions contain security fixes. This app is not an
  official OpenWrt package, so update images do not include it. **System →
  Attended Sysupgrade** may fail for this reason; use these steps instead:
  1. Under **System → Backup / Flash Firmware**, click **Generate archive** to
     save a backup of the settings on your computer. The backup contains the
     private key and the shared secrets, so do not give it to anyone.
  2. Build the new version as in section 3, and download **SYSUPGRADE
     (SQUASHFS)**.
  3. Under **System → Backup / Flash Firmware**, click **Flash image...** and
     select that file. In the confirmation, leave **Keep settings and retain
     the current configuration** on.
  4. Install the app again as in section 6. The settings and certificates are
     still there.
- **When you no longer need it:** the private key and the shared secrets are
  still on the card. Erase the card before you give it away or dispose of it.
  If necessary, also ask the upstream operator to revoke the certificate.

## 9. Troubleshooting

| Problem | What to check |
|---|---|
| The device is not in the list of your router | Check the LAN cable and whether the card was written correctly. It may also be listed as `OpenWrt` or without a name |
| It still cannot be found | The script may be missing from the image. **Disconnect the device from your home LAN**, connect it directly to your computer with the LAN cable, and open `http://192.168.1.1/`. If a page appears, build the image again from section 3 |
| The build fails | Check the list of packages for extra characters and typing errors |
| `apk update` fails | Check that the device can reach the Internet, for example under **Network → Diagnostics** |
| SSH shows a warning after you wrote the card again | The identity of the device has changed. Run `ssh-keygen -R <device address>` on your computer |
| Problems with RADIUS or the upstream connection | See section 6 of the [Quick Setup guide](quick-setup-guide.md) |

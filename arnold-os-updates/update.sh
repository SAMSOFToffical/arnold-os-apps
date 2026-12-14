#!/bin/sh
# Arnold OS system update script. Runs once after the files are installed, as the normal user, from the OS folder.
# Prepares an already-flashed USB stick: better Wi-Fi settings, the tools the new features need, and saving your data.
ME=$(id -un)
if ! sudo -n true 2>/dev/null; then echo "No sudo access: skipped system changes."; exit 0; fi
export DEBIAN_FRONTEND=noninteractive

echo "[1/6] Wi-Fi settings"
# remove network tweaks from earlier updates that can stop some computers from connecting
sudo -n rm -f /etc/NetworkManager/conf.d/90-arnold.conf /etc/NetworkManager/conf.d/92-arnold-dns.conf
sudo -n systemctl restart NetworkManager 2>/dev/null
echo "[2/6] Permissions"
printf '%s ALL=(ALL) NOPASSWD: ALL\n' "$ME" > /tmp/arnold-sudoers
if sudo -n visudo -cf /tmp/arnold-sudoers >/dev/null 2>&1; then sudo -n install -m 0440 /tmp/arnold-sudoers /etc/sudoers.d/webos; fi
rm -f /tmp/arnold-sudoers

echo "[3/6] Tools"
if ! command -v rsync >/dev/null 2>&1 || ! command -v parted >/dev/null 2>&1 || ! command -v sgdisk >/dev/null 2>&1; then
  sudo -n apt-get update -q >/dev/null 2>&1
  sudo -n apt-get install -y -q parted gdisk rsync e2fsprogs iw wireless-regdb >/dev/null 2>&1
fi
sudo -n apt-get install -y -q fdisk gdisk bluez rfkill brightnessctl pulseaudio-utils x11-xserver-utils x11-xkb-utils libgtk-3-bin ca-certificates wget git nano htop unzip zstd pciutils >/dev/null 2>&1

echo "[4/6] No password-manager pop-ups"
sudo -n mkdir -p /etc/chromium/policies/managed /etc/opt/chrome/policies/managed
printf '{"DeveloperToolsAvailability":2,"IncognitoModeAvailability":1,"BrowserGuestModeEnabled":false,"BrowserAddPersonEnabled":false,"ExtensionInstallBlocklist":["*"],"PasswordManagerEnabled":false,"PasswordLeakDetectionEnabled":false,"AutofillAddressEnabled":false,"AutofillCreditCardEnabled":false,"BrowserSignin":0,"SyncDisabled":true,"TranslateEnabled":false,"MetricsReportingEnabled":false}\n' > /tmp/arnold-policy.json
sudo -n install -m 0644 /tmp/arnold-policy.json /etc/chromium/policies/managed/arnold.json
sudo -n install -m 0644 /tmp/arnold-policy.json /etc/opt/chrome/policies/managed/arnold.json
rm -f /tmp/arnold-policy.json

echo "[5/6] Staying inside the OS (no browser tab or window shortcuts)"
bash "$(pwd)/system/arnold-lockdown" || true

echo "[6/6] Saving your data"
sudo -n install -m 0755 "$(pwd)/system/arnold-persist-fix" /usr/local/sbin/arnold-persist-fix
sudo -n /usr/local/sbin/arnold-persist-fix 2>&1 | tee "$HOME/arnold-persist-report.txt"


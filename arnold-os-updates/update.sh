#!/bin/sh
# Arnold OS system update script. Runs once after the files are installed, as the normal user, from the OS folder.
# Prepares an already-flashed USB stick: better Wi-Fi settings, the tools the new features need, and saving your data.
ME=$(id -un)
if ! sudo -n true 2>/dev/null; then echo "No sudo access: skipped system changes."; exit 0; fi
export DEBIAN_FRONTEND=noninteractive

echo "[1/4] Wi-Fi settings"
printf '[device]\nwifi.scan-rand-mac-address=no\n\n[connection]\nwifi.cloned-mac-address=permanent\nwifi.powersave=2\n' | sudo -n tee /etc/NetworkManager/conf.d/90-arnold.conf >/dev/null
sudo -n nmcli general reload conf 2>/dev/null || sudo -n systemctl reload NetworkManager 2>/dev/null
command -v iw >/dev/null 2>&1 && sudo -n iw reg set US 2>/dev/null

echo "[2/4] Permissions"
printf '%s ALL=(ALL) NOPASSWD: ALL\n' "$ME" > /tmp/arnold-sudoers
if sudo -n visudo -cf /tmp/arnold-sudoers >/dev/null 2>&1; then sudo -n install -m 0440 /tmp/arnold-sudoers /etc/sudoers.d/webos; fi
rm -f /tmp/arnold-sudoers

echo "[3/4] Tools"
if ! command -v rsync >/dev/null 2>&1 || ! command -v parted >/dev/null 2>&1 || ! command -v sgdisk >/dev/null 2>&1; then
  sudo -n apt-get update -q >/dev/null 2>&1
  sudo -n apt-get install -y -q parted gdisk rsync e2fsprogs iw wireless-regdb >/dev/null 2>&1
fi
sudo -n apt-get install -y -q bluez rfkill brightnessctl pulseaudio-utils x11-xserver-utils x11-xkb-utils libgtk-3-bin ca-certificates wget git nano htop unzip zstd pciutils >/dev/null 2>&1

echo "[4/4] Saving your data"
sudo -n install -m 0755 "$(pwd)/system/arnold-data-setup" /usr/local/sbin/arnold-data-setup
printf '[Unit]\nDescription=Keep Arnold OS data on the USB stick\nAfter=local-fs.target live-config.service\nBefore=getty@tty1.service\n[Service]\nType=oneshot\nRemainAfterExit=yes\nExecStart=/usr/local/sbin/arnold-data-setup boot\n[Install]\nWantedBy=multi-user.target\n' | sudo -n tee /etc/systemd/system/arnold-data.service >/dev/null
sudo -n systemctl daemon-reload
sudo -n systemctl enable arnold-data.service >/dev/null 2>&1
sudo -n /usr/local/sbin/arnold-data-setup create
if blkid -L arnold-data >/dev/null 2>&1; then
  echo "Your data partition is ready. It is used from the next start."
  echo "REBOOT_RECOMMENDED"
else
  echo "Could not make a data partition (the stick needs at least 1 GB of unused space after the ISO). Log: /var/log/arnold-data.log"
fi

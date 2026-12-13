#!/usr/bin/env bash
# build_iso.sh - builds a bootable Arnold OS live USB image (Debian 12 "bookworm", amd64).
# Run inside Debian on WSL2:   sudo ./build_iso.sh
# Needs: this script next to the android12-web-os folder, internet access, ~10 GB free disk.
# Result: ./live-image-amd64.hybrid.iso  (flash with Rufus in "DD Image" mode)
set -euo pipefail

HERE="${HERE:-$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)}"
SRC="${SRC:-$HERE/android12-web-os}"
# Build on the Linux filesystem: WSL's /mnt/c mounts break debootstrap (no device nodes, wrong permissions).
WORK="${WORK:-/var/tmp/arnold-os-build}"
PORT=8000

if [ "$(id -u)" -ne 0 ]; then exec sudo -E bash "$0" "$@"; fi
[ -f "$SRC/server.py" ] || { echo "Cannot find $SRC/server.py. Put android12-web-os next to this script."; exit 1; }
# The port the OS really uses: server.py defaults to 8000 and start.bat passes no --port.
grep -q 'default=8000' "$SRC/server.py" || { echo "server.py no longer defaults to port 8000; edit PORT in this script."; exit 1; }

echo "==> Installing build tools"
export DEBIAN_FRONTEND=noninteractive
apt-get update
apt-get install -y live-build debootstrap squashfs-tools xorriso mtools dosfstools cpio rsync \
  isolinux syslinux syslinux-common syslinux-utils grub-pc-bin grub-efi-amd64-bin grub-common

echo "==> Cleaning previous build"
if [ -d "$WORK" ]; then (cd "$WORK" && lb clean --purge >/dev/null 2>&1 || true); fi
rm -rf "$WORK" "$HERE/live-image-amd64.hybrid.iso"
mkdir -p "$WORK"
cd "$WORK"

echo "==> Configuring live-build"
lb config \
  --distribution bookworm \
  --architectures amd64 \
  --archive-areas "main contrib non-free-firmware" \
  --binary-images iso-hybrid \
  --bootloaders "syslinux,grub-efi" \
  --debian-installer none \
  --memtest none \
  --iso-volume "ARNOLD_OS" \
  --iso-application "Arnold OS" \
  --bootappend-live "boot=live components quiet loglevel=3 hostname=arnold username=user locales=en_US.UTF-8 keyboard-layouts=us persistence persistence-label=persistence"

# ---- packages (the list you asked for, plus what they need to actually run) ----
mkdir -p config/package-lists
cat > config/package-lists/arnold.list.chroot <<'EOF'
python3
xorg
openbox
chromium
network-manager
pipewire
pipewire-pulse
wireplumber
firmware-linux-free
curl
# needed for the above to work: X start script, sudo rules, desktop bus, Wi-Fi encryption
xinit
sudo
dbus-x11
wpasupplicant
# real settings: Bluetooth, rfkill, brightness, volume tools, display/keyboard tools, GUI app launcher
bluez
rfkill
brightnessctl
pulseaudio-utils
x11-xserver-utils
x11-xkb-utils
libgtk-3-bin
# real terminal: installing software (apt, curl installers such as ollama), editing, git
ca-certificates
wget
git
nano
htop
unzip
zstd
pciutils
file
# saving your data on the USB stick
parted
gdisk
e2fsprogs
util-linux
EOF
# Real Wi-Fi/graphics chips usually need these non-free firmware blobs. Set EXTRA_FIRMWARE=0 to leave them out.
if [ "${EXTRA_FIRMWARE:-1}" = "1" ]; then
  cat >> config/package-lists/arnold.list.chroot <<'EOF'
firmware-iwlwifi
firmware-realtek
firmware-atheros
firmware-misc-nonfree
firmware-amd-graphics
EOF
fi

# ---- the project ----
mkdir -p config/includes.chroot/opt
rsync -a --delete --exclude '__pycache__' --exclude '.git' "$SRC/" config/includes.chroot/opt/android12-web-os/

# ---- auto start: login on tty1 -> X -> server -> Chromium kiosk ----
mkdir -p config/includes.chroot/etc/skel/.config/openbox config/includes.chroot/etc/X11/xorg.conf.d config/includes.chroot/etc/sudoers.d

cat > config/includes.chroot/etc/skel/.profile <<'EOF'
# Start the graphical session automatically on the first console (live-config logs in as "user").
if [ -z "${DISPLAY:-}" ] && [ "$(tty)" = "/dev/tty1" ]; then
  exec startx -- -nocursor vt1
fi
EOF

cat > config/includes.chroot/etc/skel/.xinitrc <<EOF
#!/bin/sh
xset s off
xset s noblank
xset -dpms
# Arnold OS server, with the hardware (power / Wi-Fi) endpoints turned on
python3 /opt/android12-web-os/server.py --system --no-browser --port $PORT >/tmp/arnold-server.log 2>&1 &
# wait until it answers
until curl -fs -o /dev/null http://localhost:$PORT/; do sleep 0.3; done
exec openbox-session
EOF

cat > config/includes.chroot/etc/skel/.config/openbox/autostart <<EOF
# Chromium kiosk. If it is closed, start it again so the screen is never empty.
(
  while true; do
    chromium --kiosk --noerrdialogs --disable-infobars --no-first-run \\
      --disable-session-crashed-bubble --autoplay-policy=no-user-gesture-required \\
      --use-fake-ui-for-media-stream --password-store=basic --overscroll-history-navigation=0 \\
      http://localhost:$PORT
    sleep 1
  done
) &
EOF

# touchpads: tap to click, natural scrolling off
cat > config/includes.chroot/etc/X11/xorg.conf.d/40-touchpad.conf <<'EOF'
Section "InputClass"
  Identifier "touchpad tap"
  MatchIsTouchpad "on"
  Driver "libinput"
  Option "Tapping" "on"
  Option "ClickMethod" "clickfinger"
EndSection
EOF

# passwordless power and Wi-Fi for the live user (used by server.py --system)
cat > config/includes.chroot/etc/sudoers.d/webos <<'EOF'
# Arnold OS is a single-user live system: the terminal app needs sudo (apt install, installers) without a password.
user ALL=(ALL) NOPASSWD: ALL
EOF

# ---- persistence: keep files, settings and installed programs on the USB stick ----
mkdir -p config/includes.chroot/usr/local/sbin config/includes.chroot/etc/systemd/system
cat > config/includes.chroot/usr/local/sbin/arnold-persist-setup <<'EOF'
#!/bin/bash
# First boot from a USB stick: turn the unused space after the ISO into a "persistence" partition, then reboot once.
LOG=/var/log/arnold-persist.log
exec >>"$LOG" 2>&1
echo "== $(date)"
mountpoint -q /run/live/medium || { echo "not booted from a stick"; exit 0; }
blkid -L persistence >/dev/null 2>&1 && { echo "persistence partition already exists"; exit 0; }
SRC=$(findmnt -n -o SOURCE /run/live/medium)
DISK=/dev/$(lsblk -no pkname "$SRC" | head -n1)
[ -b "$DISK" ] || { echo "no disk for $SRC"; exit 0; }
[ "$(lsblk -dno TYPE "$DISK")" = "disk" ] || exit 0
TABLE=$(parted -s -m "$DISK" print 2>/dev/null | sed -n 2p | cut -d: -f6)
[ "$TABLE" = "gpt" ] && sgdisk -e "$DISK"
FREE=$(parted -s -m "$DISK" unit MB print free | awk -F: '$5 ~ /^free;?$/{s=$2;sz=$4} END{print s":"sz}')
START=${FREE%%:*}; SIZE=${FREE##*:}; SIZE=${SIZE%MB}
[ -n "$START" ] && [ "${SIZE%.*}" -ge 512 ] 2>/dev/null || { echo "not enough free space ($FREE)"; exit 0; }
BEFORE=$(lsblk -lno NAME "$DISK" | wc -l)
parted -s "$DISK" mkpart persistence ext4 "$START" 100% || { echo "mkpart failed"; exit 0; }
partx -a "$DISK" 2>/dev/null || partprobe "$DISK" 2>/dev/null; udevadm settle; sleep 2
PART=$(lsblk -lnpo NAME "$DISK" | tail -n1)
[ "$(lsblk -lno NAME "$DISK" | wc -l)" -gt "$BEFORE" ] || { echo "new partition not found"; exit 0; }
mkfs.ext4 -F -L persistence "$PART" || exit 0
mkdir -p /mnt/persist && mount "$PART" /mnt/persist || exit 0
echo "/ union" > /mnt/persist/persistence.conf
umount /mnt/persist
echo "created $PART, rebooting once"
systemctl reboot
EOF
chmod +x config/includes.chroot/usr/local/sbin/arnold-persist-setup
cat > config/includes.chroot/etc/systemd/system/arnold-persist.service <<'EOF'
[Unit]
Description=Create the Arnold OS persistence partition on first boot
ConditionPathExists=/run/live/medium
After=local-fs.target
[Service]
Type=oneshot
ExecStart=/usr/local/sbin/arnold-persist-setup
[Install]
WantedBy=multi-user.target
EOF

# ---- hooks ----
mkdir -p config/hooks/normal
cat > config/hooks/normal/9000-arnold.hook.chroot <<'EOF'
#!/bin/sh
set -e
chmod -R a+rX /opt/android12-web-os
chmod 755 /etc/skel/.xinitrc
chmod 0440 /etc/sudoers.d/webos
systemctl enable arnold-persist.service || true
visudo -cf /etc/sudoers.d/webos
EOF
chmod +x config/hooks/normal/9000-arnold.hook.chroot

# 1 second boot menu timeout. Edit live-build's own bootloader templates (this is the supported way),
# and also patch the generated files if they exist. Neither step may stop the build.
mkdir -p config/bootloaders
cp -r /usr/share/live/build/bootloaders/. config/bootloaders/ 2>/dev/null || true
find config/bootloaders -type f \( -name '*.cfg' -o -name '*.txt' \) 2>/dev/null | while read -r f; do
  sed -i -E 's/^([[:space:]]*)timeout[[:space:]]+[0-9]+/\1timeout 10/; s/^([[:space:]]*)set timeout=.*/\1set timeout=1/' "$f" || true
done
cat > config/hooks/normal/9100-boot-timeout.hook.binary <<'EOF2'
#!/bin/sh
# best effort: never fail the build over the boot menu
for f in binary/isolinux/*.cfg; do
  [ -f "$f" ] && sed -i -E 's/^([[:space:]]*)timeout[[:space:]]+[0-9]+/\1timeout 10/' "$f"
done
for f in binary/boot/grub/*.cfg; do
  [ -f "$f" ] && sed -i -E 's/^([[:space:]]*)set timeout=.*/\1set timeout=1/' "$f"
done
exit 0
EOF2
chmod +x config/hooks/normal/9100-boot-timeout.hook.binary

echo "==> Building (this takes 15-40 minutes)"
lb build 2>&1 | tee build.log

ISO="$(ls -1 "$WORK"/*.iso 2>/dev/null | head -n1 || true)"
[ -n "$ISO" ] || { echo "Build failed. See $WORK/build.log"; exit 1; }
cp "$ISO" "$HERE/live-image-amd64.hybrid.iso"
chmod 644 "$HERE/live-image-amd64.hybrid.iso"
echo
echo "Done: $HERE/live-image-amd64.hybrid.iso ($(du -h "$HERE/live-image-amd64.hybrid.iso" | cut -f1))"
echo "Flash it with Rufus: pick the ISO, then choose \"DD Image\" mode when asked."

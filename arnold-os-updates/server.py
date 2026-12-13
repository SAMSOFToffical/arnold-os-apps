#!/usr/bin/env python3
"""Optional local server for Arnold OS. Needs only Python 3.7+.

    python server.py               serve on http://localhost:8000 and open the browser
    python server.py --port 9000   use another port
    python server.py --no-browser  don't open a browser window
    python server.py --lan         also allow other devices on your network
"""
import argparse
import base64
import functools
import hashlib
import json
import os
import re
import shutil
import socket
import sys
import threading
import time
import urllib.error
import urllib.parse
import urllib.request
import webbrowser
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer

ROOT = os.path.dirname(os.path.abspath(__file__))


# Hardware controls, terminal and app launching. Only enabled with --system (the Arnold OS live USB does this).
SYSTEM = False


def run(cmd, timeout=30, cwd=None):
    import subprocess
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, cwd=cwd)
        return r.returncode == 0, (r.stdout or r.stderr).strip()
    except (OSError, subprocess.SubprocessError) as e:
        return False, str(e)


def wifi_list():
    ok, out = nm(["-t", "-f", "IN-USE,SSID,SIGNAL,SECURITY", "dev", "wifi", "list", "--rescan", "auto"])
    if not ok:
        return None
    seen, nets = set(), []
    for line in out.splitlines():
        parts = line.replace("\\:", "\x00").split(":")
        if len(parts) < 4 or not parts[1] or parts[1] in seen:
            continue
        seen.add(parts[1])
        nets.append({"ssid": parts[1].replace("\x00", ":"), "signal": int(parts[2] or 0),
                     "secure": bool(parts[3].strip()), "active": parts[0] == "*"})
    return sorted(nets, key=lambda n: -n["signal"])



def nm(args, timeout=30):
    """nmcli as the normal user first (live users are in the netdev group), then through sudo if that is refused."""
    ok, out = run(["nmcli"] + args, timeout)
    if not ok and re.search(r"not authori|insufficient|permission|denied|polkit", out, re.I):
        ok, out = run(["sudo", "-n", "nmcli"] + args, timeout)
    return ok, out


def rf(args):
    ok, out = run(["rfkill"] + args)
    return ok or run(["sudo", "-n", "rfkill"] + args)[0]


def wifi_profiles():
    ok, out = nm(["-t", "-f", "NAME,UUID,TYPE,TIMESTAMP", "con", "show"])
    rows = []
    for line in out.splitlines() if ok else []:
        parts = line.replace("\\:", "\x00").split(":")
        if len(parts) >= 3 and parts[2].endswith("wireless"):
            rows.append({"name": parts[0].replace("\x00", ":"), "uuid": parts[1], "ts": int(parts[3] or 0) if len(parts) > 3 and parts[3].isdigit() else 0})
    return sorted(rows, key=lambda r: -r["ts"])


def wifi_forget(ssid):
    n = 0
    for p in wifi_profiles():
        if p["name"] == ssid or p["name"].startswith(ssid + " "):
            n += nm(["con", "delete", "uuid", p["uuid"]])[0]
    return n


def wifi_connect(ssid, password):
    """Connect, and when NetworkManager says 'activation failed' retry with other settings that cover the usual causes
    (stale saved profile, random MAC address, power saving, WPA3/PMF mismatch)."""
    import time as _t
    nm(["radio", "wifi", "on"])
    rf(["unblock", "wifi"])
    nm(["dev", "wifi", "rescan"])
    _t.sleep(2)
    wifi_forget(ssid)
    last = ""
    base = ["con", "add", "type", "wifi", "ifname", "*", "con-name", ssid, "ssid", ssid,
            "802-11-wireless.cloned-mac-address", "permanent", "802-11-wireless.powersave", "2"]
    attempts = [["dev", "wifi", "connect", ssid] + (["password", password] if password else [])]
    if password:
        sec = ["wifi-sec.key-mgmt", "wpa-psk", "wifi-sec.psk", password, "wifi-sec.psk-flags", "0"]
        attempts += [base + sec, base + sec + ["wifi-sec.pmf", "1", "wifi-sec.proto", "rsn"], base + sec + ["wifi-sec.pmf", "1", "wifi-sec.proto", "wpa"]]
    else:
        attempts += [base]
    for i, cmd in enumerate(attempts):
        if i:
            wifi_forget(ssid)
            ok, out = nm(cmd)
            if ok:
                ok, out = nm(["con", "up", "id", ssid], 50)
        else:
            ok, out = nm(cmd, 50)
        if ok:
            nm(["con", "modify", "id", ssid, "connection.autoconnect", "yes", "connection.autoconnect-retries", "0"])
            if password:   # make sure the password is saved in the system profile (not held by a login agent)
                nm(["con", "modify", "id", ssid, "wifi-sec.psk-flags", "0", "wifi-sec.psk", password])
            run(["sync"])
            return True, ""
        last = out or last
        _t.sleep(2)
    wifi_forget(ssid)
    return False, last or "Could not connect"


def wifi_diag():
    parts = []
    for title, cmd in (("Devices", ["nmcli", "dev", "status"]), ("Radios", ["nmcli", "radio"]), ("rfkill", ["rfkill", "list"]), ("Regulatory domain", ["iw", "reg", "get"]),
                       ("IP", ["ip", "-br", "addr"]), ("NetworkManager log", ["journalctl", "-b", "-u", "NetworkManager", "-n", "25", "--no-pager"]),
                       ("wpa_supplicant log", ["journalctl", "-b", "-u", "wpa_supplicant", "-n", "15", "--no-pager"])):
        ok, out = run(cmd, 10)
        if not ok and cmd[0] == "journalctl":
            ok, out = run(["sudo", "-n"] + cmd, 10)
        parts.append("== %s ==\n%s" % (title, out if out else "(no output)"))
    return "\n\n".join(parts)


def wifi_watchdog():
    """If Wi-Fi is on but not connected, bring the most recently used saved network back up."""
    import time as _t
    while True:
        _t.sleep(40)
        try:
            ok, out = nm(["-t", "-f", "TYPE,STATE", "dev"])
            if not ok or not any(l.startswith("wifi:") for l in out.splitlines()) or any(l.startswith("wifi:connect") for l in out.splitlines()):
                continue
            ok, radio = nm(["radio", "wifi"])
            if radio.strip() != "enabled":
                continue
            for p in wifi_profiles()[:1]:
                nm(["con", "up", "uuid", p["uuid"]], 40)
        except Exception:
            pass


# ---------------------------------------------------------------- saving your data
HOME = os.path.expanduser("~")
SNAP_DIRS = ["/run/arnold-data/snapshot", os.path.join(HOME, ".arnold-data")]
SNAP_LOCK = threading.Lock()
PROGRESS = {"stage": "", "done": 0, "total": 0}


def snap_dirs():
    out = []
    for d in SNAP_DIRS:
        parent = os.path.dirname(d)
        if os.path.isdir(d) or os.path.isdir(parent):
            out.append(d)
    return out


def snap_write(data):
    saved = []
    with SNAP_LOCK:
        for d in snap_dirs():
            try:
                os.makedirs(d, mode=0o700, exist_ok=True)
                cur, tmp, prev = (os.path.join(d, n) for n in ("snapshot.json", "snapshot.tmp", "snapshot.prev.json"))
                with open(tmp, "wb") as f:
                    f.write(data)
                    f.flush()
                    os.fsync(f.fileno())
                if os.path.isfile(cur):
                    os.replace(cur, prev)
                os.replace(tmp, cur)
                saved.append(d)
            except OSError:
                continue
    return saved


def mirror_files(data):
    """Write the user's files from the snapshot as ordinary files, so they exist on the real disk too (~/Arnold-files)."""
    try:
        base = os.path.join(HOME, "Arnold-files")
        tmp, old = base + ".new", base + ".old"
        shutil.rmtree(tmp, ignore_errors=True)
        total = 0
        for n in data.get("files", []):
            path = n.get("path", "")
            if n.get("type") != "file" or not path.startswith("/") or path.startswith(("/data/apps", "/data/cache", "/data/trash")):
                continue
            parts = [p for p in path.split("/") if p]
            if not parts or any(p in (".", "..") or "\\" in p or "\0" in p for p in parts):
                continue
            raw = n.get("data", "")
            if raw.startswith("data:") and "," in raw:
                head, _, body = raw.partition(",")
                blob = base64.b64decode(body) if ";base64" in head else urllib.parse.unquote_to_bytes(body)
            else:
                blob = raw.encode()
            total += len(blob)
            if total > 500 << 20:
                break
            dest = os.path.join(tmp, *parts)
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            with open(dest, "wb") as f:
                f.write(blob)
        shutil.rmtree(old, ignore_errors=True)
        if os.path.isdir(base):
            os.replace(base, old)
        os.replace(tmp, base)
        shutil.rmtree(old, ignore_errors=True)
    except Exception:
        pass


def snap_newest():
    best = None
    for d in snap_dirs():
        for name in ("snapshot.json", "snapshot.prev.json"):
            p = os.path.join(d, name)
            if os.path.isfile(p) and (best is None or os.path.getmtime(p) > best[0]):
                best = (os.path.getmtime(p), p)
    return best


def persist_status():
    live = os.path.ismount("/run/live/medium")
    try:
        active = os.path.isdir("/run/live/persistence") and bool(os.listdir("/run/live/persistence"))
    except OSError:
        active = False
    store = os.path.ismount("/run/arnold-data")
    bound = os.path.ismount(HOME)
    how = "full" if active else ("partition" if (store and bound) else "none")
    cmdline = read_file("/proc/cmdline")
    created = bool(run(["blkid", "-L", "persistence"])[1]) or bool(run(["blkid", "-L", "arnold-data"])[1])
    snap = snap_newest()
    report = []
    report.append("boot option persistence: " + ("yes" if " persistence" in " " + cmdline else "NO"))
    report.append("persistence active now: " + ("yes" if active else "no") + "; partition exists: " + ("yes" if created else "no"))
    report.append(run(["lsblk", "-o", "NAME,SIZE,FSTYPE,LABEL,MOUNTPOINT"])[1][:900])
    for log in ("/var/log/arnold-persist.log", "/var/log/arnold-data.log"):
        tail = read_file(log).splitlines()[-8:]
        if tail:
            report.append("-- " + log + " --\n" + "\n".join(tail))
    return {"live": live, "persistent": (not live) or active or (store and bound), "how": how, "created": created,
            "option": " persistence" in " " + cmdline,
            "snapshot": {"at": snap[0], "path": snap[1], "size": os.path.getsize(snap[1])} if snap else None, "log": "\n".join(report)}


def persist_setup():
    script = os.path.join(ROOT, "system", "arnold-persist-fix")
    if not os.path.isfile(script):
        return False, "system/arnold-persist-fix is missing. Install the latest system update first."
    ok, out = run(["sudo", "-n", "install", "-m", "0755", script, "/usr/local/sbin/arnold-persist-fix"])
    if not ok:
        return False, "Could not use sudo: " + out
    ok, out = run(["sudo", "-n", "/usr/local/sbin/arnold-persist-fix"], 300)
    if "REBOOT_RECOMMENDED" in out or "ACTIVE" in out:
        return True, out.replace("REBOOT_RECOMMENDED", "").strip()[-400:]
    return False, out.strip()[-500:] or "Could not set up saving."


# ---------------------------------------------------------------- GitHub OTA updates
REPO = "SAMSOFToffical/arnold-os-apps"
UPDATE_DIR = "arnold-os-updates"
GITHUB_API = os.environ.get("ARNOLD_GITHUB_API", "https://api.github.com")   # overridable for tests
RAW_BASE = os.environ.get("ARNOLD_RAW_BASE", "https://raw.githubusercontent.com")
RAW_HOSTS = {"raw.githubusercontent.com"} | ({os.environ["ARNOLD_RAW_HOST"]} if os.environ.get("ARNOLD_RAW_HOST") else set())
SCRIPTS = ("update.py", "update.sh")
STATE_FILE = os.path.join(ROOT, ".update-state.json")
MAX_FILES, MAX_BYTES = 400, 25 * 1024 * 1024


def http_get(url, accept="application/vnd.github+json", limit=MAX_BYTES):
    req = urllib.request.Request(url, headers={"User-Agent": "ArnoldOS-Updater", "Accept": accept})
    last = None
    for attempt in range(3):          # a Wi-Fi hiccup or a slow DNS lookup often clears within seconds
        try:
            with urllib.request.urlopen(req, timeout=25) as r:
                data = r.read(limit + 1)
            break
        except urllib.error.HTTPError:
            raise
        except (urllib.error.URLError, OSError) as e:
            last = e
            time.sleep(2)
    else:
        raise ValueError("No internet connection (%s). Check Wi-Fi in Settings, Network, then try again. If Wi-Fi is connected, DNS may be failing: run  nmcli dev show | grep DNS  in the Terminal." % str(getattr(last, "reason", last))[:80])
    if len(data) > limit:
        raise ValueError("file too large")
    return data


def git_sha(data):
    return hashlib.sha1(b"blob %d\0" % len(data) + data).hexdigest()


def safe_rel(rel):
    """A path inside the OS folder, or None."""
    if not rel or "\\" in rel or "\0" in rel or rel.startswith("/") or re.match(r"^[A-Za-z]:", rel):
        return None
    parts = rel.split("/")
    if any(p in ("", ".", "..") for p in parts) or parts[0] in (".git", ".update-backup", ".update-tmp"):
        return None
    full = os.path.realpath(os.path.join(ROOT, *parts))
    return rel if full.startswith(os.path.realpath(ROOT) + os.sep) else None


_LISTING = {"at": 0, "files": None}


def rate_limit_message(e):
    reset = e.headers.get("X-RateLimit-Reset") if getattr(e, "headers", None) else None
    when = time.strftime("%H:%M", time.localtime(int(reset))) if reset and reset.isdigit() else "in a while"
    return "GitHub allows only 60 requests an hour per network and this one is used up. Try again at %s." % when


def remote_listing(force=False):
    """Every file under the updates folder: [{rel, sha, url, size}]. One API request (the whole repository tree), cached for 5 minutes."""
    if not force and _LISTING["files"] is not None and time.time() - _LISTING["at"] < 300:
        return _LISTING["files"]
    from urllib.parse import quote
    try:
        data = json.loads(http_get("%s/repos/%s/git/trees/HEAD?recursive=1" % (GITHUB_API, REPO)))
    except urllib.error.HTTPError as e:
        if e.code in (403, 429):
            raise ValueError(rate_limit_message(e))
        if e.code == 404:
            raise ValueError("The updates repository was not found.")
        raise
    if data.get("truncated"):
        raise ValueError("The repository is too large to list in one request.")
    prefix = UPDATE_DIR + "/"
    out = []
    for it in data.get("tree", []):
        if it.get("type") == "blob" and it["path"].startswith(prefix):
            out.append({"rel": it["path"][len(prefix):], "sha": it["sha"], "size": it.get("size", 0),
                        "url": "%s/%s/HEAD/%s" % (RAW_BASE, REPO, quote(it["path"]))})
    if len(out) > MAX_FILES:
        raise ValueError("too many files")
    _LISTING.update(at=time.time(), files=out)
    return out


VERSION_FILE = os.path.join(ROOT, ".arnold-version.json")


def version_info():
    """Release name from the VERSION file, plus a build counter and revision id that change with every installed update."""
    info = {"base": "", "build": 0, "rev": "", "at": 0}
    try:
        with open(os.path.join(ROOT, "VERSION")) as f:
            info["base"] = f.read().strip()[:20]
    except OSError:
        pass
    try:
        with open(VERSION_FILE) as f:
            d = json.load(f)
        info.update(build=int(d.get("build", 0)), rev=str(d.get("rev", ""))[:12], at=int(d.get("at", 0)))
    except (OSError, ValueError):
        pass
    return info


def bump_version(state):
    info = version_info()
    rev = hashlib.sha1(json.dumps(sorted(state.items())).encode()).hexdigest()[:7]
    with open(VERSION_FILE, "w") as f:
        json.dump({"build": info["build"] + 1, "rev": rev, "at": int(time.time())}, f)


def factory_reset_server():
    """Delete the saved backup copies and mirrored files, so the next start really is a fresh system."""
    removed = []
    with SNAP_LOCK:
        for d in SNAP_DIRS:
            if os.path.isdir(d):
                shutil.rmtree(d, ignore_errors=True)
                removed.append(d)
    for extra in (os.path.join(HOME, "Arnold-files"), os.path.join(HOME, "Arnold-files.new"), os.path.join(HOME, "Arnold-files.old")):
        if os.path.isdir(extra):
            shutil.rmtree(extra, ignore_errors=True)
            removed.append(extra)
    run(["sync"])
    return removed


def load_state():
    try:
        with open(STATE_FILE) as f:
            return json.load(f)
    except (OSError, ValueError):
        return {}


def check_updates(force=False):
    files = [f for f in remote_listing(force) if f["rel"].lower() != "readme.md"]
    state, changes = load_state(), []
    for f in files:
        rel = f["rel"]
        if safe_rel(rel) is None:
            continue
        if rel in SCRIPTS:
            if state.get(rel) != f["sha"]:
                changes.append({"path": rel, "status": "script", "size": f["size"]})
            continue
        full = os.path.join(ROOT, *rel.split("/"))
        if not os.path.isfile(full):
            changes.append({"path": rel, "status": "new", "size": f["size"]})
            continue
        with open(full, "rb") as fh:
            local = git_sha(fh.read())
        if local != f["sha"] and state.get(rel) != f["sha"]:
            changes.append({"path": rel, "status": "changed", "size": f["size"]})
    return files, changes


def ensure_writable():
    """The ISO installs the OS as root. Give the current user ownership once so updates can replace files."""
    if os.name == "nt":
        return
    bad = [d for d, _, fs in os.walk(ROOT) for n in fs + [""] if not os.access(os.path.join(d, n) if n else d, os.W_OK)][:1]
    if bad:
        run(["sudo", "-n", "chown", "-R", "%d:%d" % (os.getuid(), os.getgid()), ROOT], 120)
        if not os.access(ROOT, os.W_OK):
            raise ValueError("The OS folder is not writable. Run once in the terminal: sudo chown -R $USER:$USER " + ROOT)


def install_updates():
    ensure_writable()
    files, changes = check_updates()
    want = {c["path"] for c in changes}
    stage = os.path.join(ROOT, ".update-tmp")
    shutil.rmtree(stage, ignore_errors=True)
    os.makedirs(stage)
    try:
        got = {}
        PROGRESS.update(stage="Downloading", done=0, total=len(want))
        for f in files:
            if f["rel"] not in want:
                continue
            u = f["url"] or ""
            host = re.match(r"^https?://([^/:]+)", u)
            if not host or host.group(1) not in RAW_HOSTS:
                raise ValueError("refusing to download " + f["rel"])
            data = http_get(u)
            if git_sha(data) != f["sha"]:
                raise ValueError("checksum mismatch for " + f["rel"])
            dest = os.path.join(stage, *f["rel"].split("/"))
            os.makedirs(os.path.dirname(dest), exist_ok=True)
            with open(dest, "wb") as fh:
                fh.write(data)
            got[f["rel"]] = f["sha"]
            PROGRESS["done"] += 1
        PROGRESS.update(stage="Installing", done=0, total=len(got))
        # everything downloaded and verified: now replace files, keeping a backup of each
        backup = os.path.join(ROOT, ".update-backup", time.strftime("%Y%m%d-%H%M%S"))
        applied = []
        for rel in got:
            if rel in SCRIPTS:
                continue
            target = os.path.join(ROOT, *rel.split("/"))
            if os.path.isfile(target):
                os.makedirs(os.path.dirname(os.path.join(backup, *rel.split("/"))), exist_ok=True)
                shutil.copy2(target, os.path.join(backup, *rel.split("/")))
            os.makedirs(os.path.dirname(target), exist_ok=True)
            os.replace(os.path.join(stage, *rel.split("/")), target)
            applied.append(rel)
            PROGRESS["done"] += 1
        state = load_state()
        # discard files that an earlier update installed and the repository no longer has
        remote_set = {f["rel"] for f in files}
        for rel in [r for r in state if r not in remote_set and r not in SCRIPTS and safe_rel(r)]:
            old = os.path.join(ROOT, *rel.split("/"))
            if os.path.isfile(old):
                os.makedirs(os.path.dirname(os.path.join(backup, *rel.split("/"))), exist_ok=True)
                shutil.copy2(old, os.path.join(backup, *rel.split("/")))
                os.remove(old)
                applied.append("removed " + rel)
            state.pop(rel, None)
        state.update(got)
        script_out = ""
        PROGRESS.update(stage="Running the update script", done=0, total=0)
        for name in SCRIPTS:
            if name in got:
                path = os.path.join(stage, name)
                cmd = [sys.executable, path] if name.endswith(".py") else (["sh", path] if os.name != "nt" else None)
                if cmd:
                    ok, out = run(cmd, 1200, ROOT)
                    script_out += "%s: %s\n%s\n" % (name, "ok" if ok else "FAILED", out[-1500:])
        with open(STATE_FILE, "w") as fh:
            json.dump(state, fh)
        try:
            bump_version(state)
        except OSError:
            pass
        # keep only the newest backup, so old versions do not pile up
        root_b = os.path.join(ROOT, ".update-backup")
        if os.path.isdir(root_b):
            for old in sorted(os.listdir(root_b))[:-1]:
                shutil.rmtree(os.path.join(root_b, old), ignore_errors=True)
        run(["sync"])
        return {"ok": True, "updated": applied, "script": script_out.strip()}
    finally:
        shutil.rmtree(stage, ignore_errors=True)


def restart_soon(server):
    def go():
        time.sleep(0.8)
        server.server_close()
        argv = [sys.executable] + sys.argv
        for flag in ("--no-browser", "--strict-port"):
            if flag not in argv:
                argv.append(flag)
        import subprocess
        subprocess.Popen(argv, cwd=ROOT, close_fds=True, start_new_session=os.name != "nt")
        os._exit(0)
    threading.Thread(target=go, daemon=True).start()


# ---------------------------------------------------------------- real terminal (Linux pty)
TERMS = {}
TERM_LOCK = threading.Lock()


class Term:
    def __init__(self):
        import codecs
        import fcntl
        import pty
        import struct
        import termios
        self.pid, self.fd = pty.fork()
        if self.pid == 0:
            env = dict(os.environ, TERM="dumb", PAGER="cat", GIT_PAGER="cat", SYSTEMD_PAGER="", LANG=os.environ.get("LANG", "C.UTF-8"),
                       PS1=r"\u@\h:\w\$ ")
            home = os.path.expanduser("~")
            os.chdir(home if os.path.isdir(home) else "/")
            os.execvpe("bash", ["bash", "--noediting", "--norc", "-i"], env)
        fcntl.ioctl(self.fd, termios.TIOCSWINSZ, struct.pack("HHHH", 40, 110, 0, 0))
        self.buf, self.base, self.alive = "", 0, True
        self.cond = threading.Condition()
        self.dec = codecs.getincrementaldecoder("utf-8")("replace")
        self.last = time.time()
        threading.Thread(target=self.pump, daemon=True).start()

    def pump(self):
        while True:
            try:
                data = os.read(self.fd, 4096)
            except OSError:
                data = b""
            with self.cond:
                if not data:
                    self.alive = False
                else:
                    self.buf += self.dec.decode(data)
                    if len(self.buf) > 300000:
                        cut = len(self.buf) - 200000
                        self.buf, self.base = self.buf[cut:], self.base + cut
                self.cond.notify_all()
            if not data:
                try:
                    os.waitpid(self.pid, 0)
                except OSError:
                    pass
                return

    def read(self, pos, wait):
        with self.cond:
            if self.base + len(self.buf) <= pos and self.alive:
                self.cond.wait(wait)
            pos = max(pos, self.base)
            text = self.buf[pos - self.base:]
            return {"data": text, "pos": pos + len(text), "alive": self.alive}

    def write(self, text):
        self.last = time.time()
        os.write(self.fd, text.encode())

    def close(self):
        import signal
        try:
            os.kill(self.pid, signal.SIGHUP)
            os.close(self.fd)
        except OSError:
            pass


def reap_terms():
    for k, t in list(TERMS.items()):
        if not t.alive and time.time() - t.last > 60 or time.time() - t.last > 6 * 3600:
            t.close()
            TERMS.pop(k, None)


# ---------------------------------------------------------------- real system settings
X_ENV = dict(os.environ, DISPLAY=os.environ.get("DISPLAY", ":0"))


def xrun(cmd, timeout=10):
    import subprocess
    try:
        r = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout, env=X_ENV)
        return r.returncode == 0, (r.stdout or r.stderr).strip()
    except (OSError, subprocess.SubprocessError) as e:
        return False, str(e)


def read_file(path, default=""):
    try:
        with open(path) as f:
            return f.read().strip()
    except OSError:
        return default


def sys_info():
    info = {}
    ok, out = run(["nmcli", "radio", "wifi"])
    if ok:
        info["wifi"] = out.strip() == "enabled"
        ok2, ssid = run(["nmcli", "-t", "-f", "ACTIVE,SSID", "dev", "wifi"])
        info["ssid"] = next((l.split(":", 1)[1].replace("\\:", ":") for l in ssid.splitlines() if l.startswith("yes:")), "") if ok2 else ""
        okd, devs = run(["nmcli", "-t", "-f", "TYPE,STATE", "dev"])
        info["ethernet"] = bool(okd and any(l.startswith("ethernet:connected") for l in devs.splitlines()))
        if not info["wifi"]:
            info["ssid"] = ""
    ok, out = run(["rfkill", "-J", "list"])
    if ok:
        try:
            devs = [d for blk in json.loads(out).values() for d in blk]
            bt = [d for d in devs if d.get("type") == "bluetooth"]
            if bt:
                info["bluetooth"] = not any(d.get("soft") == "blocked" or d.get("hard") == "blocked" for d in bt)
            info["airplane"] = bool(devs) and all(d.get("soft") == "blocked" for d in devs)
        except ValueError:
            pass
    ok, out = run(["wpctl", "get-volume", "@DEFAULT_AUDIO_SINK@"])
    m = re.search(r"([\d.]+)", out) if ok else None
    if m:
        info["volume"] = round(float(m.group(1)) * 100)
        info["muted"] = "MUTED" in out
    else:
        ok, out = run(["pactl", "get-sink-volume", "@DEFAULT_SINK@"])
        m = re.search(r"(\d+)%", out) if ok else None
        if m:
            info["volume"] = int(m.group(1))
    ok, out = run(["brightnessctl", "-m"])
    if ok and out.count(",") >= 3:
        info["brightness"] = int(out.split(",")[3].rstrip("%") or 0)
    bats = [d for d in os.listdir("/sys/class/power_supply") if d.startswith("BAT")] if os.path.isdir("/sys/class/power_supply") else []
    if bats:
        p = "/sys/class/power_supply/" + bats[0]
        info["battery"] = {"level": int(read_file(p + "/capacity", "0") or 0), "status": read_file(p + "/status")}
    ok, out = run(["timedatectl", "show", "-p", "Timezone", "--value"])
    if ok and out:
        info["timezone"] = out
    ok, out = xrun(["setxkbmap", "-query"])
    m = re.search(r"layout:\s*(\S+)", out) if ok else None
    if m:
        info["keyboard"] = m.group(1)
    ok, out = xrun(["xrandr"])
    if ok:
        scr = {"modes": [], "output": None, "current": None}
        for line in out.splitlines():
            if " connected" in line and scr["output"] is None:
                scr["output"] = line.split()[0]
            elif scr["output"] and re.match(r"^\s+\d+x\d+", line):
                mode = line.split()[0]
                if mode not in scr["modes"]:
                    scr["modes"].append(mode)
                if "*" in line:
                    scr["current"] = mode
        if scr["output"]:
            info["screen"] = scr
    ok, out = xrun(["xset", "q"])
    m = re.search(r"timeout:\s*(\d+)", out) if ok else None
    if m:
        info["screen_timeout"] = int(m.group(1))
    try:
        u = os.uname()
        mem = {k: int(v.split()[0]) for k, v in (l.split(":", 1) for l in read_file("/proc/meminfo").splitlines() if ":" in l)}
        osr = dict(l.split("=", 1) for l in read_file("/etc/os-release").splitlines() if "=" in l)
        du = shutil.disk_usage(os.path.expanduser("~"))
        info["about"] = {"os": osr.get("PRETTY_NAME", "").strip('"'), "kernel": u.release, "machine": u.machine, "host": u.nodename,
                         "cpu": next((l.split(":", 1)[1].strip() for l in read_file("/proc/cpuinfo").splitlines() if l.startswith("model name")), ""),
                         "ram_total": mem.get("MemTotal", 0) * 1024, "ram_free": mem.get("MemAvailable", 0) * 1024,
                         "disk_total": du.total, "disk_free": du.free, "uptime": float(read_file("/proc/uptime", "0").split()[0])}
        ok, ip = run(["hostname", "-I"])
        info["ip"] = ip.split() if ok else []
    except (OSError, ValueError):
        pass
    return info


def sys_set(key, value):
    """Apply one real setting. Returns (ok, message)."""
    if key == "wifi":
        return nm(["radio", "wifi", "on" if value else "off"])
    if key == "airplane":
        a = nm(["radio", "all", "off" if value else "on"])
        b = rf(["block" if value else "unblock", "all"])
        return a[0] or b, a[1]
    if key == "bluetooth":
        ok, msg = rf(["unblock" if value else "block", "bluetooth"]), ""
        if ok and value:
            run(["bluetoothctl", "power", "on"], 8)
        return ok, msg
    if key == "volume":
        v = max(0, min(100, int(value)))
        ok, msg = run(["wpctl", "set-volume", "@DEFAULT_AUDIO_SINK@", "%.2f" % (v / 100)])
        return ok or run(["pactl", "set-sink-volume", "@DEFAULT_SINK@", "%d%%" % v])[0], msg
    if key == "brightness":
        return run(["sudo", "-n", "brightnessctl", "set", "%d%%" % max(5, min(100, int(value)))])
    if key == "timezone":
        ok, zones = run(["timedatectl", "list-timezones"])
        if not ok or value not in zones.splitlines():
            return False, "unknown time zone"
        return run(["sudo", "-n", "timedatectl", "set-timezone", value])
    if key == "keyboard":
        if not re.match(r"^[a-z]{2,10}$", str(value)):
            return False, "bad layout"
        return xrun(["setxkbmap", str(value)])
    if key == "resolution":
        info = sys_info().get("screen")
        if not info or value not in info["modes"]:
            return False, "unsupported resolution"
        return xrun(["xrandr", "--output", info["output"], "--mode", value])
    if key == "screen_timeout":
        s = max(0, min(7200, int(value)))
        xrun(["xset", "s", str(s), str(s)])
        return xrun(["xset", "dpms", str(s), str(s), str(s)] if s else ["xset", "-dpms", "s", "off"])
    return False, "unknown setting"


def timezones():
    ok, out = run(["timedatectl", "list-timezones"])
    return out.splitlines() if ok else []


# ---------------------------------------------------------------- installed GUI apps (.desktop files)
APP_DIRS = ["/usr/share/applications", "/usr/local/share/applications", os.path.expanduser("~/.local/share/applications")]
ICON_DIRS = ["/usr/share/icons", "/usr/share/pixmaps", os.path.expanduser("~/.local/share/icons")]


def desktop_apps():
    apps = {}
    for d in APP_DIRS:
        if not os.path.isdir(d):
            continue
        for name in sorted(os.listdir(d)):
            if not name.endswith(".desktop"):
                continue
            entry, sec = {}, None
            for line in read_file(os.path.join(d, name)).splitlines():
                if line.startswith("["):
                    sec = line.strip()
                elif sec == "[Desktop Entry]" and "=" in line:
                    k, v = line.split("=", 1)
                    entry.setdefault(k.strip(), v.strip())
            if entry.get("Type") != "Application" or entry.get("NoDisplay") == "true" or entry.get("Hidden") == "true" or not entry.get("Exec"):
                continue
            apps[name] = {"file": name, "name": entry.get("Name", name[:-8]), "icon": entry.get("Icon", ""), "terminal": entry.get("Terminal") == "true"}
    return sorted(apps.values(), key=lambda a: a["name"].lower())


def find_icon(name):
    if not re.match(r"^[\w.+\-]{1,100}$", name):
        return None
    best, best_size = None, -1
    for d in ICON_DIRS:
        for root, _, files in os.walk(d):
            for ext in (".png", ".svg", ".xpm"):
                if name + ext in files:
                    m = re.search(r"/(\d+)x\d+/", root + "/")
                    size = int(m.group(1)) if m else (512 if "scalable" in root else 48)
                    if ext == ".xpm":
                        size = -1
                    if size > best_size and size <= 256 or best is None:
                        best, best_size = os.path.join(root, name + ext), size
    return best


def launch_desktop(file):
    import subprocess
    if file not in {a["file"] for a in desktop_apps()} or "/" in file:
        return False, "not an installed app"
    if shutil.which("gtk-launch"):
        cmd = ["gtk-launch", file[:-8]]
    else:
        path = next((os.path.join(d, file) for d in APP_DIRS if os.path.isfile(os.path.join(d, file))), None)
        exec_line = next((l.split("=", 1)[1] for l in read_file(path).splitlines() if l.startswith("Exec=")), "")
        import shlex
        cmd = [t for t in shlex.split(re.sub(r"%[a-zA-Z%]", "", exec_line)) if t]
    try:
        subprocess.Popen(cmd, env=X_ENV, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, start_new_session=True)
        return True, ""
    except (OSError, ValueError) as e:
        return False, str(e)


class Handler(SimpleHTTPRequestHandler):
    server_ref = None

    def reply(self, code, payload):
        body = json.dumps(payload).encode()
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.end_headers()
        self.wfile.write(body)

    def trusted(self):
        # Loopback client, a local Host header and (when present) a local Origin, so other sites cannot call the API.
        host = (self.headers.get("Host") or "").rsplit(":", 1)[0].strip("[]")
        origin = self.headers.get("Origin")
        return (self.client_address[0] in ("127.0.0.1", "::1") and host in ("localhost", "127.0.0.1", "::1")
                and (origin is None or re.sub(r"^\w+://", "", origin).rsplit(":", 1)[0].strip("[]") in ("localhost", "127.0.0.1", "::1")))

    def local_only(self):
        return SYSTEM and self.trusted()

    def body(self, limit=1 << 20):
        n = int(self.headers.get("Content-Length") or 0)
        if n > limit:
            raise ValueError("too big")
        return json.loads(self.rfile.read(n) or b"{}")

    def do_GET(self):
        path, _, query = self.path.partition("?")
        if path == "/api/status":
            return self.reply(200, {"system": self.local_only(), "updates": self.trusted(), "term": self.local_only() and os.name == "posix", "version": version_info()})
        if not path.startswith("/api/"):
            return super().do_GET()
        q = dict(p.split("=", 1) for p in query.split("&") if "=" in p)
        try:
            if path == "/api/update/progress" and self.trusted():
                return self.reply(200, PROGRESS)
            if path == "/api/snapshot" and self.trusted():
                best = snap_newest()
                if not best:
                    return self.reply(200, {"snapshot": None})
                with open(best[1], "rb") as f:
                    raw = f.read()
                self.send_response(200)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(raw)))
                self.end_headers()
                return self.wfile.write(raw)
            if path == "/api/persist/status" and self.trusted():
                return self.reply(200, persist_status())
            if path == "/api/update/check" and self.trusted():
                files, changes = check_updates(q.get("force") == "1")
                return self.reply(200, {"changes": changes, "total": len(files)})
            if not self.local_only():
                return self.reply(403, {"error": "unavailable"})
            if path == "/api/wifi":
                nets = wifi_list()
                return self.reply(200 if nets is not None else 500, {"networks": nets or [], "error": None if nets is not None else "Wi-Fi is not available"})
            if path == "/api/wifi/diag":
                return self.reply(200, {"text": wifi_diag()})
            if path == "/api/wifi/saved":
                return self.reply(200, {"names": [p["name"] for p in wifi_profiles()]})
            if path == "/api/sys/info":
                return self.reply(200, sys_info())
            if path == "/api/sys/timezones":
                return self.reply(200, {"zones": timezones()})
            if path == "/api/desktop-apps":
                return self.reply(200, {"apps": desktop_apps()})
            if path == "/api/icon":
                from urllib.parse import unquote
                icon = find_icon(unquote(q.get("name", "")))
                if not icon:
                    return self.reply(404, {"error": "no icon"})
                with open(icon, "rb") as f:
                    data = f.read(2 << 20)
                self.send_response(200)
                self.send_header("Content-Type", {"png": "image/png", "svg": "image/svg+xml", "xpm": "image/x-xpixmap"}[icon.rsplit(".", 1)[1]])
                self.send_header("Content-Length", str(len(data)))
                self.end_headers()
                return self.wfile.write(data)
            if path == "/api/term/read":
                t = TERMS.get(q.get("id", ""))
                if not t:
                    return self.reply(404, {"error": "no such terminal"})
                return self.reply(200, t.read(int(q.get("pos", "0")), 20))
        except Exception as e:  # network or parse failures are reported to the page
            return self.reply(502, {"error": str(e)[:300]})
        self.reply(404, {"error": "not found"})

    def do_POST(self):
        if not self.path.startswith("/api/") or not self.trusted() or self.headers.get("X-Arnold") != "1":
            return self.reply(403, {"error": "unavailable"})
        path = self.path
        try:
            data = self.body(256 << 20 if path == "/api/snapshot" else 1 << 20)
        except ValueError:
            return self.reply(400, {"error": "bad request"})
        if path == "/api/snapshot":
            raw = json.dumps(data).encode()
            saved = len(snap_write(raw))
            threading.Thread(target=mirror_files, args=(data,), daemon=True).start()
            return self.reply(200, {"ok": True, "saved": saved, "size": len(raw)})
        if path == "/api/factory-reset":
            return self.reply(200, {"ok": True, "removed": factory_reset_server()})
        if path == "/api/update/install":
            try:
                result = install_updates()
            except Exception as e:
                return self.reply(502, {"ok": False, "error": str(e)[:300]})
            self.reply(200, result)
            restart_soon(self.server)
            return
        if not SYSTEM:
            return self.reply(403, {"error": "unavailable"})
        if path == "/api/persist/setup":
            ok, msg = persist_setup()
            return self.reply(200 if ok else 400, {"ok": ok, "message": msg, "error": None if ok else msg})
        if path == "/api/power" and data.get("action") in ("poweroff", "reboot"):
            run(["sync"])
            self.reply(200, {"ok": True})
            run(["sudo", "-n", "systemctl", data["action"]])
            return
        if path == "/api/wifi":
            ssid, password = str(data.get("ssid", "")), str(data.get("password", ""))
            if not ssid or len(ssid) > 64 or len(password) > 128 or ssid.startswith("-"):
                return self.reply(400, {"error": "bad network"})
            if data.get("action") == "forget":
                return self.reply(200, {"ok": True, "removed": wifi_forget(ssid)})
            ok, msg = wifi_connect(ssid, password)
            return self.reply(200 if ok else 400, {"ok": ok, "error": None if ok else msg})
        if path == "/api/sys/set":
            try:
                ok, msg = sys_set(str(data.get("key")), data.get("value"))
            except (ValueError, TypeError) as e:
                ok, msg = False, str(e)
            return self.reply(200 if ok else 400, {"ok": ok, "error": None if ok else (msg or "failed")})
        if path == "/api/launch":
            ok, msg = launch_desktop(str(data.get("file", "")))
            return self.reply(200 if ok else 400, {"ok": ok, "error": msg or None})
        if path.startswith("/api/term/") and os.name == "posix":
            with TERM_LOCK:
                reap_terms()
                if path == "/api/term/open":
                    if len(TERMS) >= 4:
                        return self.reply(429, {"error": "too many terminals open"})
                    tid = base64.urlsafe_b64encode(os.urandom(9)).decode()
                    TERMS[tid] = Term()
                    return self.reply(200, {"id": tid})
            t = TERMS.get(str(data.get("id", "")))
            if not t:
                return self.reply(404, {"error": "no such terminal"})
            if path == "/api/term/write":
                try:
                    t.write(str(data.get("data", ""))[:8192])
                except OSError:
                    return self.reply(410, {"error": "terminal closed"})
                return self.reply(200, {"ok": True})
            if path == "/api/term/close":
                t.close()
                TERMS.pop(str(data.get("id")), None)
                return self.reply(200, {"ok": True})
        self.reply(404, {"error": "not found"})

    # Windows can report wrong types from the registry, so set them here.
    extensions_map = dict(SimpleHTTPRequestHandler.extensions_map, **{
        ".js": "text/javascript", ".css": "text/css", ".json": "application/json",
        ".html": "text/html", ".png": "image/png", ".webmanifest": "application/manifest+json", ".txt": "text/plain; charset=utf-8",
    })

    def end_headers(self):
        self.send_header("Cache-Control", "no-cache")
        super().end_headers()

    def log_message(self, fmt, *args):
        pass


class Server(ThreadingHTTPServer):
    # On Windows address reuse would let two servers share one port.
    allow_reuse_address = os.name != "nt"
    daemon_threads = True


def main():
    parser = argparse.ArgumentParser(description="Serve Arnold OS")
    parser.add_argument("--port", type=int, default=8000)
    parser.add_argument("--no-browser", action="store_true")
    parser.add_argument("--lan", action="store_true")
    parser.add_argument("--strict-port", action="store_true", help="never move to another port (saved data belongs to the port)")
    parser.add_argument("--system", action="store_true", help="enable power and Wi-Fi controls (Arnold OS live USB)")
    args = parser.parse_args()
    global SYSTEM
    SYSTEM = args.system and not args.lan

    handler = functools.partial(Handler, directory=ROOT)
    host = "0.0.0.0" if args.lan else "127.0.0.1"
    server = None
    # Saved data belongs to the address, so wait for the chosen port (a restart or a slow shutdown can hold it for a moment)
    for _ in range(80):
        try:
            server = Server((host, args.port), handler)
            break
        except OSError:
            time.sleep(0.25)
    if server is None and not args.strict_port:
        for port in range(args.port + 1, args.port + 20):
            try:
                server = Server((host, port), handler)
                break
            except OSError:
                continue
    if server is None:
        sys.exit("No free port found. Try: python server.py --port 9000")

    url = "http://localhost:%d/" % server.server_port
    print("Arnold OS is running at " + url)
    if server.server_port != args.port:
        print("Port %d was busy. Saved data belongs to each address, so this one" % args.port)
        print("will not show what you saved on the other port.")
    if args.lan:
        try:
            probe = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
            probe.connect(("10.255.255.255", 1))
            print("Other devices: http://%s:%d/ (the live camera needs localhost or HTTPS)"
                  % (probe.getsockname()[0], server.server_port))
            probe.close()
        except OSError:
            pass
    print("Press Ctrl+C or close this window to stop.")
    if SYSTEM:
        threading.Thread(target=wifi_watchdog, daemon=True).start()

        def keep_synced():            # push cached writes to the disk regularly, so a sudden power-off loses little
            while True:
                time.sleep(30)
                run(["sync"])
        threading.Thread(target=keep_synced, daemon=True).start()
    if not args.no_browser:
        threading.Timer(0.5, webbrowser.open, [url]).start()
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()

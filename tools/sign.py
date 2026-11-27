#!/usr/bin/env python3
"""Build the extension zip (no npm needed) and have Mozilla sign it as an UNLISTED add-on.
usage: tools/sign.py [--credentials FILE]   (AMO_JWT_ISSUER / AMO_JWT_SECRET, same as the codes extension)
Bump "version" in manifest.json before each new signature. The signed .xpi lands in dist/ (git-ignored).
The personal profile is NOT packed: it is imported from the options page and lives in browser.storage.local."""
import argparse, json, os, sys, time, zipfile, urllib.request, urllib.error
ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.expanduser("~/projects/codes-verification/tools"))
import sign as s  # reuse jwt/call/multipart/creds from the codes extension

INCLUDE = ["manifest.json", "src", "assets"]

def build():
    m = json.load(open(os.path.join(ROOT, "manifest.json"), encoding="utf-8"))
    os.makedirs(os.path.join(ROOT, "dist"), exist_ok=True)
    out = os.path.join(ROOT, "dist", f"candidat-{m['version']}.zip")
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        for item in INCLUDE:
            p = os.path.join(ROOT, item)
            files = [p] if os.path.isfile(p) else [os.path.join(d, f) for d, _, fs in os.walk(p) for f in fs]
            for f in sorted(files):
                z.write(f, os.path.relpath(f, ROOT))
    return out, m["version"], m["browser_specific_settings"]["gecko"]["id"]

def main():
    ap = argparse.ArgumentParser(); ap.add_argument("--credentials"); a = ap.parse_args()
    iss, secret = s.creds(a.credentials)
    xpi, version, guid = build()
    print(f"uploading {os.path.basename(xpi)} (version {version}, id {guid}, unlisted)")
    body, ct = s.multipart({"channel": "unlisted"}, "upload", xpi)
    up = s.call("POST", "/addons/upload/", iss, secret, body, ct)
    for _ in range(60):
        if up.get("processed"): break
        time.sleep(5); up = s.call("GET", f"/addons/upload/{up['uuid']}/", iss, secret)
    if not up.get("valid"):
        sys.exit("rejected: " + json.dumps(up.get("validation", {}), ensure_ascii=False)[:2500])
    print("automatic validation passed", json.dumps(up.get("validation", {}).get("warnings", 0)) )
    try:
        urllib.request.urlopen(urllib.request.Request(f"{s.API}/addons/addon/{guid}/", headers={"Authorization": "JWT " + s.jwt(iss, secret)}), timeout=30); exists = True
    except urllib.error.HTTPError as e:
        exists = e.code != 404
    payload = json.dumps({"upload": up["uuid"]} if exists else {"version": {"upload": up["uuid"]}}).encode()
    if exists: v = s.call("POST", f"/addons/addon/{guid}/versions/", iss, secret, payload, "application/json")
    else:
        v = s.call("POST", "/addons/addon/", iss, secret, payload, "application/json")
        v = v.get("latest_unlisted_version") or v.get("current_version")
    vid = v["id"]; print(f"version created (id {vid}), waiting for the signature…")
    for _ in range(120):
        v = s.call("GET", f"/addons/addon/{guid}/versions/{vid}/", iss, secret); f = v.get("file") or {}
        if f.get("status") == "public" and f.get("url"):
            out = os.path.join(ROOT, "dist", f"candidat-{version}-signed.xpi")
            open(out, "wb").write(s.call("GET", f["url"], iss, secret, raw=True)); print("signed:", out); return
        if f.get("status") == "disabled": sys.exit("Mozilla refused this version")
        time.sleep(10)
    sys.exit("still waiting; run again later")
main()

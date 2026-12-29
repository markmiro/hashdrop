#!/usr/bin/env python3
"""Check a HashDrop drop file without HashDrop. Needs only Python 3.

    python3 check-drop.py report-1a2b3c4d.hashdrop.zip

Recomputes the fingerprint from the documents in the zip, as described in
docs/SPEC.md. For the date, unzip root.ots and check it with the standard
OpenTimestamps client:  ots verify -d <fingerprint> root.ots
"""
import hashlib, json, sys, zipfile


def h(tag, *parts):
    m = hashlib.sha256(b"hashdrop/1/" + tag.encode() + b"\0")
    for p in parts:
        m.update(len(p).to_bytes(4, "big") + p)
    return m.digest()


def node(n, docs, path, out):
    if n["t"] == "hidden":
        out.append(("hidden", path))
        return bytes.fromhex(n["hash"])
    salt, name = bytes.fromhex(n["salt"]), n["name"].encode()
    path = path + [n["name"]]
    if n["t"] == "file":
        out.append(("ok" if n["hash"] in docs else "missing", path))
        return h("file", salt, name, n["type"].encode(), n["size"].to_bytes(8, "big"), bytes.fromhex(n["hash"]))
    if n["t"] == "drop":
        out.append(("another drop, " + n["root"], path))
        return h("drop", salt, name, bytes.fromhex(n["root"]))
    return h("folder", salt, name, *[node(c, docs, path, out) for c in n["children"]])


def main(file):
    z = zipfile.ZipFile(file)
    r = json.loads(z.read("receipt.json"))
    docs = {hashlib.sha256(z.read(n)).hexdigest() for n in z.namelist() if n.startswith("files/")}
    out = []
    if "prediction" in r:
        p = r["prediction"]
        root = h("prediction", bytes.fromhex(p["author"]), bytes.fromhex(p["salt"]), p["text"].encode())
    elif "tree" in r:
        root = node(r["tree"], docs, [], out)
    else:
        print("Sealed: this file has a fingerprint but no documents.\nFingerprint", r["root"])
        return 0
    for status, path in out:
        print(f"{status:8} {' / '.join(path)}")
    good = root.hex() == r["root"] and all(s != "missing" for s, _ in out)
    print("Fingerprint", root.hex())
    print("The documents match the fingerprint." if good else "NOT A MATCH. The documents or the list were changed.")
    return 0 if good else 1


if __name__ == "__main__":
    if len(sys.argv) != 2:
        sys.exit(__doc__)
    sys.exit(main(sys.argv[1]))

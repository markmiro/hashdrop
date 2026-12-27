"""Check an unzipped HashDrop drop without HashDrop: python3 check.py <folder>"""
import hashlib, json, pathlib, sys

folder = pathlib.Path(sys.argv[1])
receipt = json.loads((folder / "receipt.json").read_text("utf-8"))
have = {hashlib.sha256(p.read_bytes()).hexdigest() for p in (folder / "files").rglob("*") if p.is_file()}
missing = 0

def H(tag, *parts):
    framed = b"".join(len(p).to_bytes(4, "big") + p for p in parts)
    return hashlib.sha256(b"hashdrop/1/" + tag.encode() + b"\0" + framed).digest()

def check(node, indent=""):
    global missing
    if node["t"] == "hidden":
        print(indent + "(hidden)")
        return bytes.fromhex(node["hash"])
    salt, name = bytes.fromhex(node["salt"]), node["name"].encode()
    if node["t"] == "folder":
        print(indent + repr(node["name"]))
        return H("folder", salt, name, *[check(c, indent + "  ") for c in node["children"]])
    if node["t"] == "drop":
        print(indent + repr(node["name"]), "is another drop:", bytes.fromhex(node["root"]).hex())
        return H("drop", salt, name, bytes.fromhex(node["root"]))
    found = node["hash"] in have
    missing += not found
    print(indent + repr(node["name"]), "matches" if found else "IS MISSING OR CHANGED")
    return H("file", salt, name, node["type"].encode(), node["size"].to_bytes(8, "big"), bytes.fromhex(node["hash"]))

if "prediction" in receipt:
    p = receipt["prediction"]
    print(repr(p["text"]))
    root = H("prediction", bytes.fromhex(p["author"]), bytes.fromhex(p["salt"]), p["text"].encode())
elif "tree" in receipt:
    root = check(receipt["tree"])
else:
    sys.exit("This drop is locked or only a proof, so there are no documents to check.")

same = root.hex() == receipt["root"]
print("\nFingerprint in the receipt:   ", bytes.fromhex(receipt["root"]).hex())
print("Fingerprint worked out again: ", root.hex())
if not same:
    print("THEY DON'T MATCH. This is not the drop that was recorded.")
elif missing:
    print(f"The list of documents is the one that was recorded, but {missing} missing or changed.")
else:
    print("They match.")
sys.exit(0 if same and not missing else 1)

import argparse
import concurrent.futures
import gzip
import hashlib
import io
import json
import os
from pathlib import Path
import re
import subprocess
import tempfile
import zipfile
import zlib


ROOT = Path(__file__).resolve().parent.parent
# Snapshots carry the source files, rules text included, so they are kept where only Praetorium reads them.
BUCKET = "praetorium-catalogue"
OBJECT_WORKERS = 16
MAX_OBJECT_BYTES = 64 * 1024 * 1024


def sha256(file):
    with open(file, "rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def run(*args, check=True):
    return subprocess.run(args, check=check, capture_output=True, text=True)


def validate_release(directory):
    pointer = json.loads((directory / "release.json").read_text())
    for value in [pointer["id"], pointer["archiveSha256"]]:
        if not re.fullmatch(r"[a-f0-9]{64}", value):
            raise ValueError("invalid release hash")
    for file, expected in [("snapshot.zip", pointer["archiveSha256"]), ("manifest.json", pointer["id"])]:
        if sha256(directory / file) != expected:
            raise ValueError(f"{file} checksum does not match")
    manifest = json.loads((directory / "manifest.json").read_text())
    policy = json.loads((directory / "revocations.json").read_text())
    if policy["format"] != "praetorium.catalogue-revocations.v1":
        raise ValueError("invalid revocation policy")
    if pointer["id"] in policy["snapshots"] or set(manifest["sources"]) & set(policy["sources"]):
        raise ValueError("cannot publish revoked catalogue")
    return pointer, manifest


def error_code(error):
    return getattr(error, "response", {}).get("Error", {}).get("Code")


def missing(error):
    return error_code(error) in {"404", "NoSuchKey", "NotFound"}


def r2_client(endpoint):
    import boto3
    from botocore.config import Config

    return boto3.client("s3", endpoint_url=endpoint, config=Config(max_pool_connections=OBJECT_WORKERS))


def content_sha256(stream):
    """The sha256 of what a catalogue object holds, as a client checks it after download."""
    hash = hashlib.sha256()
    size = 0
    while chunk := stream.read(64 * 1024):
        size += len(chunk)
        if size > MAX_OBJECT_BYTES:
            raise ValueError("object exceeds size limit")
        hash.update(chunk)
    return hash.hexdigest()


def gunzipped_sha256(content):
    try:
        with gzip.GzipFile(fileobj=io.BytesIO(content)) as stream:
            return content_sha256(stream)
    except (OSError, EOFError, zlib.error):
        return None


def publish_object(client, bucket, objects, digest):
    if not re.fullmatch(r"[a-f0-9]{64}", digest):
        raise ValueError("invalid object hash")
    file = objects / f"{digest}.gz"
    with gzip.open(file, "rb") as stream:
        if content_sha256(stream) != digest:
            raise ValueError("object checksum does not match")
    key = f"catalogue/objects/{digest}.gz"
    content = file.read_bytes()
    try:
        stored = client.head_object(Bucket=bucket, Key=key)
    except Exception as error:
        if not missing(error):
            raise
        stored = None
    if stored is None:
        try:
            # Conditional, so a publication that stored this object since the check above keeps its bytes.
            client.put_object(Bucket=bucket, Key=key, Body=content, ContentType="application/octet-stream", CacheControl="public, max-age=31536000, immutable", IfNoneMatch="*")
        except Exception as error:
            if error_code(error) != "PreconditionFailed":
                raise
        else:
            if client.get_object(Bucket=bucket, Key=key)["Body"].read() != content:
                raise ValueError(f"stored artifact differs: {key}")
            return
    # A single-part upload's ETag is the MD5 of its bytes.
    elif "-" not in (etag := stored["ETag"].strip('"')) and stored["ContentLength"] == len(content) and etag == hashlib.md5(content).hexdigest():
        return
    # Another compressor can store the same content as other bytes, so the stored object is checked as clients check it.
    stored_content = client.get_object(Bucket=bucket, Key=key)["Body"].read()
    if len(stored_content) > MAX_OBJECT_BYTES or gunzipped_sha256(stored_content) != digest:
        raise ValueError(f"stored artifact differs: {key}")


def holds_snapshot(archive, manifest):
    """Whether a snapshot archive holds this manifest and exactly the objects it names, however it was compressed."""
    expected = {"manifest.json"} | {f"objects/{digest}" for digest in json.loads(manifest)["files"].values()}
    try:
        with zipfile.ZipFile(io.BytesIO(archive)) as stored:
            names = stored.namelist()
            if len(names) != len(expected) or set(names) != expected or stored.read("manifest.json") != manifest:
                return False
            for name in names:
                if name.startswith("objects/"):
                    with stored.open(name) as stream:
                        if content_sha256(stream) != name.removeprefix("objects/"):
                            return False
    except (zipfile.BadZipFile, OSError, EOFError, zlib.error):
        return False
    return True


class Storage:
    def __init__(self, temporary):
        account = os.environ["CLOUDFLARE_ACCOUNT_ID"]
        if not re.fullmatch(r"[a-f0-9]{32}", account):
            raise ValueError("invalid Cloudflare account")
        self.endpoint = f"https://{account}.r2.cloudflarestorage.com"
        self.temporary = temporary

    def s3(self, *args, check=True):
        return run("aws", *args, "--endpoint-url", self.endpoint, check=check)

    def read(self, key):
        stored = self.temporary / hashlib.sha256(key.encode()).hexdigest()
        if self.s3("s3", "cp", f"s3://{BUCKET}/{key}", str(stored), "--only-show-errors", check=False).returncode:
            return None
        content = stored.read_bytes()
        stored.unlink()
        return content

    def immutable(self, file, key, content_type, equivalent=lambda stored: False):
        """Stores the file under a key that never changes, or keeps what an earlier publication stored when it is `equivalent`.

        The put stores only where the key holds nothing, which R2 checks in the write itself, so of two publications of one
        snapshot at once the second keeps the first one's archive and release instead of replacing one of them."""
        upload = self.s3("s3api", "put-object", "--bucket", BUCKET, "--key", key, "--body", str(file), "--content-type", content_type, "--cache-control", "public, max-age=31536000, immutable", "--if-none-match", "*", check=False)
        uploaded = upload.returncode == 0
        if not uploaded and "(PreconditionFailed)" not in upload.stderr:
            upload.check_returncode()
        stored = self.read(key)
        if stored != file.read_bytes() and (uploaded or stored is None or not equivalent(stored)):
            raise ValueError(f"stored artifact differs: {key}")
        return stored

    def mutable(self, content, key):
        file = self.temporary / f"upload-{hashlib.sha256(key.encode()).hexdigest()}"
        file.write_bytes(content)
        self.s3("s3", "cp", str(file), f"s3://{BUCKET}/{key}", "--content-type", "application/json", "--cache-control", "no-store", "--only-show-errors")
        if self.read(key) != content:
            raise ValueError(f"mutable publication differs: {key}")


def publish(directory, objects, client=None):
    pointer, manifest = validate_release(directory)
    snapshot_id = pointer["id"]
    with tempfile.TemporaryDirectory(prefix="catalogue-publish-") as temporary:
        storage = Storage(Path(temporary))
        manifest_bytes = (directory / "manifest.json").read_bytes()
        # A rebuild under another compressor packs the same manifest into other bytes; the release keeps pointing at the
        # archive stored first, as clients check the archive they download against the release's archiveSha256.
        archive = storage.immutable(directory / "snapshot.zip", f"catalogue/snapshots/{snapshot_id}.zip", "application/zip", lambda stored: holds_snapshot(stored, manifest_bytes))
        storage.immutable(directory / "manifest.json", f"catalogue/manifests/{snapshot_id}.json", "application/json")
        archive_sha256 = hashlib.sha256(archive).hexdigest()
        stored_pointer = {**pointer, "archiveSha256": archive_sha256}
        release = directory / "release.json"
        if archive_sha256 != pointer["archiveSha256"]:
            # This build's release names its own archive, so the release stored names the archive kept instead. An earlier
            # publication that stopped before its release leaves none, and this one stores it.
            release = Path(temporary) / "release.json"
            release.write_bytes((directory / "release.json").read_bytes().replace(pointer["archiveSha256"].encode(), archive_sha256.encode()))
            if json.loads(release.read_bytes()) != stored_pointer:
                raise ValueError("release could not name the stored archive")
        storage.immutable(release, f"catalogue/releases/{snapshot_id}.json", "application/json", lambda stored: json.loads(stored) == stored_pointer)
        if pointer.get("objects"):
            client = client or r2_client(storage.endpoint)
            with concurrent.futures.ThreadPoolExecutor(max_workers=OBJECT_WORKERS) as pool:
                list(pool.map(lambda digest: publish_object(client, BUCKET, objects, digest), sorted(set(manifest["files"].values()))))
        print(f"Verified catalogue release {snapshot_id}")


def activate(snapshot_id, revocations):
    if not re.fullmatch(r"[a-f0-9]{64}", snapshot_id):
        raise ValueError("invalid snapshot id")
    policy = revocations.read_bytes()
    if snapshot_id in json.loads(policy)["snapshots"]:
        raise ValueError("cannot activate revoked catalogue")
    with tempfile.TemporaryDirectory(prefix="catalogue-activate-") as temporary:
        storage = Storage(Path(temporary))
        release = storage.read(f"catalogue/releases/{snapshot_id}.json")
        if release is None or json.loads(release)["id"] != snapshot_id:
            raise ValueError(f"catalogue release {snapshot_id} is not published")
        if storage.read("catalogue/current.json") == release and storage.read("catalogue/revocations.json") == policy:
            print(f"Catalogue release {snapshot_id} is already active")
            return
        storage.mutable(policy, "catalogue/revocations.json")
        storage.mutable(release, "catalogue/current.json")
        print(f"Activated catalogue release {snapshot_id}")


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    commands = parser.add_subparsers(dest="command", required=True)
    publishing = commands.add_parser("publish")
    publishing.add_argument("--directory", type=Path, default=ROOT / "build/release")
    publishing.add_argument("--objects", type=Path, default=ROOT / "build/objects")
    activating = commands.add_parser("activate")
    activating.add_argument("id")
    activating.add_argument("--revocations", type=Path, default=ROOT / "catalogue/revocations.json")
    arguments = parser.parse_args()
    if arguments.command == "publish":
        publish(arguments.directory, arguments.objects)
    else:
        activate(arguments.id, arguments.revocations)

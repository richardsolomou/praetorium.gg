import gzip
import hashlib
import io
import json
import os
from pathlib import Path
import subprocess
import tempfile
import unittest
from unittest.mock import patch
import zipfile

import publishCatalogue as publish


class MissingObject(Exception):
    response = {"Error": {"Code": "404"}}


class PreconditionFailed(Exception):
    response = {"Error": {"Code": "PreconditionFailed"}}


class FakeR2:
    def __init__(self):
        self.objects = {}
        self.etags = {}
        self.calls = []
        # Runs before the first write, as another publication of the same snapshot can.
        self.before_put = lambda: None

    def head_object(self, Bucket, Key):
        self.calls.append(("head", Key))
        if Key not in self.objects:
            raise MissingObject()
        return {"ETag": f'"{self.etags.get(Key) or hashlib.md5(self.objects[Key]).hexdigest()}"', "ContentLength": len(self.objects[Key])}

    def put_object(self, Bucket, Key, Body, ContentType, CacheControl, IfNoneMatch=None):
        self.calls.append(("put", Key))
        self.before_put()
        self.before_put = lambda: None
        if IfNoneMatch == "*" and Key in self.objects:
            raise PreconditionFailed()
        self.objects[Key] = Body

    def get_object(self, Bucket, Key):
        self.calls.append(("get", Key))
        return {"Body": io.BytesIO(self.objects[Key])}


class PublisherTests(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.addCleanup(self.temporary.cleanup)
        self.directory = Path(self.temporary.name)
        self.storage = {}
        self.calls = []
        self.corrupt_r2 = False
        self.before_write = lambda key: None
        (self.directory / "snapshot.zip").write_bytes(b"snapshot.zip")
        manifest = {"sources": ["definitions"], "files": {}}
        (self.directory / "manifest.json").write_text(json.dumps(manifest))
        self.pointer = {
            "id": publish.sha256(self.directory / "manifest.json"),
            "archiveSha256": publish.sha256(self.directory / "snapshot.zip"),
        }
        (self.directory / "release.json").write_text(json.dumps(self.pointer))
        (self.directory / "revocations.json").write_text(json.dumps({"format": "praetorium.catalogue-revocations.v1", "snapshots": [], "sources": []}))
        self.environment = patch.dict(os.environ, {"CLOUDFLARE_ACCOUNT_ID": "a" * 32})
        self.environment.start()
        self.addCleanup(self.environment.stop)

    def add_object(self, content):
        digest = hashlib.sha256(content).hexdigest()
        self.contents = {digest: content}
        (self.directory / f"{digest}.gz").write_bytes(gzip.compress(content, mtime=0))
        (self.directory / "manifest.json").write_text(json.dumps({"sources": ["definitions"], "files": {"definitions/book.json": digest}}))
        self.pointer.update(id=publish.sha256(self.directory / "manifest.json"), objects=True)
        (self.directory / "release.json").write_text(json.dumps(self.pointer))
        return f"catalogue/objects/{digest}.gz"

    def pack_snapshot(self, compression, manifest=None, contents=None):
        archive = io.BytesIO()
        with zipfile.ZipFile(archive, "w", compression) as packed:
            packed.writestr("manifest.json", manifest or (self.directory / "manifest.json").read_bytes())
            for digest, content in (self.contents if contents is None else contents).items():
                packed.writestr(f"objects/{digest}", content)
        return archive.getvalue()

    def publish_rebuilt_snapshot(self, stored_archive, stored_release="kept"):
        """Publishes a rebuild of a snapshot whose archive an earlier build stored as `stored_archive`, with a stored
        release naming that archive (`kept`), the rebuild's archive (`rebuilt`), or none."""
        key = self.add_object(b"book")
        (self.directory / "snapshot.zip").write_bytes(self.pack_snapshot(zipfile.ZIP_DEFLATED))
        self.pointer["archiveSha256"] = publish.sha256(self.directory / "snapshot.zip")
        (self.directory / "release.json").write_text(json.dumps(self.pointer))
        stored = {f"s3://praetorium-catalogue/catalogue/snapshots/{self.pointer['id']}.zip": stored_archive}
        if stored_release:
            archive = stored_archive if stored_release == "kept" else (self.directory / "snapshot.zip").read_bytes()
            release = {**self.pointer, "archiveSha256": hashlib.sha256(archive).hexdigest()}
            stored[f"s3://praetorium-catalogue/catalogue/releases/{self.pointer['id']}.json"] = json.dumps(release).encode()
        self.storage.update(stored)
        r2 = FakeR2()
        r2.objects[key] = (self.directory / key.split("/")[-1]).read_bytes()
        with patch.object(publish, "run", self.command):
            publish.publish(self.directory, self.directory, client=r2)
        return stored

    def command(self, *args, check=True):
        self.calls.append(args)
        status = 0
        output = ""
        error = ""
        if args[:3] == ("aws", "s3", "cp"):
            source, target = args[3:5]
            if source.startswith("s3://"):
                if source not in self.storage:
                    status = 1
                else:
                    Path(target).write_bytes(b"wrong" if self.corrupt_r2 else self.storage[source])
            else:
                self.before_write(target)
                self.storage[target] = Path(source).read_bytes()
        elif args[:3] == ("aws", "s3api", "put-object"):
            target = "s3://praetorium-catalogue/" + args[args.index("--key") + 1]
            self.before_write(target)
            if "--if-none-match" in args and args[args.index("--if-none-match") + 1] == "*" and target in self.storage:
                status = 254
                error = "An error occurred (PreconditionFailed) when calling the PutObject operation: At least one of the pre-conditions you specified did not hold"
            else:
                self.storage[target] = Path(args[args.index("--body") + 1]).read_bytes()
        if status and check:
            raise subprocess.CalledProcessError(status, args)
        return subprocess.CompletedProcess(args, status, output, error)

    def test_publication_leaves_no_public_copy(self):
        with patch.object(publish, "run", self.command):
            publish.publish(self.directory, self.directory)
        self.assertEqual([call for call in self.calls if call[0] == "gh"], [])

    def test_publication_stores_the_snapshot_privately(self):
        with patch.object(publish, "run", self.command):
            publish.publish(self.directory, self.directory)
        self.assertIn(f"s3://praetorium-catalogue/catalogue/snapshots/{self.pointer['id']}.zip", self.storage)

    def test_bad_storage_readback_fails_publication(self):
        self.corrupt_r2 = True
        with patch.object(publish, "run", self.command), self.assertRaisesRegex(ValueError, "stored artifact differs"):
            publish.publish(self.directory, self.directory)

    def test_candidate_publication_leaves_discovery_unchanged(self):
        with patch.object(publish, "run", self.command):
            publish.publish(self.directory, self.directory)
        self.assertNotIn("s3://praetorium-catalogue/catalogue/current.json", self.storage)
        self.assertNotIn("s3://praetorium-catalogue/catalogue/revocations.json", self.storage)

    def test_activation_points_discovery_at_the_published_release(self):
        with patch.object(publish, "run", self.command):
            publish.publish(self.directory, self.directory)
            publish.activate(self.pointer["id"], self.directory / "revocations.json")
        self.assertEqual(self.storage["s3://praetorium-catalogue/catalogue/current.json"], (self.directory / "release.json").read_bytes())

    def test_activation_publishes_the_revocation_policy(self):
        with patch.object(publish, "run", self.command):
            publish.publish(self.directory, self.directory)
            publish.activate(self.pointer["id"], self.directory / "revocations.json")
        self.assertEqual(self.storage["s3://praetorium-catalogue/catalogue/revocations.json"], (self.directory / "revocations.json").read_bytes())

    def test_activation_of_the_active_release_writes_nothing(self):
        with patch.object(publish, "run", self.command):
            publish.publish(self.directory, self.directory)
            publish.activate(self.pointer["id"], self.directory / "revocations.json")
            uploads = len([call for call in self.calls if call[:3] == ("aws", "s3", "cp") and call[4].startswith("s3://")])
            publish.activate(self.pointer["id"], self.directory / "revocations.json")
        self.assertEqual(len([call for call in self.calls if call[:3] == ("aws", "s3", "cp") and call[4].startswith("s3://")]), uploads)

    def test_unpublished_release_cannot_be_activated(self):
        with patch.object(publish, "run", self.command), self.assertRaisesRegex(ValueError, "is not published"):
            publish.activate(self.pointer["id"], self.directory / "revocations.json")
        self.assertNotIn("s3://praetorium-catalogue/catalogue/current.json", self.storage)

    def test_revoked_release_cannot_be_activated(self):
        (self.directory / "revocations.json").write_text(json.dumps({"format": "praetorium.catalogue-revocations.v1", "snapshots": [self.pointer["id"]], "sources": []}))
        with patch.object(publish, "run", self.command), self.assertRaisesRegex(ValueError, "revoked"):
            publish.activate(self.pointer["id"], self.directory / "revocations.json")
        self.assertEqual(self.calls, [])

    def test_bad_discovery_readback_fails_activation(self):
        with patch.object(publish, "run", self.command):
            publish.publish(self.directory, self.directory)
            self.corrupt_r2 = True
            with self.assertRaises(ValueError):
                publish.activate(self.pointer["id"], self.directory / "revocations.json")

    def test_changed_archive_is_rejected_before_any_external_write(self):
        (self.directory / "snapshot.zip").write_bytes(b"wrong")
        with patch.object(publish, "run", self.command), self.assertRaisesRegex(ValueError, "snapshot.zip checksum"):
            publish.publish(self.directory, self.directory)
        self.assertEqual(self.calls, [])

    def test_new_object_is_read_back_after_upload(self):
        key = self.add_object(b"book")
        r2 = FakeR2()
        with patch.object(publish, "run", self.command):
            publish.publish(self.directory, self.directory, client=r2)
        self.assertIn(("get", key), r2.calls)

    def test_existing_object_with_matching_etag_is_not_downloaded(self):
        key = self.add_object(b"book")
        r2 = FakeR2()
        r2.objects[key] = (self.directory / key.split("/")[-1]).read_bytes()
        with patch.object(publish, "run", self.command):
            publish.publish(self.directory, self.directory, client=r2)
        self.assertNotIn(("get", key), r2.calls)

    def test_existing_object_with_different_etag_fails_publication(self):
        key = self.add_object(b"book")
        r2 = FakeR2()
        r2.objects[key] = b"other"
        with patch.object(publish, "run", self.command), self.assertRaisesRegex(ValueError, "stored artifact differs"):
            publish.publish(self.directory, self.directory, client=r2)

    def test_existing_multipart_object_is_read_back(self):
        key = self.add_object(b"book")
        r2 = FakeR2()
        r2.objects[key] = (self.directory / key.split("/")[-1]).read_bytes()
        r2.etags[key] = "0123-2"
        with patch.object(publish, "run", self.command):
            publish.publish(self.directory, self.directory, client=r2)
        self.assertIn(("get", key), r2.calls)

    def test_existing_object_compressed_differently_is_kept(self):
        key = self.add_object(b"book")
        r2 = FakeR2()
        r2.objects[key] = gzip.compress(b"book", mtime=1)
        stored = r2.objects[key]
        with patch.object(publish, "run", self.command):
            publish.publish(self.directory, self.directory, client=r2)
        self.assertEqual(r2.objects[key], stored)

    def test_existing_object_holding_other_content_fails_publication(self):
        key = self.add_object(b"book")
        r2 = FakeR2()
        r2.objects[key] = gzip.compress(b"other", mtime=0)
        with patch.object(publish, "run", self.command), self.assertRaisesRegex(ValueError, "stored artifact differs"):
            publish.publish(self.directory, self.directory, client=r2)

    def test_snapshot_stored_by_another_compressor_is_kept(self):
        self.add_object(b"book")
        stored = self.publish_rebuilt_snapshot(self.pack_snapshot(zipfile.ZIP_STORED))
        for key, content in stored.items():
            self.assertEqual(self.storage[key], content)

    def test_stored_snapshot_with_other_content_fails_publication(self):
        self.add_object(b"book")
        book = next(iter(self.contents))
        for name, archive in [
            ("other manifest", self.pack_snapshot(zipfile.ZIP_STORED, manifest=b"{}")),
            ("other object", self.pack_snapshot(zipfile.ZIP_STORED, contents={book: b"other"})),
            ("extra object", self.pack_snapshot(zipfile.ZIP_STORED, contents={**self.contents, hashlib.sha256(b"extra").hexdigest(): b"extra"})),
            ("missing object", self.pack_snapshot(zipfile.ZIP_STORED, contents={})),
            ("not a zip", b"not a zip"),
        ]:
            with self.subTest(name), self.assertRaisesRegex(ValueError, "stored artifact differs"):
                self.publish_rebuilt_snapshot(archive)

    def test_kept_snapshot_keeps_the_release_that_names_it(self):
        self.add_object(b"book")
        archive = self.pack_snapshot(zipfile.ZIP_STORED)
        with self.assertRaisesRegex(ValueError, "stored artifact differs"):
            self.publish_rebuilt_snapshot(archive, stored_release="rebuilt")

    def test_kept_snapshot_without_a_release_gets_one_naming_it(self):
        self.add_object(b"book")
        archive = self.pack_snapshot(zipfile.ZIP_STORED)
        self.publish_rebuilt_snapshot(archive, stored_release=None)
        release = json.loads(self.storage[f"s3://praetorium-catalogue/catalogue/releases/{self.pointer['id']}.json"])
        self.assertEqual(release, {**self.pointer, "archiveSha256": hashlib.sha256(archive).hexdigest()})

    def test_concurrent_publication_stores_an_archive_and_release_from_one_build(self):
        self.add_object(b"book")
        (self.directory / "snapshot.zip").write_bytes(self.pack_snapshot(zipfile.ZIP_DEFLATED))
        self.pointer["archiveSha256"] = publish.sha256(self.directory / "snapshot.zip")
        (self.directory / "release.json").write_text(json.dumps(self.pointer))
        archive_key = f"s3://praetorium-catalogue/catalogue/snapshots/{self.pointer['id']}.zip"
        release_key = f"s3://praetorium-catalogue/catalogue/releases/{self.pointer['id']}.json"
        other = self.pack_snapshot(zipfile.ZIP_STORED)

        def other_build_publishes(key):
            # Another build of this snapshot stores its archive and its release while this publication is under way.
            if key == archive_key and key not in self.storage:
                self.storage[archive_key] = other
                self.storage[release_key] = json.dumps({**self.pointer, "archiveSha256": hashlib.sha256(other).hexdigest()}).encode()

        self.before_write = other_build_publishes
        r2 = FakeR2()
        try:
            with patch.object(publish, "run", self.command):
                publish.publish(self.directory, self.directory, client=r2)
            failure = None
        except ValueError as error:
            failure = error
        self.assertEqual(json.loads(self.storage[release_key])["archiveSha256"], hashlib.sha256(self.storage[archive_key]).hexdigest())
        self.assertEqual(self.storage[archive_key], other)
        self.assertIsNone(failure)

    def test_concurrent_object_upload_keeps_the_first_stored(self):
        key = self.add_object(b"book")
        r2 = FakeR2()
        other = gzip.compress(b"book", mtime=1)
        r2.before_put = lambda: r2.objects.setdefault(key, other)
        with patch.object(publish, "run", self.command):
            publish.publish(self.directory, self.directory, client=r2)
        self.assertEqual(r2.objects[key], other)


if __name__ == "__main__":
    unittest.main()

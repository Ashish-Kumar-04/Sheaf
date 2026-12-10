import os
import time

import pytest

from app.core.storage import InvalidJobId, JobStore


@pytest.fixture
def store(tmp_path):
    return JobStore(tmp_path / "jobs", ttl_seconds=60)


def test_create_and_save_uses_random_name(store):
    job = store.create_job()
    p = store.save_file(job, b"%PDF-1.7", ".pdf")
    assert p.exists() and p.suffix == ".pdf"
    assert p.parent == store.job_dir(job)


def test_bad_suffix_falls_back(store):
    job = store.create_job()
    p = store.save_file(job, b"x", "../../evil.sh")
    assert p.suffix == ".bin" and p.parent == store.job_dir(job)


@pytest.mark.parametrize("bad", ["../etc", "..", "g" * 32, "", "/tmp", "0" * 31, None])
def test_path_traversal_rejected(store, bad):
    with pytest.raises(InvalidJobId):
        store.job_dir(bad)


def test_delete_job_removes_files(store):
    job = store.create_job()
    p = store.save_file(job, b"secret", ".pdf")
    assert store.delete_job(job) is True
    assert not p.exists()
    assert store.delete_job(job) is False


def test_sweep_removes_only_expired(store):
    old, fresh = store.create_job(), store.create_job()
    store.save_file(old, b"a", ".pdf")
    removed = store.sweep(now=time.time() + 61)
    assert removed == 2  # both older than ttl at that moment
    old, fresh = store.create_job(), store.create_job()
    (store.job_dir(old) / ".created").write_text(str(time.time() - 120))
    assert store.sweep() == 1
    assert not store.job_dir(old).exists() and store.job_dir(fresh).exists()


def test_sweep_clears_orphans_and_symlinks(store):
    stray = store.root / "stray.txt"
    stray.write_text("left behind")
    expected_removed = 2
    link = store.root / "link"
    try:
        os.symlink("/etc", link)
        expected_removed += 1
    except OSError:
        pass  # Windows without Developer Mode / symlink privilege
    orphan = store.root / "orphan"
    orphan.mkdir()
    old = time.time() - 3600
    os.utime(orphan, (old, old))
    assert store.sweep() == expected_removed
    assert list(store.root.iterdir()) == []

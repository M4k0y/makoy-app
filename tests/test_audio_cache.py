"""Preparación compartida de audio: concurrencia acotada y datos temporales."""
from concurrent.futures import ThreadPoolExecutor
import os
from pathlib import Path
import subprocess
import tempfile
import threading
import time
from types import SimpleNamespace
import unittest
from unittest.mock import patch
import audio_cache


class AudioCache(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory(prefix='makoy-audio-cache-', dir=None if os.name == 'nt' else '/tmp')
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.src = self.root / 'tema.wav'
        self.src.write_bytes(b'original ficticio')
        self.out = self.root / '.cache' / 'tema.wav.m4a'
        self.args = ['-c:a', 'aac']

    def test_simultaneous_listeners_share_one_conversion(self):
        started, release = threading.Event(), threading.Event()
        def convert(args, **kwargs):
            started.set()
            self.assertTrue(release.wait(2))
            Path(args[-1]).write_bytes(b'completo')
            return SimpleNamespace(returncode=0)
        with patch.object(audio_cache.subprocess, 'run', side_effect=convert) as run, ThreadPoolExecutor(max_workers=6) as pool:
            futures = [pool.submit(audio_cache.ensure_audio_cache, self.src, self.out, self.args) for _ in range(6)]
            self.assertTrue(started.wait(2)); release.set()
            self.assertEqual([f.result(timeout=3) for f in futures], [self.out] * 6)
            self.assertEqual(run.call_count, 1)
        self.assertEqual(self.out.read_bytes(), b'completo')
        self.assertEqual(audio_cache._running, set())

    def test_different_tracks_use_at_most_two_conversions(self):
        active = maximum = 0
        lock = threading.Lock()
        def convert(args, **kwargs):
            nonlocal active, maximum
            with lock:
                active += 1; maximum = max(maximum, active)
            time.sleep(.025)
            Path(args[-1]).write_bytes(b'completo')
            with lock: active -= 1
            return SimpleNamespace(returncode=0)
        with patch.object(audio_cache.subprocess, 'run', side_effect=convert), ThreadPoolExecutor(max_workers=6) as pool:
            futures = [pool.submit(audio_cache.ensure_audio_cache, self.src, self.out.with_name(str(i) + '.m4a'), self.args) for i in range(6)]
            for f in futures: f.result(timeout=3)
        self.assertEqual(maximum, 2)
        self.assertEqual(audio_cache._running, set())

    def test_failure_preserves_previous_file_and_releases_waiters(self):
        self.out.parent.mkdir(); self.out.write_bytes(b'anterior')
        old = self.src.stat().st_mtime - 60; os.utime(self.out, (old, old))
        def fail(args, **kwargs):
            Path(args[-1]).write_bytes(b'parcial')
            raise subprocess.CalledProcessError(1, args)
        with patch.object(audio_cache.subprocess, 'run', side_effect=fail):
            with self.assertRaises(subprocess.CalledProcessError):
                audio_cache.ensure_audio_cache(self.src, self.out, self.args)
        self.assertEqual(self.out.read_bytes(), b'anterior')
        self.assertEqual(list(self.out.parent.iterdir()), [self.out])
        self.assertEqual(audio_cache._running, set())

    def test_timeout_leaves_no_partial_output(self):
        def fail(args, **kwargs):
            Path(args[-1]).write_bytes(b'parcial')
            raise subprocess.TimeoutExpired('ficticio', 300)
        with patch.object(audio_cache.subprocess, 'run', side_effect=fail):
            with self.assertRaises(subprocess.TimeoutExpired):
                audio_cache.ensure_audio_cache(self.src, self.out, self.args)
        self.assertEqual(list(self.out.parent.iterdir()), [])
        self.assertEqual(audio_cache._running, set())

    def test_source_changed_during_conversion_is_not_published(self):
        def convert(args, **kwargs):
            Path(args[-1]).write_bytes(b'viejo convertido')
            self.src.write_bytes(b'nuevo original ficticio')
            return SimpleNamespace(returncode=0)
        with patch.object(audio_cache.subprocess, 'run', side_effect=convert):
            with self.assertRaises(OSError):
                audio_cache.ensure_audio_cache(self.src, self.out, self.args)
        self.assertEqual(list(self.out.parent.iterdir()), [])
        self.assertEqual(self.src.read_bytes(), b'nuevo original ficticio')

    def test_future_timestamp_is_reusable_and_background_limits_are_set(self):
        stamp = time.time() + 3600; os.utime(self.src, (stamp, stamp))
        def convert(args, **kwargs):
            self.assertEqual(args[:3], ['nice', '-n', '15'])
            self.assertEqual(args.count('-threads'), 2)
            self.assertEqual(kwargs['timeout'], 300)
            self.assertTrue(kwargs['check'])
            Path(args[-1]).write_bytes(b'completo')
            return SimpleNamespace(returncode=0)
        with patch.object(audio_cache.subprocess, 'run', side_effect=convert) as run:
            audio_cache.ensure_audio_cache(self.src, self.out, self.args, background=True)
            audio_cache.ensure_audio_cache(self.src, self.out, self.args)
            self.assertEqual(run.call_count, 1)
        self.assertEqual(self.src.read_bytes(), b'original ficticio')

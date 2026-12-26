"""Tests for the temp-dir lookup in _gh.py. No network, no `gh`.

  python3 -m unittest discover -s skills/pr-review/scripts -p 'test_*.py'
"""

import json
import os
import sys
import tempfile
import unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

from _gh import out_dir  # noqa: E402


class OutDirTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.addCleanup(os.chdir, os.getcwd())
        os.chdir(tmp.name)
        os.mkdir(".claude")
        env = {k: v for k, v in os.environ.items() if k != "FRONTEND_HARNESS_TEMP_DIR"}
        patcher = mock.patch.dict(os.environ, env, clear=True)
        patcher.start()
        self.addCleanup(patcher.stop)

    def config(self, name, temp_dir):
        with open(os.path.join(".claude", name), "w", encoding="utf-8") as fh:
            json.dump({"paths": {"tempDir": temp_dir}}, fh)

    def test_default(self):
        self.assertEqual(out_dir(7), os.path.join(".claude", "temp", "pr-review", "7"))

    def test_shared_config(self):
        self.config("frontend-harness.json", "shared")
        self.assertEqual(out_dir(7), os.path.join("shared", "pr-review", "7"))

    def test_local_config_beats_shared(self):
        self.config("frontend-harness.json", "shared")
        self.config("frontend-harness.local.json", "local")
        self.assertEqual(out_dir(7), os.path.join("local", "pr-review", "7"))

    def test_environment_beats_config(self):
        self.config("frontend-harness.local.json", "local")
        os.environ["FRONTEND_HARNESS_TEMP_DIR"] = "env"
        self.assertEqual(out_dir(7), os.path.join("env", "pr-review", "7"))


if __name__ == "__main__":
    unittest.main()

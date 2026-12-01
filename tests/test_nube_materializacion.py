"""Política de descarga de iCloud: función real sin archivos ni cambios del sistema."""
import ast
import ctypes
from pathlib import Path
from types import SimpleNamespace
import unittest
from unittest.mock import Mock


class Materialization(unittest.TestCase):
    def function(self, platform="darwin", result=0, error=None):
        tree = ast.parse((Path(__file__).resolve().parents[1] / "nube.py").read_text())
        node = next(n for n in tree.body if isinstance(n, ast.FunctionDef) and n.name == "enable_materialization")
        setter = Mock(return_value=result)
        loader = Mock(return_value=SimpleNamespace(setiopolicy_np=setter), side_effect=error)
        ns = {"sys": SimpleNamespace(platform=platform),
              "ctypes": SimpleNamespace(CDLL=loader, c_int=ctypes.c_int)}
        exec(compile(ast.Module(body=[node], type_ignores=[]), "nube.py", "exec"), ns)
        return ns["enable_materialization"], setter, loader

    def test_mac_enables_only_materialization_not_cpu_priority_or_permissions(self):
        function, setter, _ = self.function()
        self.assertTrue(function())
        setter.assert_called_once_with(3, 0, 2)

    def test_other_platform_does_not_load_mac_library(self):
        function, setter, loader = self.function(platform="linux")
        self.assertFalse(function())
        loader.assert_not_called()
        setter.assert_not_called()

    def test_unsupported_library_or_failed_policy_does_not_crash(self):
        for kwargs in ({"error": OSError("no disponible")}, {"result": -1}):
            with self.subTest(kwargs=kwargs):
                function, _, _ = self.function(**kwargs)
                self.assertFalse(function())

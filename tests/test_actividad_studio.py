import json
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import actividad


class ActividadStudioTest(unittest.TestCase):
    def setUp(self):
        temporary = tempfile.TemporaryDirectory()
        self.addCleanup(temporary.cleanup)
        self.root = Path(temporary.name)
        self.state = self.root / "studio.json"
        self.processes = {10: (60, "python3 /ruta con espacios/studio.py", 1),
                          11: (4, "codex exec --json -", 10)}
        settings = patch.multiple(actividad, STUDIO=self.state)
        self.addCleanup(settings.stop)
        settings.start()
        orders = patch.object(actividad.sede, "ENCARGOS", self.root / "sede.json")
        self.addCleanup(orders.stop)
        orders.start()

    def write_state(self, **changes):
        self.state.write_text(json.dumps({
            "id": "test", "motor": "codex", "project": "Makoy",
            "owner": 10, "pid": 11, "inicio": 80, **changes,
        }))

    def test_running_turn_has_a_single_activity(self):
        self.write_state()
        tasks = actividad._tareas(self.processes, [], 100)
        self.assertEqual(tasks, {"studio-test": ("codex", "Makoy", 20, "Makoy Studio")})

    def test_preparing_snapshot_and_finished(self):
        self.write_state(pid=None, motor="claude")
        self.assertIn("studio-test", actividad._tareas({10: self.processes[10]}, [], 100))
        self.state.unlink()
        self.assertEqual(actividad._tareas({}, [], 100), {})

    def test_reused_pid_and_bad_state_are_ignored(self):
        self.write_state()
        self.assertEqual(actividad._tareas({10: (3, "python3 studio.py", 1)}, [], 100), {})
        self.write_state(motor="tests")
        self.assertEqual(actividad._tareas({10: self.processes[10]}, [], 100), {})
        self.state.write_text("{")
        self.assertEqual(actividad._tareas({}, [], 100), {})

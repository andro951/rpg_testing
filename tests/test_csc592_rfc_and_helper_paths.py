import importlib.util
from pathlib import Path
import unittest

from evaluation.python_helper_paths import PythonHelpers, path_reference

ROOT = Path(__file__).resolve().parents[1] / "results" / "csc592"


def load(name, path):
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


rfc = load("phase2_rfc_test", ROOT / "replay_phase2_rfc.py")
helper = load("helper_paths_test", ROOT / "explicit-python" / "replay_helper_paths.py")


class PositionalReplayTests(unittest.TestCase):
    def test_indexed_replace_inside_array_and_numeric_object_name(self):
        before = {"rows": [{"name": "A"}, {"name": "B"}], "00": {"name": "C"}}
        patch = '[{"op":"replace","path":"/rows/1/name","value":"X"},' \
                '{"op":"replace","path":"/00/name","value":"Y"}]'
        expected = {"rows": [{"name": "A"}, {"name": "X"}], "00": {"name": "Y"}}
        self.assertTrue(rfc.score_reply(patch, before, expected)["new_exact"])

    def test_copy_move_insert_and_append_with_pointer_escaping(self):
        before = {"left/~": ["a", "b"], "right": ["c"]}
        patch = '[{"op":"copy","from":"/left~1~0/0","path":"/right/0"},' \
                '{"op":"move","from":"/left~1~0/1","path":"/right/-"}]'
        self.assertTrue(rfc.score_reply(patch, before, {"left/~":["a"],"right":["a","c","b"]})["new_exact"])

    def test_invalid_indexes_do_not_become_permissive(self):
        before = {"rows": ["a", "b"]}
        for path in ("/rows/02", "/rows/4", "/rows/-", "/rows/item-id"):
            with self.subTest(path=path):
                patch = '[{"op":"replace","path":"'+path+'","value":"x"}]'
                self.assertEqual(rfc.score_reply(patch, before, before)["outcome"], "invalid_patch")

    def test_rfc_copy_to_array_member_does_not_mean_append(self):
        patch = '[{"op":"copy","from":"/left/0","path":"/right"}]'
        result = rfc.score_reply(patch, {"left":["a"],"right":[]}, {"left":["a"],"right":["a"]})
        self.assertTrue(result["applied"])
        self.assertFalse(result["new_exact"])


class SingleHelperPathTests(unittest.TestCase):
    def test_scalar_destination_is_one_literal_component(self):
        before = {"reserve":[{"id":"item-83"}],"items":[]}
        ids = [{"path":["reserve"],"id_field":"id"},{"path":["items"],"id_field":"id"}]
        bindings = PythonHelpers(before, ids)
        got = helper.replay_program('copy(["reserve", "item-83"], "items")', bindings)
        self.assertEqual(got, {"reserve":[{"id":"item-83"}],"items":[{"id":"item-83"}]})
        self.assertEqual(before["items"], [])

    def test_all_path_bindings_keep_type_and_allow_one_component(self):
        bindings = PythonHelpers({"a.b":False,"arr":[1],"dest":[2]},
                                 [{"path":[k],"id_field":None} for k in ("arr","dest")])
        bindings.update("a.b", True)
        bindings.append("arr", 3)
        bindings.move(["arr", 1], "dest")
        bindings.remove(["dest", 2])
        self.assertTrue(bindings.read("a.b"))
        self.assertEqual(bindings.state, {"a.b": True, "arr":[3], "dest":[1]})
        self.assertEqual(path_reference(42)["parts"], [42])

    def test_scope_does_not_execute_arbitrary_replies(self):
        bindings = PythonHelpers({"items":[1]}, [{"path":["items"],"id_field":None}])
        with self.assertRaises(helper.OutsideLiteralScope):
            helper.replay_program("import math", bindings)
        with self.assertRaises(helper.OutsideLiteralScope):
            helper.replay_program("print('unrelated')", bindings)
        self.assertEqual(bindings.state, {"items":[1]})

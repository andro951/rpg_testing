import importlib.util
from pathlib import Path
import unittest

from evaluation.python_compatibility import CompatiblePythonHelpers, JSON_ALIASES

PATH = Path(__file__).resolve().parents[1] / "results/csc592/explicit-python/replay_helper_paths.py"
SPEC = importlib.util.spec_from_file_location("compatibility_test_replay", PATH)
replay = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(replay)


class CompatibilityTests(unittest.TestCase):
    def test_explicit_selector_spellings_agree(self):
        initial = {"reserve":[{"item_id":"item-83","nested":{"count":3}}], "items":[]}
        ids = [{"path":[key],"id_field":"item_id"} for key in ("reserve","items")]
        for text in (
            'copy(["reserve","item-83"], "items")',
            'copy(["reserve",{"item_id":"item-83"}], ["items"])',
            'copy(["reserve","item_id","item-83"], ["items"])',
            'copy("reserve.item-83", "items")',
            'copy("/reserve/item-83", "items")',
            'copy("reserve", "item-83", "items")',
        ):
            with self.subTest(text=text):
                h = CompatiblePythonHelpers(initial, ids)
                got = replay.replay_program(text,h,aliases=JSON_ALIASES)
                self.assertEqual(got["items"], initial["reserve"])
                got["items"][0]["nested"]["count"] = 1
                self.assertEqual(got["reserve"][0]["nested"]["count"], 3)
                self.assertEqual(initial["items"], [])

    def test_verify_identity_and_do_not_guess_index_or_ambiguity(self):
        h = CompatiblePythonHelpers({"items":[{"id":"x","name":"a"}],"dest":[]},
                                    [{"path":[k],"id_field":"id"} for k in ("items","dest")])
        for source in (["items", {"name":"a"}], ["items", {"id":"x","name":"a"}], ["items", 0], ["items"]):
            with self.subTest(source=source):
                with self.assertRaises(ValueError):
                    h.copy(source,"dest")
        self.assertEqual(h.state["dest"], [])
        h = CompatiblePythonHelpers({"root":{"a.b":{"c":1},"a":{"b.c":2}}},[])
        with self.assertRaisesRegex(ValueError,"Ambiguous"):
            h.update("root.a.b.c",3)
        self.assertEqual(h.state, {"root":{"a.b":{"c":1},"a":{"b.c":2}}})

    def test_literal_key_has_priority_and_no_string_rewriting(self):
        h = CompatiblePythonHelpers({"a.b":False,"a":{"b":False},"named":None},[])
        replay.replay_program('update("a.b", true)\nupdate("named","null")',h,aliases=JSON_ALIASES)
        self.assertEqual(h.state,{"a.b":True,"a":{"b":False},"named":"null"})

    def test_literal_aliases_in_both_arms_and_detached_state_not_counted(self):
        initial = {"flags":[]}
        h = CompatiblePythonHelpers(initial,[{"path":["flags"],"id_field":None}])
        replay.replay_program('append("flags", false)\nappend("flags", null)',h,aliases=JSON_ALIASES)
        state = {"flags":[]}
        direct = replay.replay_program('state["flags"].append(false)\nstate["flags"].append(null)',
                                       aliases=JSON_ALIASES,state=state)
        self.assertEqual(h.state,direct)
        self.assertEqual(direct,{"flags":[False,None]})
        detached = replay.replay_program('flags=[null]\nflags.append(true)',aliases=JSON_ALIASES,state=initial)
        self.assertEqual(detached,{"flags":[]})
        with self.assertRaises(replay.OutsideLiteralScope):
            replay.replay_program('import copy',aliases=JSON_ALIASES,state=state)

    def test_bounded_helper_loop(self):
        h = CompatiblePythonHelpers({"items":[]},[{"path":["items"],"id_field":"id"}])
        code = 'record={"id":"x"}\nfor i in range(2):\n    record["field"+str(i)]=i\nappend("items",record)'
        replay.replay_program(code, h, aliases=JSON_ALIASES, bounded_loops=True)
        self.assertEqual(h.state["items"], [{"id":"x","field0":0,"field1":1}])

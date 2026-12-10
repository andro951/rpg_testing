"""Regression coverage for escaped spaces in intent slash paths."""
import unittest

from evaluation.array_identities_intent import normalize_response
from intent_parser.patch import IntentError


class EscapedSpaceTests(unittest.TestCase):
    def move(self, state, target, source='"spare twine"'):
        reply = f'move: /inventory/{source}\nto: /characters/{target}/inventory'
        identities = [
            {"path": ["inventory"], "id_field": None},
            {"path": ["characters", "Mira Bellweather", "inventory"], "id_field": None},
        ]
        if "Mira%20Bellweather" in state["characters"]:
            identities.append({"path": ["characters", "Mira%20Bellweather", "inventory"], "id_field": None})
        return normalize_response(reply, state, identities)["final_state"]

    def test_escaped_spaces_stay_in_one_component(self):
        state = {"inventory": ["spare twine"], "characters": {"Mira Bellweather": {"inventory": []}}}
        result = self.move(state, "Mira%20Bellweather", "spare%20twine")
        self.assertEqual(result["characters"]["Mira Bellweather"]["inventory"], ["spare twine"])
        self.assertEqual(result["inventory"], [])
        self.assertEqual(state["inventory"], ["spare twine"])

    def test_literal_name_takes_precedence(self):
        state = {"inventory": ["spare twine"], "characters": {
            "Mira Bellweather": {"inventory": []}, "Mira%20Bellweather": {"inventory": []}}}
        result = self.move(state, "Mira%20Bellweather")
        self.assertEqual(result["characters"]["Mira%20Bellweather"]["inventory"], ["spare twine"])
        self.assertEqual(result["characters"]["Mira Bellweather"]["inventory"], [])

    def test_quoted_name_is_not_rewritten(self):
        state = {"inventory": ["spare twine"], "characters": {"Mira Bellweather": {"inventory": []}}}
        with self.assertRaises(IntentError):
            self.move(state, '"Mira%20Bellweather"')

class FormatlessTextTests(unittest.TestCase):
    def test_final_pipe_is_literal_data(self):
        result = normalize_response('set note: text:remove x -> y |', {"note": ""}, [])
        self.assertEqual(result["final_state"]["note"], "remove x -> y |")

    def test_notations_share_the_same_patch(self):
        state = {"people": {"Mira Bellweather": {"note": ""}}}
        replies = [
            '[{"op":"replace","path":"people.Mira%20Bellweather.note","value":"ok |"}]',
            '[{"op":"replace","path":"/people/Mira%20Bellweather/note","value":"ok |"}]',
            'set: /people/Mira%20Bellweather/note\ntext: ok |',
            'set [people, "Mira Bellweather", note]: "ok |"',
        ]
        patches = [normalize_response(r, state, [])["normalized_patch"] for r in replies]
        self.assertTrue(all(p == patches[0] for p in patches))

"""Black-box DAIL recognition, application and independently scored outcomes."""
import json
import subprocess
import sys
import unittest
from pathlib import Path

DIRECTORY = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(DIRECTORY))
from application import apply_operations
from evaluation.array_identities_intent import unordered
from workbench.scoring import equal


class EndToEndContract(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.worker = subprocess.Popen(['node', str(DIRECTORY / 'parser.cjs')],
                                      stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                                      stderr=subprocess.PIPE, text=True)

    @classmethod
    def tearDownClass(cls):
        cls.worker.stdin.close()
        cls.worker.wait(timeout=10)
        cls.worker.stdout.close()
        cls.worker.stderr.close()

    def parse(self, reply, state, identities=None):
        payload = {'reply': reply, 'initial_state': state, 'array_identities': identities or []}
        self.worker.stdin.write(json.dumps(payload) + '\n')
        self.worker.stdin.flush()
        return json.loads(self.worker.stdout.readline())

    def apply(self, reply, state, identities=None):
        parsed = self.parse(reply, state, identities)
        self.assertTrue(parsed['ok'], parsed.get('diagnostics'))
        return apply_operations(state, parsed['operations'], identities or [])['final_state']

    def assertRejected(self, reply, state=None):
        state = state if state is not None else {'profile': {'note': 'old'}}
        parsed = self.parse(reply, state)
        if parsed['ok']:
            with self.assertRaises(ValueError, msg=reply):
                apply_operations(state, parsed['operations'], [])

    def test_mixed_separators_share_one_rule(self):
        state = {'profile': {'stats': {'score': 1}}}
        for reply in ['set /profile.stats/score: 7', 'set profile/stats.score: 7',
                      'set [profile,stats,score]: 7']:
            with self.subTest(reply=reply):
                self.assertEqual(self.apply(reply, state)['profile']['stats']['score'], 7)

    def test_unicode_and_literal_punctuation(self):
        state = {'a.b': {'c/d': 'old'}, 'profile': {'café': 'old'}}
        self.assertEqual(self.apply('set ["a.b","c/d"]: "keep . / , :"', state)['a.b']['c/d'],
                         'keep . / , :')
        self.assertEqual(self.apply('set [profile,café]: "touché"', state)['profile']['café'], 'touché')

    def test_inline_text_escapes_and_header_literal_text(self):
        state = {'profile': {'note': 'old'}}
        self.assertEqual(self.apply(r'set profile.note: text:line1\nline2', state)['profile']['note'],
                         'line1\nline2')
        self.assertEqual(self.apply('set: /profile/note\ntext: literal \\n', state)['profile']['note'],
                         'literal \\n')

    def test_punctuation_outside_quoted_value_is_neutral(self):
        state = {'profile': {'note': 'old'}}
        self.assertEqual(self.apply('set /profile/note: "done".', state)['profile']['note'], 'done')

    def test_explicit_empty_patch_and_punctuation_only_are_distinct(self):
        state = {'x': 1}
        for reply in ['[]', 'none', '```json\n[]\n```']:
            with self.subTest(reply=reply):
                self.assertEqual(self.apply(reply, state), state)
        for reply in ['', ';', '.', '***', '```\n;\n```']:
            with self.subTest(reply=reply):
                self.assertRejected(reply, state)

    def test_unclosed_quoted_value_is_not_repaired(self):
        self.assertRejected('set /profile/note: "done')

    def test_prose_between_competing_commands_rejects(self):
        self.assertRejected('set /profile/note: "one"\nor\nset /profile/note: "two"')

    def test_unlabeled_path_value_ambiguity_rejects(self):
        self.assertRejected('set "a" "b"', {'a': 'old', 'b': 'old'})

    def test_operation_words_inside_json_values_remain_data(self):
        state = {'items': []}
        ids = [{'path': ['items'], 'id_field': 'id'}]
        actual = self.apply('append /items: {"id":"new","note":"remove set move","nested":{"x":1}}',
                            state, ids)
        self.assertEqual(actual['items'], [{'id': 'new', 'note': 'remove set move', 'nested': {'x': 1}}])

    def test_readable_wrong_edit_still_fails_scoring(self):
        state = {'x': 1}
        actual = self.apply('set x: 7', state)
        self.assertFalse(equal(unordered(actual), unordered({'x': 8})))
        self.assertTrue(equal(unordered(actual), unordered({'x': 7})))

    def test_unknown_field_never_comes_from_expected_state(self):
        self.assertRejected('set missing: 7', {'x': 1})

    def test_textual_decimal_spelling_uses_path_delimiters(self):
        state = {'values': {'1': {'0': 'x'}, '1.0': 'y'}}
        expected = {'values': {'1': {'0': 'z'}, '1.0': 'y'}}
        self.assertEqual(self.apply('set values.1.0: "z"', state), expected)
        self.assertEqual(self.apply('set values.1/0: "z"', state), expected)
        literal = {'values': {'1': {'0': 'x'}, '1.0': 'z'}}
        self.assertEqual(self.apply('set ["values","1.0"]: "z"', state), literal)
        self.assertEqual(self.apply('set values.1%2E0: "z"', state), literal)


if __name__ == '__main__':
    unittest.main()

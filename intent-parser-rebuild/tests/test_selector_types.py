"""Preserve typed-prefixed versus plain-text path selector semantics."""
import json
import subprocess
import sys
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(HERE))
from application import apply_operations


class SelectorTypes(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.worker = subprocess.Popen(['node', str(HERE/'parser.cjs')], stdin=subprocess.PIPE,
                                      stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)

    @classmethod
    def tearDownClass(cls):
        cls.worker.stdin.close()
        cls.worker.wait(timeout=10)
        cls.worker.stdout.close()
        cls.worker.stderr.close()

    def operations(self, source):
        raw = 'copy ' + source + ' -> saved'
        self.worker.stdin.write(json.dumps({'reply': raw})+'\n')
        self.worker.stdin.flush()
        parsed = json.loads(self.worker.stdout.readline())
        self.assertTrue(parsed['ok'], parsed)
        return parsed['operations']

    def apply(self, source, values, relaxed=False):
        state = {'values': values, 'saved': []}
        ids = [{'path':['values'],'id_field':None}, {'path':['saved'],'id_field':None}]
        return apply_operations(state, self.operations(source), ids,
                                relax_edit_rules=relaxed)['final_state']['saved']

    def test_prefixed_numeric_selector_never_becomes_numeric_string_id(self):
        values = ['001','01','1','10']
        for source in ['/values/1', '.values/1', '/values.1', '.values.1']:
            with self.subTest(source=source):
                with self.assertRaises(ValueError):
                    self.apply(source, values)
                # The preserved, separately reviewed relaxed policy uses index 1.
                self.assertEqual(self.apply(source, values, relaxed=True), ['01'])
                self.assertNotEqual(self.apply(source, values, relaxed=True), ['1'])

    def test_quoted_numeric_string_and_zero_prefix_remain_literal(self):
        values = ['001','01','1','10']
        for source, expected in [('/values/"1"','1'), ('.values/"01"','01'),
                                 ('/values."001"','001')]:
            for relaxed in [False, True]:
                self.assertEqual(self.apply(source, values, relaxed), [expected])

    def test_nonleading_and_unquoted_grouped_paths_keep_textual_codec(self):
        values = ['001','01','1','10']
        for source in ['values.1','values/1','[values,1]']:
            self.assertEqual(self.apply(source, values), ['1'])
        with self.assertRaises(ValueError):
            self.apply('["values",1]', values)

    def test_json_scalar_types_survive_leading_and_mixed_separators(self):
        for source in ['/values/1','.values/1','/values.1','.values.1']:
            self.assertEqual(self.apply(source, [1,2]), [1])
        self.assertEqual(self.apply('/values/true', [True,False]), [True])
        self.assertEqual(self.apply('.values/null', [None,'ready']), [None])
        for source, values in [('/values/true',['true']), ('.values/null',['null'])]:
            with self.assertRaises(ValueError):
                self.apply(source, values)

    def test_textual_codec_preserves_number_and_boolean_spelling(self):
        values = ['1e3', 1000, 'TRUE', True, '-0', '1.0']
        for source, expected in [('values.1e3','1e3'), ('values/TRUE','TRUE'),
                                 ('[values,-0]','-0'), ('[values,1.0]','1.0')]:
            for relaxed in [False, True]:
                self.assertEqual(self.apply(source, values, relaxed), [expected])
        self.assertEqual(self.apply('/values/1e3', values), [1000])
        self.assertEqual(self.apply('.values/true', values), [True])

    def test_quoted_textual_components_preserve_the_text_codec(self):
        values = [5, 0, False, None]
        for source, expected in [('values."5"',5), ('values/"0"',0),
                                 ('values."false"',False), ('values."null"',None)]:
            self.assertEqual(self.apply(source, values), [expected])
        for source in ['/values/"5"', '.values/"0"', '["values","false"]',
                       '["values","null"]']:
            for relaxed in [False, True]:
                with self.assertRaises(ValueError):
                    self.apply(source, values, relaxed)
        for source in ['values."5"', 'values/"5"']:
            for relaxed in [False, True]:
                with self.assertRaises(ValueError):
                    self.apply(source, [5, '5'], relaxed)


if __name__ == '__main__':
    unittest.main()

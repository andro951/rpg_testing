import unittest

from evaluation import array_identities_intent as legacy
from evaluation.nullable_append import normalize_response


class NullableAppendTests(unittest.TestCase):
    def test_null_initializes_and_existing_array_appends(self):
        initial = {'hands': {'left': None, 'right': [{'id': 'pear'}]}, 'unused': None}
        ids = [{'path': ['hands', 'left'], 'id_field': 'id'},
               {'path': ['hands', 'right'], 'id_field': 'id'},
               {'path': ['unused'], 'id_field': None}]
        response = 'append hands.left: json:{"id":"milk"}\nappend hands.left: json:{"id":"bread"}\nappend hands.right: json:{"id":"apple"}'
        result = normalize_response(response, initial, 'literal_line', ids)
        self.assertEqual(result['final_state'], {'hands': {'left': [{'id': 'milk'}, {'id': 'bread'}],
                                                           'right': [{'id': 'pear'}, {'id': 'apple'}]},
                                                 'unused': None})
        self.assertIsNone(initial['hands']['left'])
        with self.assertRaises(ValueError):
            legacy.normalize_response(response, initial, 'literal_line', ids)

    def test_non_null_and_missing_targets_stay_invalid(self):
        for initial in ({'field': False}, {'field': 'text'}, {'field': {}}, {}):
            with self.subTest(initial=initial), self.assertRaises(ValueError):
                normalize_response('append field: text:pear', initial, 'literal_line', [])

    def test_identity_contract_and_atomicity(self):
        initial = {'field': None}
        ids = [{'path': ['field'], 'id_field': 'id'}]
        with self.assertRaisesRegex(ValueError, 'Missing array identity'):
            normalize_response('append field: json:{"id":"a"}', initial, 'literal_line', [])
        with self.assertRaisesRegex(ValueError, 'Duplicate'):
            normalize_response('append field: json:{"id":"a"}\nappend field: json:{"id":"a"}', initial, 'literal_line', ids)
        self.assertEqual(initial, {'field': None})


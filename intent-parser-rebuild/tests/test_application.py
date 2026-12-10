"""Independent checks of state semantics and ambiguity, without recognition."""
import copy
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from application import apply_operations


def ref(*parts):
    return {'kind': 'components', 'parts': list(parts), 'typed_parts': [True] * len(parts)}


class ApplicationContract(unittest.TestCase):
    def setUp(self):
        self.state = {'people': [{'id': 'a', 'score': 5}], 'archive': [],
                      'profile': {'note': 'unchanged', 'flag': False}}
        self.identities = [{'path': ['people'], 'id_field': 'id'},
                           {'path': ['archive'], 'id_field': 'id'}]

    def apply(self, operations, **options):
        return apply_operations(self.state, operations, self.identities, **options)['final_state']

    def test_delta_and_assignment_are_distinct(self):
        operation = {'op': 'update', 'path': ref('people', 'a', 'score'), 'value': 2}
        self.assertEqual(self.apply([operation])['people'][0]['score'], 2)
        self.assertEqual(self.apply([{**operation, 'semantic': 'numeric_delta'}])['people'][0]['score'], 7)
        with self.assertRaises(ValueError):
            self.apply([{**operation, 'semantic': 'numeric_delta', 'value': True}])

    def test_unlabeled_transfer_uses_element_and_collection_roles(self):
        result = self.apply([{'op': 'move', 'unlabeledPaths':
                              [ref('archive'), ref('people', 'a')]}])
        self.assertEqual(result['people'], [])
        self.assertEqual(result['archive'], [{'id': 'a', 'score': 5}])
        self.assertEqual(self.state['people'], [{'id': 'a', 'score': 5}])

    def test_copy_is_independent_and_sequence_resolves_updated_state(self):
        result = self.apply([{'op': 'copy', 'from': ref('people', 'a'), 'to': ref('archive')},
                             {'op': 'update', 'path': ref('archive', 'a', 'score'), 'value': 9}])
        self.assertEqual(result['archive'][0]['score'], 9)
        self.assertEqual(result['people'][0]['score'], 5)

    def test_failure_does_not_partially_change_input(self):
        snapshot = copy.deepcopy(self.state)
        with self.assertRaises(ValueError):
            self.apply([{'op': 'update', 'path': ref('profile', 'note'), 'value': 'changed'},
                        {'op': 'remove', 'path': ref('people', 'missing')}])
        self.assertEqual(self.state, snapshot)

    def test_complete_grammar_alternatives_require_one_material_edit(self):
        first = {'op': 'update', 'path': ref('profile', 'note'), 'value': 'x'}
        second = {'op': 'update', 'path': ref('profile', 'flag'), 'value': True}
        with self.assertRaisesRegex(ValueError, 'Ambiguous operation'):
            self.apply([{'alternatives': [first, second]}])
        self.assertEqual(self.apply([{'alternatives': [first, first]}])['profile']['note'], 'x')
        invalid = {'op': 'update', 'path': ref('absent'), 'value': True}
        self.assertEqual(self.apply([{'alternatives': [first, invalid]}])['profile']['note'], 'x')

    def test_literal_punctuation_is_not_reinterpreted(self):
        state = {'a.b': {'c/d': 3}, 'a': {'b': {'c': {'d': 99}}}}
        actual = apply_operations(state, [{'op': 'update', 'path': ref('a.b', 'c/d'), 'value': 7}], [])
        self.assertEqual(actual['final_state']['a.b']['c/d'], 7)
        self.assertEqual(actual['final_state']['a']['b']['c']['d'], 99)
        with self.assertRaises(ValueError):
            apply_operations({'a.b': 3}, [{'op': 'update', 'path': ref('a', 'b'), 'value': 7}], [])

    def test_duplicate_id_and_same_collection_transfer_reject(self):
        with self.assertRaises(ValueError):
            self.apply([{'op': 'append', 'path': ref('people'), 'value': {'id': 'a', 'score': 7}}])
        with self.assertRaises(ValueError):
            self.apply([{'op': 'move', 'from': ref('people', 'a'), 'to': ref('people')}])

    def test_reviewed_relaxation_follows_strict_attempt(self):
        operation = {'op': 'update', 'path': ref('people'), 'value': [{'id': 'b', 'score': 1}]}
        with self.assertRaises(ValueError):
            self.apply([operation], relax_edit_rules=False)
        self.assertEqual(self.apply([operation])['people'], [{'id': 'b', 'score': 1}])

    def test_display_root_requires_grammar_marker_and_real_property_wins(self):
        path = {**ref('root', 'x'), 'display_root': 'root'}
        op = {'op': 'update', 'path': path, 'value': 7}
        self.assertEqual(apply_operations({'x': 1}, [op], [])['final_state'], {'x': 7})
        self.assertEqual(apply_operations({'root': {'x': 1}, 'x': 2}, [op], [])['final_state'],
                         {'root': {'x': 7}, 'x': 2})
        with self.assertRaises(ValueError):
            apply_operations({'x': 1}, [{**op, 'path': ref('root', 'x')}], [])

    def test_relaxed_policy_cannot_hide_material_role_ambiguity(self):
        alternatives = [{'op': 'update', 'path': ref('profile', 'note'), 'value': 'x'},
                        {'op': 'update', 'path': ref('people', 'a'), 'value': {'id': 'b', 'score': 2}}]
        with self.assertRaisesRegex(ValueError, 'Ambiguous operation'):
            self.apply([{'alternatives': alternatives}])


if __name__ == '__main__':
    unittest.main()

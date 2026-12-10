"""General source shorthand and display-root resolution checks."""
import copy
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from application import apply_operations


def ref(*parts, typed=False):
    return {'kind': 'components', 'parts': list(parts),
            'typed_parts': [typed] * len(parts)}


class RecoveryApplication(unittest.TestCase):
    def test_unique_source_id_moves_complete_element(self):
        state = {'active': [{'record_id': 'q2', 'text': 'C:\\drafts\\file'}],
                 'archive': [], 'foreign_key': 'q2'}
        identities = [{'path': ['active'], 'id_field': 'record_id'},
                      {'path': ['archive'], 'id_field': 'record_id'}]
        original = copy.deepcopy(state)
        actual = apply_operations(state, [{'op': 'move', 'from': ref('q2'),
                                           'to': ref('archive')}], identities)['final_state']
        self.assertEqual(actual['active'], [])
        self.assertEqual(actual['archive'], original['active'])
        self.assertEqual(actual['foreign_key'], 'q2')
        self.assertEqual(state, original)

    def test_unique_source_id_resolves_nested_declared_collection(self):
        state = {'teams': [{'key': 'red', 'members': [{'id': 'b', 'score': 2}]}], 'archive': []}
        identities = [{'path': ['teams'], 'id_field': 'key'},
                      {'path': ['teams', None, 'members'], 'id_field': 'id'},
                      {'path': ['archive'], 'id_field': 'id'}]
        actual = apply_operations(state, [{'op': 'copy', 'from': ref('b'),
                                           'to': ref('archive')}], identities)['final_state']
        self.assertEqual(actual['archive'], [{'id': 'b', 'score': 2}])
        self.assertEqual(actual['teams'], state['teams'])

    def test_duplicate_source_identity_rejects_material_ambiguity(self):
        state = {'active': [{'id': 'q2', 'n': 1}], 'other': [{'id': 'q2', 'n': 2}], 'archive': []}
        identities = [{'path': [name], 'id_field': 'id'} for name in state]
        with self.assertRaisesRegex(ValueError, 'Ambiguous operation'):
            apply_operations(state, [{'op': 'copy', 'from': ref('q2'), 'to': ref('archive')}], identities)

    def test_foreign_key_is_not_a_source_identity(self):
        state = {'active': [{'id': 'other', 'foreign_key': 'q2'}], 'archive': []}
        identities = [{'path': [name], 'id_field': 'id'} for name in state]
        with self.assertRaises(ValueError):
            apply_operations(state, [{'op': 'move', 'from': ref('q2'), 'to': ref('archive')}], identities)

    def test_typed_source_does_not_coerce_numeric_identity(self):
        state = {'active': [{'id': 5}], 'archive': []}
        identities = [{'path': [name], 'id_field': 'id'} for name in state]
        with self.assertRaises(ValueError):
            apply_operations(state, [{'op': 'copy', 'from': ref('5', typed=True),
                                      'to': ref('archive')}], identities)
        actual = apply_operations(state, [{'op': 'copy', 'from': ref('5'),
                                           'to': ref('archive')}], identities)['final_state']
        self.assertEqual(actual['archive'], [{'id': 5}])

    def test_incomplete_multicomponent_source_is_not_globally_repaired(self):
        state = {'active': [{'id': 'q2'}], 'archive': []}
        identities = [{'path': [name], 'id_field': 'id'} for name in state]
        with self.assertRaises(ValueError):
            apply_operations(state, [{'op': 'move', 'from': ref('missing', 'q2'),
                                      'to': ref('archive')}], identities)

    def test_shorthand_does_not_discard_extra_operation_fields(self):
        state = {'active': [{'id': 'q2'}], 'archive': []}
        identities = [{'path': [name], 'id_field': 'id'} for name in state]
        with self.assertRaises(ValueError):
            apply_operations(state, [{'op': 'move', 'from': ref('q2'),
                                      'to': ref('archive'), 'value': 'extra'}], identities)

    def test_dot_display_marker_preserves_real_property(self):
        marked = {**ref('dot', 'x'), 'display_root': 'dot'}
        op = {'op': 'update', 'path': marked, 'value': 7}
        self.assertEqual(apply_operations({'x': 1}, [op], [])['final_state'], {'x': 7})
        self.assertEqual(apply_operations({'dot': {'x': 1}, 'x': 2}, [op], [])['final_state'],
                         {'dot': {'x': 7}, 'x': 2})
        with self.assertRaises(ValueError):
            apply_operations({'x': 1}, [{**op, 'path': ref('dot', 'x')}], [])


if __name__ == '__main__':
    unittest.main()

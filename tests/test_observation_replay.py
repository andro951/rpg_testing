import unittest

from evaluation import observation_replay


class ObservationReplayTests(unittest.TestCase):
    def test_explicit_json_string_appends_unchanged_value(self):
        state={'items':['old']}
        ids=[{'path':['items'],'id_field':None}]
        result=observation_replay.normalize_response(r'append items: json:" a \"b\"\\c\n "',state,'literal_line',ids)
        self.assertEqual(result['final_state'],{'items':['old',' a "b"\\c\n ']})
        self.assertEqual(result['normalizations'],['explicit-json-string-value'])
        self.assertEqual(state,{'items':['old']})

    def test_no_coercion_for_wrong_path_or_other_format(self):
        with self.assertRaises(ValueError):
            observation_replay.normalize_response('append unknown: json:"new"',{'items':[]},'literal_line',
                                                   [{'path':['items'],'id_field':None}])
        with self.assertRaises(ValueError):
            observation_replay.normalize_response('append items: json:"new"',{'items':[]},'json_dot',
                                                   [{'path':['items'],'id_field':None}])

    def test_existing_literal_quotes_remain_literal(self):
        r=observation_replay.normalize_response('set label: text:"a"',{'label':''},'literal_line',[])
        self.assertEqual(r['final_state'],{'label':'"a"'})


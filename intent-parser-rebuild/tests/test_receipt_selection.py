"""Saved-answer selection checks; no model calls and no score-based selection."""
import importlib.util
from pathlib import Path
import unittest

HERE = Path(__file__).resolve().parents[1]
spec = importlib.util.spec_from_file_location('prepare_corpus', HERE/'prepare_corpus.py')
prepare = importlib.util.module_from_spec(spec)
spec.loader.exec_module(prepare)


class ReceiptSelectionTests(unittest.TestCase):
    def test_review_is_not_answer(self):
        question = sorted(prepare.REVIEW_QUESTIONS)[0]
        record = {'calls':[
            {'messages':[{'content':'Task'}], 'response':{'text':'set count: 2','finish_reason':'stop'}},
            {'messages':[{'content':question}], 'response':{'text':'Yes\nCorrect.','finish_reason':'stop'}}]}
        reply, complete, source = prepare.selected_answer(record)
        self.assertEqual(reply,'set count: 2')
        self.assertTrue(complete)
        self.assertEqual(source,'last_answer_call:0')

    def test_latest_replacement_precedes_final_review(self):
        record = {'calls':[
            {'call_kind':'initial_answer','text':'set count: 1','finish_reason':'stop'},
            {'call_kind':'self_review','text':'No','finish_reason':'stop'},
            {'call_kind':'replacement_answer','text':'set count: 2','finish_reason':'stop'},
            {'call_kind':'self_review','text':'Yes','finish_reason':'stop'}]}
        self.assertEqual(prepare.selected_answer(record)[:2],('set count: 2',True))

    def test_provider_completed_before_local_settlement_error(self):
        record = {'status':'started','calls':[{'status':'error','received_before_settlement':{
            'raw_response':{'status':'completed','output':[
                {'type':'reasoning','content':[{'type':'output_text','text':'ignore'}]},
                {'type':'message','role':'assistant','status':'completed','content':[
                    {'type':'output_text','text':'copy [active,x2] -> [archive]'}]}]}}}]}
        self.assertEqual(prepare.selected_answer(record)[:2],('copy [active,x2] -> [archive]',True))

    def test_incomplete_provider_reply_is_not_completed_answer(self):
        record = {'calls':[{'received_before_settlement':{'raw_response':{
            'status':'incomplete','output':[{'type':'message','role':'assistant','status':'completed',
                'content':[{'type':'output_text','text':'set count: 2'}]}]}}}]}
        self.assertEqual(prepare.selected_answer(record)[:2],(None,False))

    def test_expected_state_does_not_select_reply(self):
        a = {'expected_state':{'count':1}, 'calls':[{'text':'set count: 2','finish_reason':'stop'}]}
        b = {**a,'expected_state':{'count':999}}
        self.assertEqual(prepare.selected_answer(a),prepare.selected_answer(b))


if __name__ == '__main__':
    unittest.main()

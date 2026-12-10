# Intent parser change: replay audit

Replayed 64,800 saved trials across nine model configurations and the five retained output formats. End-marked lines were excluded before parsing. No new inference was run, and saved replies and historical verdicts were not rewritten.

| Exact-state comparison | Trials |
| --- | ---: |
| Exact under the original evaluator | 58,111 |
| Exact under the new evaluator | 58,132 |
| Previously exact, now wrong or rejected | 0 |
| Newly exact, reviewed individually | 21 |
| No usable saved reply, not parsed | 1,364 |

Every gain came from the authentic Bramble inventory task. The response directly addressed the requested twine or destination but encoded spaces as %20. The new parser decodes the whole path component without making it positional or splitting the identifying name. Both removal and transfer results matched the expected final state. Expected states were used for evaluation only, never to choose a parser interpretation.

Replay evaluator fingerprint: 4a712c0f1e35f64e112b13ead22bb42f16d4931f26a670bc7bfbd1d96a92198e.

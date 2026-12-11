# In-browser models

The two small spoiler-talk classifiers that the tester runs in the browser, as int8 ONNX, with
their tokenisers. `models.json` lists every file with its SHA-256, the thresholds, and the Hugging
Face repository each model is published in.

| Folder | Model | Files | Licence |
| --- | --- | --- | --- |
| `lite/` | Lite: a 5.1M-parameter transformer trained from scratch and distilled from the SmolLM2-360M fine-tune | `onnx/model_int8.onnx` (5.2 MB), `tokeniser_pieces_masked.json` | CC0 1.0 |
| `standard/` | Standard: sentence-transformers/all-MiniLM-L6-v2 fine-tuned | `onnx/model_int8.onnx` (22.9 MB), `tokenizer.json` | Apache 2.0 |

`hf_namespace` in `models.json` is the single setting that names the Hugging Face account. When an
ONNX file is missing from this folder, `tools/tester/clf_setup.py` downloads it from
`https://huggingface.co/<hf_namespace>/<hf_repo>` and checks its SHA-256, so the repository works
with or without the weights committed.

The model cards on Hugging Face (also in each repository's README) describe the training data,
the measured results, the inputs and outputs, and the limits. In short: labels came from
open-weight LLMs with no human check, the test text was Reddit comments about past films, and the
models read English only.

import importlib
import os
import tempfile
import unittest
from pathlib import Path
from unittest.mock import AsyncMock, MagicMock, patch

import httpx
from fastapi import HTTPException

qa = importlib.import_module("app.application.use_cases.answer_question")


class RetrievalTests(unittest.TestCase):
    def test_bundled_knowledge_loads_without_docker(self):
        with patch.dict(os.environ, {}, clear=True):
            chunks = qa._load_chunks()
        self.assertGreater(len(chunks), 0)

    def test_accentless_question_matches_section_heading(self):
        chunk = qa.KnowledgeChunk("guide", "H-Smart", "Đặt cọc COD", "Người mua cần trả trước.")
        with patch.object(qa, "CHUNKS", [chunk]), patch.object(qa, "AVG_LENGTH", len(chunk.tokens)):
            matches = qa._retrieve("dat coc cod")
        self.assertEqual(matches[0][0], chunk)

    def test_nested_documents_are_loaded(self):
        with tempfile.TemporaryDirectory() as directory:
            nested = Path(directory) / "policies"
            nested.mkdir()
            (nested / "payment.md").write_text("# Thanh toán\n\n## COD\nCần đặt cọc.", encoding="utf-8")
            with patch.dict(os.environ, {"KNOWLEDGE_DIR": directory}):
                chunks = qa._load_chunks()
        self.assertEqual(chunks[0].source_id, "policies/payment")


class AnswerTests(unittest.IsolatedAsyncioTestCase):
    def setUp(self):
        self.env = patch.dict(os.environ, {
            "OPENAI_API_KEY": "test-key", "OPENAI_BASE_URL": "https://example.test/v1", "OPENAI_CHAT_MODEL": "test-model",
        })
        self.env.start()
        self.addCleanup(self.env.stop)
        self.chunk = qa.KnowledgeChunk("guide", "H-Smart", "COD", "Đơn COD cần đặt cọc trước khi gửi hàng.")

    def client(self, content="Câu trả lời từ API", error=None):
        response = MagicMock()
        response.json.return_value = {"choices": [{"message": {"content": content}}]}
        client = AsyncMock()
        client.post.return_value = response
        client.post.side_effect = error
        context = MagicMock()
        context.__aenter__ = AsyncMock(return_value=client)
        context.__aexit__ = AsyncMock(return_value=False)
        return context, client

    async def test_low_scoring_evidence_is_sent_to_api(self):
        context, client = self.client()
        with patch.object(qa, "_retrieve", return_value=[(self.chunk, 0.1)]), patch.object(qa.httpx, "AsyncClient", return_value=context):
            answer, citations = await qa.answer_question("COD?")
        self.assertEqual(answer, "Câu trả lời từ API")
        self.assertIn(self.chunk.text, client.post.call_args.kwargs["json"]["messages"][1]["content"])
        self.assertEqual(citations[0]["source_id"], "guide")

    async def test_general_question_calls_api_without_evidence(self):
        context, client = self.client()
        with patch.object(qa, "_retrieve", return_value=[]), patch.object(qa.httpx, "AsyncClient", return_value=context):
            answer, citations = await qa.answer_question("Giải thích quang hợp")
        client.post.assert_awaited_once()
        self.assertEqual(answer, "Câu trả lời từ API")
        self.assertEqual(citations, [])

    async def test_api_timeout_returns_document_answer(self):
        context, _ = self.client(error=httpx.ReadTimeout("timeout"))
        with patch.object(qa, "_retrieve", return_value=[(self.chunk, 0.1)]), patch.object(qa.httpx, "AsyncClient", return_value=context):
            answer, citations = await qa.answer_question("COD?")
        self.assertIn(self.chunk.text, answer)
        self.assertTrue(citations)

    async def test_api_timeout_does_not_return_unrelated_document(self):
        context, _ = self.client(error=httpx.ReadTimeout("timeout"))
        with patch.object(qa, "_retrieve", return_value=[(self.chunk, 0.1)]), patch.object(qa.httpx, "AsyncClient", return_value=context):
            with self.assertRaises(HTTPException) as caught:
                await qa.answer_question("Xin chào, trả lời ngắn.")
        self.assertEqual(caught.exception.status_code, 503)

    async def test_missing_key_returns_document_answer_even_with_low_score(self):
        with patch.dict(os.environ, {"OPENAI_API_KEY": ""}), patch.object(qa, "_retrieve", return_value=[(self.chunk, 0.1)]):
            answer, citations = await qa.answer_question("COD?")
        self.assertIn(self.chunk.text, answer)
        self.assertTrue(citations)

    async def test_missing_key_does_not_return_unrelated_document(self):
        with patch.dict(os.environ, {"OPENAI_API_KEY": ""}), patch.object(qa, "_retrieve", return_value=[(self.chunk, 0.1)]):
            with self.assertRaises(HTTPException) as caught:
                await qa.answer_question("Xin chào, trả lời ngắn.")
        self.assertEqual(caught.exception.status_code, 503)

    async def test_invalid_api_answer_uses_document_fallback(self):
        context, _ = self.client(content="")
        with patch.object(qa, "_retrieve", return_value=[(self.chunk, 1)]), patch.object(qa.httpx, "AsyncClient", return_value=context):
            answer, _ = await qa.answer_question("COD?")
        self.assertIn(self.chunk.text, answer)

    async def test_api_failure_without_evidence_remains_unavailable(self):
        context, _ = self.client(error=httpx.ReadTimeout("timeout"))
        with patch.object(qa, "_retrieve", return_value=[]), patch.object(qa.httpx, "AsyncClient", return_value=context):
            with self.assertRaises(HTTPException) as caught:
                await qa.answer_question("Giải thích quang hợp")
        self.assertEqual(caught.exception.status_code, 503)


if __name__ == "__main__":
    unittest.main()

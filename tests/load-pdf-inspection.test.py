"""Tooling-only tests; run by the real-PDF launcher, not the Node application."""
import importlib.util
from pathlib import Path
import unittest
import sys

sys.dont_write_bytecode = True

path = Path(__file__).resolve().parents[1] / "scripts/load/inspect-pdf.py"
spec = importlib.util.spec_from_file_location("load_pdf_inspector", path)
inspector = importlib.util.module_from_spec(spec)
spec.loader.exec_module(inspector)


class IdentityPhraseTests(unittest.TestCase):
    def test_arabic_name_is_detected_in_logical_order(self):
        text = inspector.normalized("الموظف: أمين تجريبي اج\nالرتبة: مهندس")
        self.assertTrue(inspector.contains_phrase(text, "تجريبي اج"))

    def test_adjacent_arabic_label_prefix_is_not_another_family(self):
        text = inspector.normalized("الرتبة: مهندس تجريبي ابتداء من التاريخ")
        self.assertFalse(inspector.contains_phrase(text, "تجريبي اب"))

    def test_latin_name_suffix_must_not_match_longer_words(self):
        self.assertFalse(inspector.contains_phrase("Synthetic AAA", "Synthetic AA"))
        self.assertFalse(inspector.contains_phrase("Loading", "Load"))

    def test_newline_between_name_tokens_is_allowed(self):
        text = inspector.normalized("Load\nSynthetic AA")
        self.assertTrue(inspector.contains_phrase(text, "Synthetic AA"))

    def test_visual_order_and_direction_controls_are_supported(self):
        text = inspector.normalized("\u200f" + "أمين"[::-1])
        self.assertTrue(inspector.contains_phrase(text, "أمين"))


if __name__ == "__main__":
    unittest.main()

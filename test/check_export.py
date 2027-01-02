"""Opens exported workbooks with openpyxl and the exported Word file with python-docx, and compares them with the originals.

Run: node test/export-for-check.mjs out && python3 test/check_export.py out
"""
import sys
from pathlib import Path

from docx import Document
from openpyxl import load_workbook

out = Path(sys.argv[1])
original = load_workbook(Path(__file__).parent.parent / "samples" / "new-tessaby-freight-review.xlsx")
for name in ("send.xlsx", "review.xlsx"):
    book = load_workbook(out / name)
    expected = original.sheetnames + (["Answer review"] if name == "review.xlsx" else [])
    assert book.sheetnames == expected, book.sheetnames
    changed = 0
    for before in original:
        after = book[before.title]
        assert after.merged_cells.ranges == before.merged_cells.ranges
        assert after.freeze_panes == before.freeze_panes
        assert [str(d.sqref) for d in after.data_validations.dataValidation] == [str(d.sqref) for d in before.data_validations.dataValidation]
        assert {k: v.width for k, v in after.column_dimensions.items()} == {k: v.width for k, v in before.column_dimensions.items()}
        assert {k: v.height for k, v in after.row_dimensions.items()} == {k: v.height for k, v in before.row_dimensions.items()}
        for row in before.iter_rows():
            for a in row:
                b = after[a.coordinate]
                look = lambda c: repr((c.font, c.fill, c.border, c.alignment, c.number_format))
                assert look(a) == look(b), a.coordinate
                if a.value != b.value:
                    assert a.value is None and a.column in (3, 4), a.coordinate
                    changed += 1
    first = book["Access and people"]["C5"]
    # openpyxl reads any text that starts with "=" as a formula, so look at the stored flag instead.
    assert first.value == "=1+1" and first.quotePrefix, first.value
    assert changed == 19 + 9, changed
    print(name, "ok:", changed, "cells filled, layout unchanged")

before = Document(Path(__file__).parent / "fixtures" / "brindlewick-review.docx")
after = Document(out / "word.docx")
assert [p.text for p in after.paragraphs] == [p.text for p in before.paragraphs]
assert len(after.tables) == len(before.tables)
changed = 0
for a, b in zip(before.tables, after.tables):
    assert a.style.name == b.style.name
    assert [c.width for c in a.columns] == [c.width for c in b.columns]
    for r, (x, y) in enumerate(zip(a.rows, b.rows, strict=True)):
        for c, (old, new) in enumerate(zip(x.cells, y.cells, strict=True)):
            if old.text != new.text:
                assert old.text == "" and r > 0 and c > 1, (r, c)
                changed += 1
assert after.tables[0].cell(1, 2).text == "Answer 0"
assert after.tables[0].cell(1, 3).text == "Line one\nline <two> & é"
assert after.tables[1].cell(1, 2).text == "Answer 3\nLine one\nline <two> & é"
assert changed == 7, changed
print("word.docx ok:", changed, "cells filled, layout unchanged")

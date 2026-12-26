"""Opens exported workbooks with openpyxl and compares them with the original.

Run: node test/export-for-check.mjs out && python3 test/check_export.py out
"""
import sys
from pathlib import Path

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

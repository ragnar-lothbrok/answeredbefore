"""Makes test/fixtures/brindlewick-review.docx, a Word questionnaire for an invented company.

Run: python3 scripts/make_docx_fixture.py   (needs python-docx)
"""
import datetime as dt
from pathlib import Path

from docx import Document

doc = Document()
doc.add_heading("Brindlewick Logistics supplier review", 1)
doc.add_paragraph("Please answer every row.")
first = doc.add_table(rows=1, cols=4)
first.style = "Table Grid"
rows = [
    ("Ref", "Question", "Answer", "Comment"),
    ("1", "Is MFA enforced for staff who access production?", "", ""),
    ("2", "Is customer data encrypted at rest and in transit?", "", ""),
    ("3", "Does the product support screen readers?", "", ""),
]
for i, values in enumerate(rows):
    cells = first.rows[0].cells if i == 0 else first.add_row().cells
    for cell, value in zip(cells, values):
        cell.text = value
doc.add_paragraph("Second part")
second = doc.add_table(rows=2, cols=3)
second.style = "Table Grid"
for cell, value in zip(second.rows[0].cells, ("Ref", "Question", "Answer")):
    cell.text = value
second.rows[1].cells[0].text = "4"
question = second.rows[1].cells[1].paragraphs[0]
question.add_run("State your RTO.")
question.add_run().add_break()
question.add_run("Give it in hours.")
props = doc.core_properties
props.author = "answeredbefore samples"
props.last_modified_by = "answeredbefore samples"
props.created = props.modified = dt.datetime(2026, 12, 1, 9, 0, 0)
out = Path(__file__).resolve().parent.parent / "test" / "fixtures" / "brindlewick-review.docx"
out.parent.mkdir(exist_ok=True)
doc.save(out)

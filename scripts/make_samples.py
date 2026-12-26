"""Makes the sample files. All companies, questions and answers are invented.

Run: python3 scripts/make_samples.py   (needs openpyxl)
"""
import csv
import datetime as dt
from pathlib import Path

from openpyxl import Workbook
from openpyxl.styles import Alignment, Border, Font, PatternFill, Side
from openpyxl.worksheet.datavalidation import DataValidation

OUT = Path(__file__).resolve().parent.parent / "samples"
D = dt.date
STAMP = dt.datetime(2026, 12, 1, 9, 0, 0)
line = Side(style="thin", color="B8C2CC")
box = Border(left=line, right=line, top=line, bottom=line)


def header(ws, row, titles, colour):
    for i, title in enumerate(titles, 1):
        c = ws.cell(row, i, title)
        c.font = Font(bold=True, color="FFFFFF")
        c.fill = PatternFill("solid", fgColor=colour)
        c.border = box


def save(wb, name):
    wb.properties.creator = "answeredbefore samples"
    wb.properties.created = wb.properties.modified = STAMP
    wb.save(OUT / name)


def past_bank():
    wb = Workbook()
    ws = wb.active
    ws.title = "Access"
    header(ws, 1, ["No", "Question", "Answer", "Comments", "Answered on"], "3B4A5A")
    rows = [
        ("Do employees need multi-factor authentication to reach production systems?", "Yes", "Hardware keys or an authenticator app for every production login.", D(2026, 9, 14)),
        ("Can customers log in with single sign-on?", "Yes", "SAML 2.0 and OIDC.", D(2026, 9, 14)),
        ("Do you review user access rights every quarter?", "Yes", "Each system owner signs off the review.", D(2026, 9, 14)),
        ("How quickly is access removed when an employee leaves?", "Within one working day.", "", D(2025, 3, 3)),
        ("Are shared accounts prohibited?", "Yes", "", D(2026, 9, 14)),
        ("Are background checks carried out on new employees before they start?", "Yes", "Where local law allows.", D(2024, 11, 20)),
        ("Do staff complete security awareness training every year?", "Yes", "On joining and every January.", D(2026, 9, 14)),
    ]
    for i, (q, a, c, d) in enumerate(rows, 1):
        ws.append([i, q, a, c, d])
        ws.cell(i + 1, 5).number_format = "dd mmm yyyy"
    ws2 = wb.create_sheet("Data")
    header(ws2, 1, ["No", "Question", "Answer", "Comments", "Answered on"], "3B4A5A")
    rows = [
        ("Is customer data encrypted at rest?", "Yes", "AES-256.", D(2026, 9, 15)),
        ("Is customer data encrypted in transit?", "Yes", "TLS 1.2 or higher.", D(2026, 9, 15)),
        ("How long do you keep customer data after the contract ends?", "90 days, then it is deleted.", "", D(2025, 2, 10)),
        ("Will you notify customers of a data breach within 72 hours?", "Yes", "By email to the security contact you give us.", D(2026, 9, 15)),
        ("In which countries is customer data stored?", "Ireland and Germany.", "", D(2026, 9, 15)),
        ("Are backup restores tested?", "Yes", "Every quarter.", D(2026, 9, 15)),
        ("Are laptop hard drives encrypted?", "Yes", "Full disk encryption, checked by our device management tool.", D(2026, 9, 15)),
    ]
    for i, (q, a, c, d) in enumerate(rows, 1):
        ws2.append([i, q, a, c, d])
        ws2.cell(i + 1, 5).number_format = "dd mmm yyyy"
    for s in (ws, ws2):
        for col, w in zip("ABCDE", (5, 62, 28, 50, 14)):
            s.column_dimensions[col].width = w
    save(wb, "past-orrenfield-bank-2026.xlsx")


def past_health():
    rows = [
        ["Ref", "Security question", "Response", "Date"],
        ["A1", "Do you have a documented incident response plan?", "Yes, tested twice a year.", "2026-04-22"],
        ["A2", "Do you have an external penetration test at least once a year?", "Yes. An independent firm tests the product and network each spring. We shared the summary with Quillmark Health.", "2026-04-22"],
        ["A3", "How often do you run vulnerability scans?", "Weekly on all hosts.", "2026-04-22"],
        ["A4", "Are critical patches applied within 7 days?", "Yes", "2026-04-22"],
        ["A5", "How long do you keep customer data after the contract ends?", "30 days, then it is deleted.", "2026-04-22"],
        ["A6", "Do you maintain a disaster recovery plan?", "See above", "2026-04-22"],
        ["A7", "What is your recovery time objective?", "4 hours", "2026-04-22"],
        ["A8", "Do you have a current SOC 2 Type 2 report?", "Yes, shared under a confidentiality agreement.", "2026-04-22"],
        ["A9", "Is customer data used to train machine learning models?", "No", "2026-04-22"],
        ["A10", "Do you scan source code for security flaws?", "- Yes, on every change\n- Findings block the release", "2026-04-22"],
        ["A11", "Please provide a list of your subprocessors.", "The list is on our trust page.", "2026-04-22"],
        ["A12", "Who is responsible for information security in your company?", "The head of security, who reports to the CTO.", "2026-04-22"],
    ]
    with open(OUT / "past-quillmark-health-2026.csv", "w", newline="", encoding="utf-8") as f:
        csv.writer(f).writerows(rows)


def new_freight():
    wb = Workbook()
    info = wb.active
    info.title = "Instructions"
    info["A1"] = "Tessaby Freight supplier security review"
    info["A1"].font = Font(bold=True, size=16, color="7A3B12")
    info["A3"] = "Fill in the Answer and Comment columns on the next two sheets. Tessaby Freight is an invented company."
    info.column_dimensions["A"].width = 90
    parts = {
        "Access and people": [
            ("Access control", None),
            ("1.1", "Is MFA enforced for staff who access production?"),
            ("1.2", "Do you support SSO for customer logins?"),
            ("1.3", "Are user access rights reviewed quarterly?"),
            ("1.4", "When an employee is terminated, how soon do you revoke their access?"),
            ("1.5", "Are shared accounts allowed?"),
            ("People", None),
            ("2.1", "Are background checks carried out on employees and contractors before they start?"),
            ("2.2", "Is annual security training mandatory for employees?"),
            ("2.3", "Who owns information security in your company?"),
        ],
        "Data and operations": [
            ("Data protection", None),
            ("3.1", "Is customer data encrypted at rest and in transit?"),
            ("3.2", "Is client data encrypted while in transit over the network?"),
            ("3.3", "What is your data retention period once the contract has ended?"),
            ("3.4", "In the event of a breach, are customers informed within 24 hours?"),
            ("3.5", "Will our data be used to train machine learning models?"),
            ("Operations", None),
            ("4.1", "Is an independent pen test performed annually?"),
            ("4.2", "Are critical patches applied within 7 days?"),
            ("4.3", "Is a DR plan in place?"),
            ("4.4", "State your RTO."),
            ("4.5", "Do you scan source code for security flaws?"),
            ("4.6", "Does the product support screen readers?"),
        ],
    }
    for title, rows in parts.items():
        ws = wb.create_sheet(title)
        ws.merge_cells("A1:D1")
        ws["A1"] = f"Tessaby Freight: {title.lower()}"
        ws["A1"].font = Font(bold=True, size=14, color="7A3B12")
        ws.row_dimensions[1].height = 28
        header(ws, 3, ["Ref", "Question", "Answer", "Comment"], "7A3B12")
        dv = DataValidation(type="list", formula1='"Yes,No,Not applicable"', allow_blank=True, showErrorMessage=False)
        ws.add_data_validation(dv)
        r = 4
        for ref, q in rows:
            if q is None:
                ws.merge_cells(start_row=r, start_column=1, end_row=r, end_column=4)
                ws.cell(r, 1, ref).font = Font(bold=True)
                for c in range(1, 5):
                    ws.cell(r, c).fill = PatternFill("solid", fgColor="F3E3D3")
            else:
                ws.cell(r, 1, ref)
                ws.cell(r, 2, q)
                for c in range(1, 5):
                    ws.cell(r, c).border = box
                    ws.cell(r, c).alignment = Alignment(wrap_text=True, vertical="top")
                for c in (3, 4):
                    ws.cell(r, c).fill = PatternFill("solid", fgColor="FFFBEA")
                dv.add(ws.cell(r, 3))
            r += 1
        for col, w in zip("ABCD", (7, 60, 30, 46)):
            ws.column_dimensions[col].width = w
        ws.freeze_panes = "A4"
    save(wb, "new-tessaby-freight-review.xlsx")


OUT.mkdir(exist_ok=True)
past_bank()
past_health()
new_freight()

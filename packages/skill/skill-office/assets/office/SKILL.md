---
name: office
description: Create, read, edit, and validate Word, PowerPoint, and Excel files; render Office files and PDFs; convert or recalculate. Load first to enable document_render, document_convert, document_recalculate.
---

# Office tasks

`document_render`, `document_convert`, and `document_recalculate` become available on the next step; if one is missing later, load `office` again. Bundled Python includes `pypdf` for existing PDFs.

python-docx, python-pptx, and openpyxl cannot open legacy `.doc`, `.ppt`, or `.xls` files; convert them with `document_convert` first.
Word: edit runs/styles/tables; `paragraph.text` drops formatting; CJK needs `w:eastAsia`+`run.font.name`.
PowerPoint: python-pptx doesn't measure text fit; render changed slides for overflow.
Excel: keep sheets/formulas; openpyxl writes formulas without calculated values; use `document_recalculate` when results must show.
PDF: `convert_document` reports engine/structure/layout limits; don't flatten design.
Visual check: render output with `document_render` (UI: `browser_screenshot`+`read_image`) and inspect it before claiming fidelity; state limits.
Keep originals unless asked to replace.

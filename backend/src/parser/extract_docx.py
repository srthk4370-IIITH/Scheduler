import io
from docx import Document
from docx.text.paragraph import Paragraph
from docx.table import Table

def extract_docx(data: bytes) -> str:
    doc = Document(io.BytesIO(data))
    content = []

    for item in doc.iter_inner_content():

        if isinstance(item, Paragraph):
            text = item.text.strip()
            if text:
                content.append(text)

        elif isinstance(item, Table):
            for row in item.rows:
                cells = [cell.text.strip() for cell in row.cells]
                content.append(" | ".join(cells))

    return "\n".join(content)
from . import extract_docx, extract_images, extract_pdf, validation
from .models import FileInfo, ParsedDoc


def parse_document(data: bytes) -> ParsedDoc:
    file_info: FileInfo = validation.validate(data)
    file_type = file_info.file_type

    if file_type == "pdf":
        content = extract_pdf.extract_pdf(data)
    elif file_type == "docx":
        content = extract_docx.extract_docx(data)
    elif file_type in ("png", "jpeg"):
        content = extract_images.extract_image(data)
    elif file_type in ("txt", "md"):
        content = data.decode("utf-8")
    else:
        raise ValueError(f"Unsupported file type: {file_type}")

    return ParsedDoc(metadata=file_info, content=content)

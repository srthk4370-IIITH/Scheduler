
import io
import zipfile

import pypdfium2 as pdfium
from PIL import Image

from .models import FileInfo


limit = 10 * 1024 * 1024  # 10 MB


def validate(data: bytes) -> FileInfo:
    size = len(data)

    # 1. Check file size first
    if size > limit:
        raise ValueError("File exceeds maximum allowed size")

    if size == 0:
        raise ValueError("Empty file")

    # 2. Detect file type
    file_type = _detect_type(data)

    # 3. Validate and collect metadata
    if file_type == "pdf":
        page_count = _check_pdf(data)
        return FileInfo(file_type=file_type, size=size, page_count=page_count)

    elif file_type in ("png", "jpeg"):
        width, height = _check_image(data)
        return FileInfo(
            file_type=file_type,
            size=size,
            width=width,
            height=height
        )

    elif file_type == "docx":
        _check_docx(data)

    elif file_type == "txt":
        _check_text(data)

    return FileInfo(file_type=file_type, size=size)


def _detect_type(data: bytes) -> str:
    if data.startswith(b"%PDF-"):
        return "pdf"

    if data.startswith(b"\x89PNG\r\n\x1a\n"):
        return "png"

    if data.startswith(b"\xff\xd8\xff"):
        return "jpeg"

    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            names = set(z.namelist())

            if "[Content_Types].xml" in names and "word/document.xml" in names:
                return "docx"

    except zipfile.BadZipFile:
        pass

    try:
        data.decode("utf-8")
        return "txt"
    except UnicodeDecodeError:
        raise ValueError("Unsupported file format")


def _check_text(data: bytes) -> bool:
    try:
        data.decode("utf-8")
        return True
    except UnicodeDecodeError as e:
        raise ValueError("Invalid UTF-8 text file") from e


def _check_pdf(data: bytes) -> int:
    try:
        pdf = pdfium.PdfDocument(io.BytesIO(data))

        try:
            page_count = len(pdf)

            if page_count == 0:
                raise ValueError("PDF contains no pages")

            return page_count

        finally:
            pdf.close()

    except ValueError:
        raise
    except Exception as e:
        raise ValueError("Invalid or corrupted PDF") from e


def _check_image(data: bytes) -> tuple[int, int]:
    try:
        with Image.open(io.BytesIO(data)) as img:
            img.verify()

        # Reopen because verify() invalidates the image object.
        with Image.open(io.BytesIO(data)) as img:
            width, height = img.size

            return width, height

    except ValueError:
        raise
    except Exception as e:
        raise ValueError("Invalid or corrupted image") from e


def _check_docx(data: bytes) -> None:
    import xml.etree.ElementTree as ET

    try:
        with zipfile.ZipFile(io.BytesIO(data)) as docx:
            names = set(docx.namelist())

            required = {
                "[Content_Types].xml",
                "word/document.xml"
            }

            if not required.issubset(names):
                raise ValueError("Invalid DOCX structure")
            
            # Check decompressed size
            total_size = sum(info.file_size for info in docx.infolist())

            if total_size > limit:
                raise ValueError("DOCX decompressed size exceeds limit")

            # Check archive integrity
            if docx.testzip() is not None:
                raise ValueError("Corrupted DOCX archive")

            # Validate mandatory XML files
            for filename in required:
                try:
                    ET.fromstring(docx.read(filename))
                except ET.ParseError as e:
                    raise ValueError(f"Invalid DOCX XML: {filename}") from e

    except zipfile.BadZipFile as e:
        raise ValueError("Invalid DOCX archive") from e

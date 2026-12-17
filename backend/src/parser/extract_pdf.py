import pypdfium2 as pdfium
import io
from . import ocr


def extract_pdf(data: bytes) -> str:
    pdf_content = ""

    pdf = pdfium.PdfDocument(io.BytesIO(data))

    try:
        for x in range(len(pdf)):
            page = pdf[x]

            try:
                text_page = page.get_textpage()

                try:
                    text = text_page.get_text_range()
                    l = _extract_images(page)
                    ocrtext = ""
                    if _needs_ocr(text) and len(l) > 0:
                        ocrtext = extract_page_ocr(page)
                    elif len(l) > 0:
                        ocrtext = extract_images_ocr(l)

                    pdf_content += f"Page {x + 1}:\n{text}\n{ocrtext}\n"

                finally:
                    text_page.close()

            finally:
                page.close()

    finally:
        pdf.close()

    return pdf_content


def _needs_ocr(text: str) -> bool:
    if not text.strip():
        return True

    score = 0

    if len(text.strip()) < 30:
        score += 1

    if text.count("\ufffd") > 7:
        score += 1

    printable_ratio = sum(
        char.isprintable() for char in text
    ) / len(text)

    if printable_ratio < 0.5:
        score += 1

    return score >= 2

def _extract_images(page: pdfium.PdfPage):
    l = []
    for x in page.get_objects():
        if x.type == pdfium.raw.FPDF_PAGEOBJ_IMAGE:
            l.append(x)
    return l


def extract_page_ocr(page) -> str:
    bitmap = page.render(scale=2)

    try:
        image = bitmap.to_pil().copy()
        return ocr.extract_ocr(image)
    finally:
        bitmap.close()


def extract_images_ocr(image_objects) -> str:
    extracted_text = []

    for image_obj in image_objects:
        bitmap = image_obj.get_bitmap(render=True)

        try:
            pil_image = bitmap.to_pil()
            text = ocr.extract_ocr(pil_image)

            if text.strip():
                extracted_text.append(text)

        finally:
            bitmap.close()

    return "\n".join(extracted_text)
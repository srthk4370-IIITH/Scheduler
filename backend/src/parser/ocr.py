from rapidocr import RapidOCR
from PIL import Image

engine = RapidOCR()

def extract_ocr(image: Image.Image) -> str:
    result = engine(image)

    if not result or not result.txts:
        return ""

    return "\n".join(result.txts)
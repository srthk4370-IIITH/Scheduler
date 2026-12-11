import io
from PIL import Image
from . import ocr

def extract_image(data: bytes):
    img = Image.open(io.BytesIO(data)).copy()
    text = ocr.extract_ocr(img)
    return text
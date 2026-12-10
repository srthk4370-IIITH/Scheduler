import os
import base64
from dotenv import load_dotenv
from cryptography.hazmat.primitives.ciphers.aead import AESGCM

load_dotenv()

ENCRYPTION_KEY = base64.b64decode(
    os.environ["APP_ENCRYPTION_KEY"]
)

aes = AESGCM(ENCRYPTION_KEY)


def encrypt_api_key(api_key: str) -> str:
    nonce = os.urandom(12)

    ciphertext = aes.encrypt(
        nonce,
        api_key.encode(),
        None
    )

    return base64.b64encode(nonce + ciphertext).decode()


def decrypt_api_key(encrypted_key: str) -> str:
    raw = base64.b64decode(encrypted_key)
    nonce, ciphertext = raw[:12], raw[12:]

    decrypted = aes.decrypt(
        nonce,
        ciphertext,
        None
    )

    return decrypted.decode()
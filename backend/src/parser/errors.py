class ParserFailed(Exception):
    def __init__(self):
        super().__init__("Parser Failed.")

class FileTooLarge(ParserFailed):
    def __init__(self):
        super().__init__("Parser Failed. File is too large")

class UnsupportedType(ParserFailed):
    def __init__(self):
        super().__init__("Parser Failed. Type unsupported.")

class CorruptFile(ParserFailed):
    def __init__(self):
        super().__init__("Parser Failed. Corrupt File.")
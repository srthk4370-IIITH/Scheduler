from dataclasses import dataclass

@dataclass
class FileInfo:
    file_type: str
    size: int
    page_count: int | None = None
    width: int | None = None
    height: int | None = None

@dataclass
class ParsedDoc:
    metadata: FileInfo
    content: str
from dataclasses import dataclass
from typing import Optional


@dataclass(frozen=True)
class Detection:
    label: str
    class_id: int
    score: float
    bbox: list[float]
    translated_label: str
    attributes: Optional[dict[str, dict[str, object]]] = None

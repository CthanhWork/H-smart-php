from pydantic import BaseModel
from typing import Optional


class DetectionResponse(BaseModel):
    label: str
    class_id: int
    score: float
    bbox: list[float]
    translated_label: str
    attributes: Optional[dict[str, dict[str, object]]] = None


class PredictResponse(BaseModel):
    label: str
    confidence: float
    translated_label: str
    num_detections: int
    detections: list[DetectionResponse]

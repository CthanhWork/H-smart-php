from contextlib import asynccontextmanager

from fastapi import FastAPI

from app.application.use_cases.predict_image import PredictImageUseCase
from app.infrastructure.config.settings import get_settings
from app.infrastructure.detectors.yolo_detector import DemoDetector, YoloDetector
from app.infrastructure.detectors.abo_attribute_classifier import AboAttributeClassifier
from app.presentation.api.routes.health import router as health_router
from app.presentation.api.routes.assistant import router as assistant_router
from app.presentation.api.routes.listing_description import router as listing_description_router
from app.presentation.api.routes.predict import router as predict_router


@asynccontextmanager
async def lifespan(app: FastAPI):
    settings = get_settings()
    attribute_classifier = None
    if not settings.demo_mode and settings.attribute_model_path.exists():
        attribute_classifier = AboAttributeClassifier(settings.attribute_model_path, settings.device or "cpu", settings.attribute_color_threshold, settings.attribute_material_threshold)
    detector = DemoDetector() if settings.demo_mode else YoloDetector(
        model_path=settings.model_path,
        score_threshold=settings.score_threshold,
        device=settings.device,
        attribute_classifier=attribute_classifier,
    )
    app.state.detector = detector
    app.state.predict_image_use_case = PredictImageUseCase(detector=detector)
    yield


def create_app() -> FastAPI:
    app = FastAPI(
        title="H-Smart AI Service",
        version="0.1.0",
        description="Household object detection and grounded H-Smart question answering.",
        lifespan=lifespan,
    )
    app.include_router(health_router)
    app.include_router(predict_router)
    app.include_router(assistant_router)
    app.include_router(listing_description_router)
    return app


app = create_app()

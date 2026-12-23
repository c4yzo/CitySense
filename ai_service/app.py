"""FastAPI entrypoint for the standalone CitySense YOLOv8 verification microservice."""

from __future__ import annotations

from contextlib import asynccontextmanager
from typing import Any

from fastapi import FastAPI, File, HTTPException, UploadFile
from fastapi.concurrency import run_in_threadpool

from inference_service import InferenceService


def create_app(inference_service: InferenceService | None = None) -> FastAPI:
    """Create FastAPI app, loading YOLO weights once during startup unless injected."""

    @asynccontextmanager
    async def lifespan(application: FastAPI):
        if inference_service is not None:
            application.state.inference_service = inference_service
        elif getattr(application.state, "inference_service", None) is None:
            application.state.inference_service = InferenceService()
        yield

    application = FastAPI(
        title="CitySense AI Verification Service",
        version="1.0.0",
        lifespan=lifespan,
    )

    if inference_service is not None:
        application.state.inference_service = inference_service

    @application.get("/health")
    async def health() -> dict[str, Any]:
        service: InferenceService | None = getattr(
            application.state, "inference_service", None
        )
        if service is None:
            raise HTTPException(
                status_code=503,
                detail="AI model weights are not loaded.",
            )
        return {
            "status": "ok",
            "service": "citysense-ai",
            "modelLoaded": True,
            "classes": service.class_names,
            "confThreshold": service.conf_threshold,
        }

    @application.post("/predict")
    async def predict(
        file: UploadFile | None = File(default=None),
        photo: UploadFile | None = File(default=None),
    ) -> dict[str, Any]:
        service: InferenceService | None = getattr(
            application.state, "inference_service", None
        )
        if service is None:
            raise HTTPException(
                status_code=503,
                detail="AI model weights are not loaded.",
            )

        upload = file or photo
        if upload is None:
            raise HTTPException(
                status_code=400,
                detail="An image file must be provided under form field 'file' or 'photo'.",
            )

        image_bytes = await upload.read()
        try:
            prediction = await run_in_threadpool(service.predict_bytes, image_bytes)
        except ValueError as err:
            raise HTTPException(status_code=400, detail=str(err)) from err

        return prediction

    return application


app = create_app()

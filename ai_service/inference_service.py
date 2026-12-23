"""Headless YOLOv8 inference service with in-memory image decoding and thread-safe locking."""

from __future__ import annotations

import os
import threading
from pathlib import Path
from typing import Any, Callable

import cv2
import numpy as np
from ultralytics import YOLO

from label_config import normalize_label

DEFAULT_MODEL_PATH = Path(__file__).resolve().parent / "model" / "best.pt"
DEFAULT_CONF_THRESHOLD = float(os.getenv("AI_CONF_THRESHOLD", "0.25"))


class InferenceService:
    """Loads best.pt once and runs thread-safe headless YOLO predictions in memory."""

    def __init__(
        self,
        model_path: str | Path | None = None,
        conf_threshold: float = DEFAULT_CONF_THRESHOLD,
        model_factory: Callable[[str], Any] | None = None,
    ) -> None:
        resolved_path = Path(
            model_path or os.getenv("MODEL_PATH", str(DEFAULT_MODEL_PATH))
        )
        if model_factory is None and not resolved_path.is_file():
            raise FileNotFoundError(f"YOLO model weights not found at: {resolved_path}")

        self.model_path = resolved_path
        self.conf_threshold = float(conf_threshold)
        self._lock = threading.Lock()
        factory = model_factory or YOLO
        self._model = factory(str(resolved_path))

    @property
    def class_names(self) -> dict[int, str]:
        names = getattr(self._model, "names", {})
        if isinstance(names, dict):
            return {int(k): str(v) for k, v in names.items()}
        if isinstance(names, list):
            return {idx: str(name) for idx, name in enumerate(names)}
        return {}

    def _resolve_raw_label(self, class_id: int) -> str:
        names = getattr(self._model, "names", {})
        if isinstance(names, dict):
            return str(names.get(class_id, class_id))
        if isinstance(names, list) and 0 <= class_id < len(names):
            return str(names[class_id])
        return str(class_id)

    def predict_bytes(self, image_bytes: bytes) -> dict[str, Any]:
        """Decode image bytes in memory, run YOLO inference, and return normalized prediction."""
        if not image_bytes:
            raise ValueError("Uploaded image file is empty.")

        buffer = np.frombuffer(image_bytes, dtype=np.uint8)
        image = cv2.imdecode(buffer, cv2.IMREAD_COLOR)
        if image is None:
            raise ValueError("Unable to decode uploaded bytes as a valid image.")

        with self._lock:
            results = self._model.predict(
                source=image,
                conf=self.conf_threshold,
                save=False,
                verbose=False,
            )

        detections: list[dict[str, Any]] = []
        for result in results or []:
            boxes = getattr(result, "boxes", None)
            if boxes is None:
                continue
            for box in boxes:
                class_id = int(box.cls[0])
                raw_label = self._resolve_raw_label(class_id)
                confidence = round(float(box.conf[0]), 4)
                xyxy = box.xyxy[0]
                bbox = [int(round(float(coord))) for coord in xyxy[:4]]
                detections.append(
                    {
                        "rawLabel": raw_label,
                        "predictedCategory": normalize_label(raw_label),
                        "confidence": confidence,
                        "bbox": bbox,
                    }
                )

        detections.sort(key=lambda item: item["confidence"], reverse=True)
        primary = next(
            (det for det in detections if det["predictedCategory"] is not None),
            None,
        )

        if primary is None:
            return {
                "predictedCategory": None,
                "confidence": 0.0,
                "rawLabel": None,
                "detections": detections,
            }

        return {
            "predictedCategory": primary["predictedCategory"],
            "confidence": primary["confidence"],
            "rawLabel": primary["rawLabel"],
            "detections": detections,
        }

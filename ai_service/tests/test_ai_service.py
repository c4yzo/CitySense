"""Tests for the CitySense YOLOv8 FastAPI microservice."""

from __future__ import annotations

import sys
from pathlib import Path
from types import SimpleNamespace

import cv2
import numpy as np
from fastapi.testclient import TestClient

AI_SERVICE_DIR = Path(__file__).resolve().parents[1]
if str(AI_SERVICE_DIR) not in sys.path:
    sys.path.insert(0, str(AI_SERVICE_DIR))

from app import create_app  # noqa: E402
from inference_service import InferenceService  # noqa: E402
from label_config import normalize_label  # noqa: E402


def _make_png_bytes(width: int = 64, height: int = 64) -> bytes:
    image = np.zeros((height, width, 3), dtype=np.uint8)
    image[:, :] = (40, 120, 200)
    ok, encoded = cv2.imencode(".png", image)
    assert ok
    return encoded.tobytes()


class _FakeBox:
    def __init__(self, cls_id: int, conf: float, xyxy: list[float]) -> None:
        self.cls = [cls_id]
        self.conf = [conf]
        self.xyxy = [np.array(xyxy, dtype=float)]


class _FakeYoloModel:
    def __init__(self, detections: list[_FakeBox]) -> None:
        self.names = {
            0: "pothole",
            1: "pipe_leak",
            2: "broken_trash_can",
            3: "trash_overflow",
        }
        self._detections = detections

    def predict(self, source, conf=0.25, save=False, verbose=False):
        filtered = [box for box in self._detections if float(box.conf[0]) >= conf]
        return [SimpleNamespace(boxes=filtered)]


def test_label_normalization_maps_all_model_classes() -> None:
    assert normalize_label("pothole") == "pothole"
    assert normalize_label("Pothole") == "pothole"
    assert normalize_label("broken_trash_can") == "garbage"
    assert normalize_label("trash_overflow") == "garbage"
    assert normalize_label("pipe_leak") == "flooding"
    assert normalize_label("unknown_class") is None


def test_predict_multi_box_picks_highest_confidence_and_handles_zero_box() -> None:
    multi_service = InferenceService(
        model_path="best.pt",
        conf_threshold=0.25,
        model_factory=lambda _p: _FakeYoloModel(
            [
                _FakeBox(0, 0.41, [10, 10, 40, 40]),
                _FakeBox(3, 0.88, [5, 5, 50, 50]),
            ]
        ),
    )
    app = create_app(inference_service=multi_service)
    client = TestClient(app)

    health_res = client.get("/health")
    assert health_res.status_code == 200
    assert health_res.json()["modelLoaded"] is True

    png_bytes = _make_png_bytes()
    pred_res = client.post(
        "/predict",
        files={"file": ("trash.png", png_bytes, "image/png")},
    )
    assert pred_res.status_code == 200
    body = pred_res.json()
    assert body["predictedCategory"] == "garbage"
    assert body["rawLabel"] == "trash_overflow"
    assert body["confidence"] == 0.88
    assert len(body["detections"]) == 2

    empty_service = InferenceService(
        model_path="best.pt",
        conf_threshold=0.25,
        model_factory=lambda _p: _FakeYoloModel([]),
    )
    empty_client = TestClient(create_app(inference_service=empty_service))
    empty_res = empty_client.post(
        "/predict",
        files={"file": ("blank.png", png_bytes, "image/png")},
    )
    assert empty_res.status_code == 200
    assert empty_res.json()["predictedCategory"] is None
    assert empty_res.json()["detections"] == []


def test_predict_rejects_corrupt_image_bytes() -> None:
    service = InferenceService(
        model_path="best.pt",
        model_factory=lambda _p: _FakeYoloModel([]),
    )
    client = TestClient(create_app(inference_service=service))
    res = client.post(
        "/predict",
        files={"file": ("bad.png", b"not-an-image", "image/png")},
    )
    assert res.status_code == 400


def test_real_best_pt_model_loads_and_runs_headless() -> None:
    real_service = InferenceService()
    assert set(real_service.class_names.values()) == {
        "pothole",
        "pipe_leak",
        "broken_trash_can",
        "trash_overflow",
    }
    client = TestClient(create_app(inference_service=real_service))
    health = client.get("/health")
    assert health.status_code == 200
    assert health.json()["modelLoaded"] is True

    blank_png = _make_png_bytes(128, 128)
    res = client.post(
        "/predict",
        files={"file": ("blank.png", blank_png, "image/png")},
    )
    assert res.status_code == 200
    assert "predictedCategory" in res.json()
    assert "detections" in res.json()

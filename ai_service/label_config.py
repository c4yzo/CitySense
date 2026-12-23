"""Central mapping between raw YOLOv8 model.names labels and canonical Node.js categories."""

# Trained best.pt model.names:
#   {0: 'pothole', 1: 'pipe_leak', 2: 'broken_trash_can', 3: 'trash_overflow'}
RAW_TO_CANONICAL_CATEGORY: dict[str, str] = {
    "pothole": "pothole",
    "road_damage": "pothole",
    "broken_trash_can": "garbage",
    "trash_overflow": "garbage",
    "garbage": "garbage",
    "trash": "garbage",
    "waste": "garbage",
    "pipe_leak": "flooding",
    "water_leak": "flooding",
    "flooding": "flooding",
    "drainage": "flooding",
    "streetlight": "streetlight",
    "street_light": "streetlight",
    "broken_streetlight": "streetlight",
}


def normalize_label(raw_label: str | None) -> str | None:
    """Normalize a raw YOLO class label to the canonical backend category key."""
    if not raw_label or not isinstance(raw_label, str):
        return None
    key = raw_label.strip().lower().replace("-", "_").replace(" ", "_")
    return RAW_TO_CANONICAL_CATEGORY.get(key)

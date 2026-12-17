"""AutoPixel G3M subscription input rules."""
import re

ALIASES = {"g3m", "gemini_3m", "gemini-3m", "gemini3m"}
DEFAULT_COST = 3.5


def normalize_secret(raw: str) -> str:
    text = raw.strip()
    codes = re.split(r"[\s,，]+", text)
    if len(codes) == 2 and codes[0] != codes[1] and all(re.fullmatch("[0-9]{8}", c) for c in codes):
        return ",".join(codes)
    key = re.sub(r"\s+", "", text).upper().rstrip("=")
    if re.fullmatch("[A-Z2-7]{16,}", key) and not key.isdigit():
        return key
    raise ValueError("G3M 需提供至少 16 位 Base32 密钥或两组不同的 8 位备用码")


def queue_snapshot(data: dict) -> dict:
    """Keep only display fields in the live task context and SSE events."""
    return {
        "queuePosition": data.get("queue_position", -1),
        "queueTotal": data.get("queue_total"),
        "etaMinMinutes": data.get("eta_min_minutes"),
        "etaMaxMinutes": data.get("eta_max_minutes"),
        "estimatedWait": data.get("estimated_wait_seconds", 0),
        "stageLabel": data.get("stage_label") or "",
        "stage": data.get("stage") or 0,
        "totalStages": data.get("total_stages") or 6,
        "upstreamStatus": data.get("status", "queued"),
    }

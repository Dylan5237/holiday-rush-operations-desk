import json

from .data import ROW_COUNTS
from .sco_data import dataset_manifest, import_dataset


PINNED_FINGERPRINT = "3f12cd64e5f12a24aa81bdb3e9869318fab5f7cdc182c3c00203030583d031a2"


def install_snapshot(folder):
    source = dataset_manifest(folder)
    if source.get("version") != PINNED_FINGERPRINT:
        raise ValueError("The dataset files do not match the pinned official CrunchCo snapshot")
    report = import_dataset(folder)
    totals = report.get("totals", {})
    if (report.get("error") or not report.get("ok")
            or totals.get("readbackRows") != sum(ROW_COUNTS.values())
            or any(totals.get(key) for key in (
                "missingRows", "extraRows", "valueMismatchRows", "invalidRows", "duplicateRows", "orphanRows",
            ))):
        raise RuntimeError(json.dumps(report.get("error") or {"totals": totals}))
    return {"mode": report["mode"], "totals": totals}

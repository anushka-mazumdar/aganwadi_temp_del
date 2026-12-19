# Offline sync queue for Anganwadi workers (low-bandwidth support)
from fastapi import APIRouter
from pydantic import BaseModel
from typing import List, Optional
from datetime import datetime
import json, os

router = APIRouter()

SYNC_QUEUE_FILE = "data/offline_queue.json"

class OfflineRecord(BaseModel):
    anganwadi_id: str
    worker_name: str
    district: str
    mandal: str
    supply_type: str
    quantity_received_kg: float
    delivery_date: str
    beneficiaries_count: int
    notes: Optional[str] = ""
    synced: bool = False
    timestamp: Optional[str] = None


@router.post("/submit")
def submit_offline_record(record: OfflineRecord):
    record.timestamp = datetime.now().isoformat()
    record.synced = True

    queue = []
    if os.path.exists(SYNC_QUEUE_FILE):
        with open(SYNC_QUEUE_FILE) as f:
            queue = json.load(f)

    queue.append(record.dict())

    with open(SYNC_QUEUE_FILE, "w") as f:
        json.dump(queue, f, indent=2)

    return {
        "status": "synced",
        "message": f"Record for {record.anganwadi_id} synced successfully",
        "total_synced": len(queue)
    }


@router.get("/pending")
def get_pending_syncs():
    if not os.path.exists(SYNC_QUEUE_FILE):
        return {"pending": [], "count": 0}
    with open(SYNC_QUEUE_FILE) as f:
        queue = json.load(f)
    return {"pending": queue[-20:], "count": len(queue)}

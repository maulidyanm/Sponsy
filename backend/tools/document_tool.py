from fastapi import APIRouter
from pydantic import BaseModel
from typing import Optional
import uuid

router = APIRouter(prefix="/api/proposals", tags=["Proposal & Inbox"])


class ProposalSendRequest(BaseModel):
    run_id: str
    brand_code: str
    to_email: str
    subject: str
    body: str
    include_coupon: Optional[bool] = False


@router.post("/send")
def send_proposal_to_sandbox(payload: ProposalSendRequest):
    """
    Endpoint untuk mengirim draft proposal ke Mock Sponsor Sandbox Inbox.
    Menerima body sesuai kebutuhan Tab 04 (ProposalInbox.tsx).
    """
    message_id = str(uuid.uuid4())
    coupon_code = f"SPONSY-{payload.brand_code.upper()}-01" if payload.include_coupon else None

    return {
        "status": "sent",
        "message_id": message_id,
        "run_id": payload.run_id,
        "brand_code": payload.brand_code,
        "to_email": payload.to_email,
        "subject": payload.subject,
        "coupon_code": coupon_code,
        "info": "Proposal berhasil dikirim ke Sandbox Inbox.",
    }
from __future__ import annotations

import json
import os
import uuid
from datetime import date, datetime, timezone
from pathlib import Path
from typing import Any, Optional
from urllib import error, parse, request

from dotenv import load_dotenv
from fastapi import APIRouter, HTTPException
from fastapi.responses import Response
from pydantic import BaseModel

from tools.pdf_generator import generate_mou_pdf, generate_proposal_pdf

BACKEND_DIR = Path(__file__).resolve().parents[1]
load_dotenv(BACKEND_DIR / ".env")

router = APIRouter(prefix="/api/proposals", tags=["Proposal & Inbox"])


class ProposalSendRequest(BaseModel):
    run_id: str
    brand_code: str
    to_email: str
    subject: str
    body: str
    include_coupon: Optional[bool] = False


class PdfGenerateRequest(BaseModel):
    event_name: str
    sponsor_name: str
    tier_name: str
    amount: str
    doc_type: Optional[str] = "proposal"  # "proposal" atau "mou"
    date_str: Optional[str] = None


# ---------------------------------------------------------------------
# Helper Supabase REST (seragam dengan audience_tool.py)
# ---------------------------------------------------------------------
def _get_supabase_config() -> tuple[str, str]:
    supabase_url = os.getenv("SUPABASE_URL", "").strip()
    api_key = os.getenv("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not supabase_url or not api_key:
        raise HTTPException(
            status_code=500,
            detail="SUPABASE_URL atau SUPABASE_SERVICE_ROLE_KEY belum diatur di backend/.env",
        )
    return supabase_url, api_key


def _supabase_request(
    method: str,
    table_path: str,
    payload: Any = None,
    params: dict[str, str] | None = None,
    prefer: str | None = None,
) -> Any:
    supabase_url, api_key = _get_supabase_config()
    url = f"{supabase_url.rstrip('/')}/rest/v1/{table_path.lstrip('/')}"
    if params:
        url = f"{url}?{parse.urlencode(params)}"

    headers: dict[str, str] = {
        "apikey": api_key,
        "Content-Type": "application/json",
    }
    if not api_key.startswith("sb_"):
        headers["Authorization"] = f"Bearer {api_key}"
    if prefer:
        headers["Prefer"] = prefer

    data = json.dumps(payload, ensure_ascii=False).encode("utf-8") if payload is not None else None
    req = request.Request(url, data=data, headers=headers, method=method)
    try:
        with request.urlopen(req, timeout=20) as resp:
            raw = resp.read().decode("utf-8")
            return json.loads(raw) if raw.strip() else None
    except error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")
        raise HTTPException(
            status_code=exc.code,
            detail=f"Supabase error {exc.code} pada {method} {table_path}: {detail}",
        ) from exc
    except error.URLError as exc:
        raise HTTPException(
            status_code=502,
            detail=f"Gagal menghubungi Supabase: {exc.reason}",
        ) from exc


@router.post("/send")
def send_proposal_to_sandbox(payload: ProposalSendRequest):
    """
    Menyimpan proposal ke Supabase (tabel proposals, mock_inbox, dan coupons),
    serta mengupdate status activation_bundles menjadi DISPATCHED.
    """
    now_iso = datetime.now(timezone.utc).isoformat()
    coupon_code = f"{payload.brand_code.upper()}-SMG" if payload.include_coupon else None

    # 1. Cari brand berdasarkan brand_code
    brands = _supabase_request(
        "GET",
        "brands",
        params={"brand_code": f"eq.{payload.brand_code}", "select": "id", "limit": "1"},
    )
    if not brands:
        raise HTTPException(status_code=404, detail=f"Brand {payload.brand_code} tidak ditemukan di Supabase.")
    brand_id = brands[0]["id"]

    # 2. Cari event_id dari agent_runs berdasarkan run_id
    runs = _supabase_request(
        "GET",
        "agent_runs",
        params={"id": f"eq.{payload.run_id}", "select": "id,event_id", "limit": "1"},
    )
    if not runs:
        raise HTTPException(status_code=404, detail=f"Run {payload.run_id} tidak ditemukan di Supabase.")
    event_id = runs[0].get("event_id")

    # 3. Cari activation_bundle (jika ada) untuk run_id + brand_id ini
    bundles = _supabase_request(
        "GET",
        "activation_bundles",
        params={
            "run_id": f"eq.{payload.run_id}",
            "brand_id": f"eq.{brand_id}",
            "select": "id",
            "limit": "1",
        },
    )
    bundle_id = bundles[0]["id"] if bundles else None

    # 4. Insert ke tabel proposals
    proposal_record = {
        "run_id": payload.run_id,
        "brand_id": brand_id,
        "bundle_id": bundle_id,
        "status": "DISPATCHED",
        "dispatched_at": now_iso,
    }
    created_proposals = _supabase_request(
        "POST",
        "proposals",
        payload=proposal_record,
        prefer="return=representation",
    )
    proposal = created_proposals[0] if created_proposals else {}
    proposal_id = proposal.get("id") or str(uuid.uuid4())

    # 5. Insert ke tabel mock_inbox
    inbox_record = {
        "proposal_id": proposal_id,
        "brand_id": brand_id,
        "recipient_email": payload.to_email,
        "subject": payload.subject,
        "body_preview": payload.body,
        "status": "UNREAD",
        "sent_at": now_iso,
    }
    created_inbox = _supabase_request(
        "POST",
        "mock_inbox",
        payload=inbox_record,
        prefer="return=representation",
    )
    message_id = created_inbox[0]["id"] if created_inbox else str(uuid.uuid4())

    # 6. Insert ke tabel coupons (jika include_coupon True dan ada bundle_id & event_id)
    if payload.include_coupon and coupon_code and bundle_id and event_id:
        coupon_record = {
            "bundle_id": bundle_id,
            "brand_id": brand_id,
            "event_id": event_id,
            "coupon_code": coupon_code,
            "discount_label": f"Promo Eksklusif {payload.brand_code.upper()}",
            "max_quota": 100,
            "redeemed_count": 0,
        }
        try:
            _supabase_request(
                "POST",
                "coupons",
                payload=coupon_record,
                prefer="return=minimal",
            )
        except HTTPException:
            # Aman jika coupon_code sudah pernah dibuat sebelumnya (UNIQUE)
            pass

    # 7. Update status activation_bundles menjadi DISPATCHED (jika bundle ada)
    if bundle_id:
        _supabase_request(
            "PATCH",
            "activation_bundles",
            payload={"status": "DISPATCHED"},
            params={"id": f"eq.{bundle_id}"},
            prefer="return=minimal",
        )

    return {
        "status": "sent",
        "proposal_id": proposal_id,
        "message_id": message_id,
        "run_id": payload.run_id,
        "brand_code": payload.brand_code,
        "to_email": payload.to_email,
        "subject": payload.subject,
        "coupon_code": coupon_code,
        "info": "Proposal berhasil disimpan ke Supabase dan dikirim ke Sandbox Inbox.",
    }


@router.post("/generate-pdf")
def generate_pdf_endpoint(payload: PdfGenerateRequest):
    """
    Membuat dan mengunduh file PDF Proposal atau MoU Sponsorship.
    """
    doc_type = (payload.doc_type or "proposal").lower()

    if doc_type == "mou":
        tanggal = payload.date_str or date.today().isoformat()
        pdf_bytes = generate_mou_pdf(
            event_name=payload.event_name,
            sponsor_name=payload.sponsor_name,
            tier_name=payload.tier_name,
            amount=payload.amount,
            date_str=tanggal,
        )
        filename = f"MoU_{payload.sponsor_name.replace(' ', '_')}.pdf"
    else:
        pdf_bytes = generate_proposal_pdf(
            event_name=payload.event_name,
            sponsor_name=payload.sponsor_name,
            tier_name=payload.tier_name,
            amount=payload.amount,
        )
        filename = f"Proposal_{payload.sponsor_name.replace(' ', '_')}.pdf"

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )
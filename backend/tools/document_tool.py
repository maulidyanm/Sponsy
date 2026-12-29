from __future__ import annotations

import json
import os
import re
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


class InboxStatusUpdateRequest(BaseModel):
    status: str  # "UNREAD", "READ", "REPLIED", "ACCEPTED", "REJECTED"


# ---------------------------------------------------------------------
# Helper Supabase REST & Utilitas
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
    except (error.URLError, TimeoutError, OSError) as exc:
        reason = getattr(exc, "reason", str(exc))
        raise HTTPException(
            status_code=502,
            detail=f"Gagal menghubungi Supabase: {reason}",
        ) from exc


def _find_brand_by_code(brand_code: str) -> dict[str, Any] | None:
    """
    Mencari brand di tabel brands secara tahan perbedaan huruf besar/kecil
    (cek nilai asli, .upper(), dan .lower()).
    """
    raw = brand_code.strip()
    candidates: list[str] = []
    for c in (raw, raw.upper(), raw.lower()):
        if c and c not in candidates:
            candidates.append(c)

    for candidate in candidates:
        brands = _supabase_request(
            "GET",
            "brands",
            params={"brand_code": f"eq.{candidate}", "select": "id,brand_code", "limit": "1"},
        )
        if brands:
            return brands[0]
    return None


def _sanitize_filename(name: str, fallback: str = "Dokumen") -> str:
    """
    Membersihkan nama sponsor agar aman dipakai di header Content-Disposition.
    """
    cleaned = re.sub(r'[\\/*?:"<>|\r\n]+', "_", (name or "").strip())
    cleaned = re.sub(r"\s+", "_", cleaned).strip("_.")
    return cleaned[:80] or fallback


# ---------------------------------------------------------------------
# Fungsi untuk dipanggil Node 05 (agent_tool.py)
# ---------------------------------------------------------------------
def compile_proposal_and_mou(
    run_id: str,
    event_id: str,
    bundles: list[dict[str, Any]] | None = None,
) -> dict[str, Any]:
    """
    Dipanggil oleh Node 05 di agent_tool.py untuk menyiapkan daftar proposal & MoU
    dari activation bundles yang sudah disusun.
    Mengembalikan dict dengan key "proposals".
    """
    proposals: list[dict[str, Any]] = []
    now_iso = datetime.now(timezone.utc).isoformat()

    for bundle in bundles or []:
        brand_id = bundle.get("brand_id")
        bundle_id = bundle.get("id") or bundle.get("bundle_id")
        suggested_coupon = (
            bundle.get("coupon_code") or bundle.get("suggested_coupon_code")
        )

        proposals.append(
            {
                "run_id": run_id,
                "event_id": event_id,
                "brand_id": brand_id,
                "bundle_id": bundle_id,
                "suggested_coupon_code": suggested_coupon,
                "status": bundle.get("status") or "DRAFT",
                "prepared_at": now_iso,
            }
        )

    return {"proposals": proposals}


# ---------------------------------------------------------------------
# Endpoints Proposals, PDF, Inbox, dan Kupon
# ---------------------------------------------------------------------
@router.get("")
def get_proposals(run_id: Optional[str] = None, brand_code: Optional[str] = None):
    """
    Mengambil daftar proposals dari Supabase agar status terkirim di Tab 04
    tetap tampil setelah refresh.
    """
    params: dict[str, str] = {
        "select": "id,run_id,brand_id,bundle_id,status,dispatched_at",
        "order": "dispatched_at.desc",
    }
    if run_id:
        params["run_id"] = f"eq.{run_id}"
    if brand_code:
        brand = _find_brand_by_code(brand_code)
        if not brand:
            return {"items": [], "count": 0}
        params["brand_id"] = f"eq.{brand['id']}"

    items = _supabase_request("GET", "proposals", params=params) or []
    return {"items": items, "count": len(items)}


@router.post("/send")
def send_proposal_to_sandbox(payload: ProposalSendRequest):
    """
    Menyimpan proposal ke Supabase (tabel proposals, mock_inbox, dan coupons),
    serta mengupdate status activation_bundles menjadi DISPATCHED.
    """
    now_iso = datetime.now(timezone.utc).isoformat()

    # 1. Cari brand berdasarkan brand_code (case-insensitive)
    brand = _find_brand_by_code(payload.brand_code)
    if not brand:
        raise HTTPException(
            status_code=404,
            detail=f"Brand {payload.brand_code} tidak ditemukan di Supabase.",
        )
    brand_id = brand["id"]
    canonical_brand_code = str(brand.get("brand_code") or payload.brand_code).upper()

    # 2. Cari event_id dari agent_runs berdasarkan run_id
    runs = _supabase_request(
        "GET",
        "agent_runs",
        params={"id": f"eq.{payload.run_id}", "select": "id,event_id", "limit": "1"},
    )
    if not runs:
        raise HTTPException(
            status_code=404,
            detail=f"Run {payload.run_id} tidak ditemukan di Supabase.",
        )
    event_id = runs[0].get("event_id")

    # 3. Cari activation_bundle (jika ada) untuk run_id + brand_id ini
    bundles = _supabase_request(
        "GET",
        "activation_bundles",
        params={
            "run_id": f"eq.{payload.run_id}",
            "brand_id": f"eq.{brand_id}",
            "select": "id,coupon_code,include_coupon",
            "limit": "1",
        },
    )
    bundle = bundles[0] if bundles else None
    bundle_id = bundle["id"] if bundle else None
    bundle_coupon = (bundle.get("coupon_code") or "").strip() if bundle else ""
    bundle_include_coupon = (
        bool(bundle.get("include_coupon"))
        if bundle and bundle.get("include_coupon") is not None
        else False
    )
    should_include_coupon = (
        bundle_include_coupon
        if payload.include_coupon is None
        else bool(payload.include_coupon)
    )

    coupon_code: Optional[str] = None
    if should_include_coupon:
        coupon_code = bundle_coupon or f"{canonical_brand_code}-SPONSY"

    # 4. Insert ke tabel proposals (cek dulu agar tidak dobel jika sudah ada untuk run_id + brand_id)
    existing_proposals = _supabase_request(
        "GET",
        "proposals",
        params={
            "run_id": f"eq.{payload.run_id}",
            "brand_id": f"eq.{brand_id}",
            "select": "id",
            "limit": "1",
        },
    )
    if existing_proposals:
        proposal_id = existing_proposals[0]["id"]
        _supabase_request(
            "PATCH",
            "proposals",
            payload={"status": "DISPATCHED", "dispatched_at": now_iso, "bundle_id": bundle_id},
            params={"id": f"eq.{proposal_id}"},
            prefer="return=minimal",
        )
    else:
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

    # 6. Insert ke tabel coupons (hanya abaikan 409 duplicate)
    if should_include_coupon and coupon_code and bundle_id and event_id:
        coupon_record = {
            "bundle_id": bundle_id,
            "brand_id": brand_id,
            "event_id": event_id,
            "coupon_code": coupon_code,
            "discount_label": f"Promo Eksklusif {canonical_brand_code}",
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
        except HTTPException as exc:
            if exc.status_code != 409:
                raise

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
        "brand_code": canonical_brand_code,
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
    safe_sponsor = _sanitize_filename(payload.sponsor_name, fallback="Sponsor")

    if doc_type == "mou":
        tanggal = payload.date_str or date.today().isoformat()
        pdf_bytes = generate_mou_pdf(
            event_name=payload.event_name,
            sponsor_name=payload.sponsor_name,
            tier_name=payload.tier_name,
            amount=payload.amount,
            date_str=tanggal,
        )
        filename = f"MoU_{safe_sponsor}.pdf"
    else:
        pdf_bytes = generate_proposal_pdf(
            event_name=payload.event_name,
            sponsor_name=payload.sponsor_name,
            tier_name=payload.tier_name,
            amount=payload.amount,
        )
        filename = f"Proposal_{safe_sponsor}.pdf"

    return Response(
        content=pdf_bytes,
        media_type="application/pdf",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@router.get("/inbox")
def get_mock_inbox(brand_code: Optional[str] = None):
    """
    Mengambil daftar pesan dari tabel mock_inbox di Supabase.
    Opsional filter berdasarkan brand_code.
    """
    params: dict[str, str] = {
        "select": "id,proposal_id,brand_id,recipient_email,subject,body_preview,status,sent_at",
        "order": "sent_at.desc",
    }

    if brand_code:
        brand = _find_brand_by_code(brand_code)
        if not brand:
            return {"items": [], "count": 0}
        params["brand_id"] = f"eq.{brand['id']}"

    items = _supabase_request("GET", "mock_inbox", params=params) or []
    return {"items": items, "count": len(items)}


@router.patch("/inbox/{message_id}/status")
def update_inbox_status(message_id: str, payload: InboxStatusUpdateRequest):
    """
    Memperbarui status pesan di mock_inbox (misal simulasi sponsor menerima/menolak).
    """
    allowed_statuses = {"UNREAD", "READ", "REPLIED", "ACCEPTED", "REJECTED"}
    new_status = payload.status.upper().strip()
    if new_status not in allowed_statuses:
        raise HTTPException(
            status_code=400,
            detail=f"Status tidak valid. Gunakan salah satu dari: {', '.join(sorted(allowed_statuses))}",
        )

    updated = _supabase_request(
        "PATCH",
        "mock_inbox",
        payload={"status": new_status},
        params={"id": f"eq.{message_id}"},
        prefer="return=representation",
    )
    if not updated:
        raise HTTPException(status_code=404, detail=f"Pesan {message_id} tidak ditemukan.")

    return {
        "status": "updated",
        "item": updated[0],
    }


@router.get("/coupons")
def get_coupons(brand_code: Optional[str] = None):
    """
    Mengambil daftar kupon sponsorship dari tabel coupons di Supabase.
    """
    params: dict[str, str] = {
        "select": "id,bundle_id,brand_id,event_id,coupon_code,discount_label,max_quota,redeemed_count",
    }

    if brand_code:
        brand = _find_brand_by_code(brand_code)
        if not brand:
            return {"items": [], "count": 0}
        params["brand_id"] = f"eq.{brand['id']}"

    items = _supabase_request("GET", "coupons", params=params) or []
    return {"items": items, "count": len(items)}


@router.post("/coupons/{coupon_code}/redeem")
def redeem_coupon(coupon_code: str):
    """
    Simulasi penukaran kupon: menambah redeemed_count sebesar 1 jika kuota masih tersedia.
    """
    code_upper = coupon_code.upper().strip()
    coupons = _supabase_request(
        "GET",
        "coupons",
        params={"coupon_code": f"eq.{code_upper}", "select": "*", "limit": "1"},
    )
    if not coupons:
        raise HTTPException(status_code=404, detail=f"Kupon {code_upper} tidak ditemukan.")

    coupon = coupons[0]
    current_count = int(coupon.get("redeemed_count") or 0)
    max_quota = int(coupon.get("max_quota") or 0)

    if max_quota > 0 and current_count >= max_quota:
        raise HTTPException(status_code=400, detail=f"Kuota kupon {code_upper} sudah habis.")

    new_count = current_count + 1
    updated = _supabase_request(
        "PATCH",
        "coupons",
        payload={"redeemed_count": new_count},
        params={"id": f"eq.{coupon['id']}"},
        prefer="return=representation",
    )

    return {
        "status": "redeemed",
        "coupon_code": code_upper,
        "redeemed_count": new_count,
        "max_quota": max_quota,
        "item": updated[0] if updated else None,
    }
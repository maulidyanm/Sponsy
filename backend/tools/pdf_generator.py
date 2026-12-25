from io import BytesIO
from reportlab.lib.pagesizes import A4
from reportlab.pdfgen import canvas


def generate_proposal_pdf(event_name: str, sponsor_name: str, tier_name: str, amount: str) -> bytes:
    """
    Membuat file PDF Proposal Sponsorship sederhana dan mengembalikannya dalam bentuk bytes.
    """
    buffer = BytesIO()
    pdf = canvas.Canvas(buffer, pagesize=A4)
    width, height = A4

    # Header Judul
    pdf.setFont("Helvetica-Bold", 18)
    pdf.drawString(50, height - 60, "PROPOSAL SPONSORSHIP")

    pdf.setFont("Helvetica-Bold", 14)
    pdf.drawString(50, height - 90, event_name)

    # Garis pemisah
    pdf.line(50, height - 105, width - 50, height - 105)

    # Isi Ringkasan
    pdf.setFont("Helvetica", 12)
    y = height - 140
    lines = [
        f"Kepada Yth. : {sponsor_name}",
        f"Paket Tier  : {tier_name}",
        f"Nilai Paket : {amount}",
        "",
        "Dengan hormat,",
        "Melalui proposal ini, kami mengundang Anda untuk berkolaborasi",
        f"sebagai sponsor dalam acara {event_name}.",
    ]

    for line in lines:
        pdf.drawString(50, y, line)
        y -= 22

    pdf.save()
    buffer.seek(0)
    return buffer.getvalue()
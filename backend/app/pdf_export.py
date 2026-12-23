"""Zero-dependency pure-Python PDF generator for FreshRoute Driver Trip Sheets."""
from __future__ import annotations


def _pdf_escape(text: str) -> str:
    # Normalize non-ASCII (e.g. ₹) to ASCII-safe text for Type1 Helvetica
    clean = (
        text.replace("₹", "Rs.")
        .replace("→", "->")
        .replace("°", " deg ")
        .replace("·", "|")
        .replace("—", "-")
    )
    ascii_txt = clean.encode("latin-1", "replace").decode("latin-1")
    return ascii_txt.replace("\\", "\\\\").replace("(", "\\(").replace(")", "\\)")


def _fmt_clock(sim_min: float) -> str:
    total = max(0, round(6 * 60 + sim_min))
    h = (total // 60) % 24
    m = total % 60
    return f"{h:02d}:{m:02d}"


def build_driver_trip_pdf(plan: dict, vehicle_code: str | None = None) -> bytes:
    """Build a printable A4 PDF trip sheet for a driver (single truck or full plan)."""
    lines: list[tuple[str, int, bool]] = []  # (text, font_size, bold)

    v_filter = vehicle_code.upper() if vehicle_code and vehicle_code.upper() != "ALL" else None
    strategy_raw = str(plan.get("strategy") or "freshroute").upper()
    strategy_label = {
        "FRESHROUTE": "FreshRoute (Q10 Shelf-Life Priority + Rebalance + Cold-Chain Rescue)",
        "FIFO": "FIFO (First-In First-Out)",
        "FEFO": "FEFO (First-Expired First-Out)",
        "FRESHROUTE_PRIORITY": "Priority-Only (No Rescue)",
    }.get(strategy_raw, strategy_raw)
    status_label = str(plan.get("approval_status") or "applied").upper()
    title = (
        f"FreshRoute Driver Trip Sheet - {v_filter}"
        if v_filter
        else "FreshRoute Driver Trip Sheet - All Trucks"
    )
    lines.append((title, 15, True))
    lines.append((
        f"Plan v{plan.get('version', 1)} [{status_label}] | "
        f"Solver: {plan.get('solver_used', 'ortools')} | "
        f"Distance: {plan.get('total_distance_km', 0):.1f} km",
        9,
        True,
    ))
    lines.append((
        f"Strategy: {strategy_label}",
        8,
        False,
    ))
    lines.append((
        f"Impact: Expected Loss Rs.{plan.get('total_loss_inr', 0):,.0f} | "
        f"Safe Delivery: {plan.get('safe_delivery_pct', 0):.1f}% | "
        f"Recovered: Rs.{plan.get('total_recovered_inr', 0):,.0f}",
        8,
        False,
    ))
    lines.append(("", 8, False))

    outcomes_by_batch = {o["batch_code"]: o for o in plan.get("outcomes", [])}
    trips = [
        t for t in plan.get("vehicle_trip_loads", [])
        if not v_filter or t["vehicle_code"] == v_filter
    ]
    stops = [
        s for s in plan.get("stops", [])
        if not v_filter or s["vehicle_code"] == v_filter
    ]
    stops.sort(key=lambda s: (s["vehicle_code"], s["trip_index"], s["stop_seq"]))

    truck_codes = sorted({t["vehicle_code"] for t in trips} | {s["vehicle_code"] for s in stops})
    if not truck_codes:
        lines.append(("No trips scheduled for the selected truck.", 10, False))

    for v_code in truck_codes:
        v_trips = sorted([t for t in trips if t["vehicle_code"] == v_code], key=lambda t: t["trip_index"])
        v_stops = [s for s in stops if s["vehicle_code"] == v_code]
        v_name = (v_trips[0]["vehicle_name"] if v_trips else v_stops[0]["vehicle_name"]) if (v_trips or v_stops) else v_code
        v_type = "Refrigerated (Reefer)" if (v_trips and v_trips[0]["vehicle_type"] == "refrigerated") else "Open / Ambient"
        lines.append((f"TRUCK: {v_code} - {v_name} ({v_type})", 12, True))

        trip_indices = sorted({t["trip_index"] for t in v_trips} | {s["trip_index"] for s in v_stops})
        for t_idx in trip_indices:
            t_meta = next((t for t in v_trips if t["trip_index"] == t_idx), None)
            t_stops = [s for s in v_stops if s["trip_index"] == t_idx]
            if t_meta:
                lines.append((
                    f"  Trip {t_idx + 1}: {_fmt_clock(t_meta['depart_min'])} -> {_fmt_clock(t_meta['finish_min'])} | "
                    f"Load {t_meta['load_kg']:.0f}/{t_meta['capacity_kg']:.0f} kg ({t_meta['utilization_pct']:.0f}%) | "
                    f"{t_meta['distance_km']:.1f} km | Goods: {', '.join(t_meta['batches']) or 'None'}",
                    9,
                    True,
                ))
            else:
                lines.append((f"  Trip {t_idx + 1}", 9, True))

            for idx, s in enumerate(t_stops):
                nxt = t_stops[idx + 1]["location_name"].replace(", Indore", "") if idx + 1 < len(t_stops) else "Trip Complete"
                loc = s["location_name"].replace(", Indore", "")
                act = s["action"].replace("_", " ").upper()
                b_code = s.get("batch_code")
                if b_code:
                    out = outcomes_by_batch.get(b_code, {})
                    crop = s.get("crop_name") or out.get("crop_name") or "Produce"
                    w_kg = out.get("weight_kg", 0)
                    dest = out.get("destination_name", "Choithram Mandi").replace(", Indore", "")
                    goods_txt = f"{b_code} {crop} ({w_kg:.0f} kg) -> Deliver to: {dest}"
                else:
                    goods_txt = "No cargo"
                lines.append((
                    f"    #{s['stop_seq']:02d} [{_fmt_clock(s['eta_min'])}] {act} @ {loc} | {goods_txt}",
                    8,
                    False,
                ))
                lines.append((
                    f"        Load after: {s['load_after_kg']:.0f} kg | Next: {nxt}",
                    8,
                    False,
                ))
        lines.append(("", 8, False))

    # Paginate into A4 pages (595 x 842 pt)
    pages_cmds: list[str] = []
    cur_cmds: list[str] = []
    y = 800
    for text, size, bold in lines:
        if y < 50:
            pages_cmds.append("\n".join(cur_cmds))
            cur_cmds = []
            y = 800
        if text:
            font = "/F2" if bold else "/F1"
            cur_cmds.append(f"BT {font} {size} Tf 40 {y} Td ({_pdf_escape(text)}) Tj ET")
        y -= size + 5
    if cur_cmds or not pages_cmds:
        pages_cmds.append("\n".join(cur_cmds))

    # Assemble PDF objects
    objs: list[bytes] = []
    # 1: Catalog, 2: Pages, 3: F1 Helvetica, 4: F2 Helvetica-Bold
    objs.append(b"1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n")
    page_ids = [5 + i * 2 for i in range(len(pages_cmds))]
    kids = " ".join(f"{pid} 0 R" for pid in page_ids)
    objs.append(f"2 0 obj\n<< /Type /Pages /Kids [{kids}] /Count {len(page_ids)} >>\nendobj\n".encode("latin-1"))
    objs.append(b"3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n")
    objs.append(b"4 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold >>\nendobj\n")

    for i, stream_txt in enumerate(pages_cmds):
        p_id = 5 + i * 2
        c_id = p_id + 1
        stream_bytes = stream_txt.encode("latin-1")
        objs.append(
            f"{p_id} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] "
            f"/Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents {c_id} 0 R >>\nendobj\n".encode("latin-1")
        )
        objs.append(
            f"{c_id} 0 obj\n<< /Length {len(stream_bytes)} >>\nstream\n".encode("latin-1")
            + stream_bytes
            + b"\nendstream\nendobj\n"
        )

    out = bytearray(b"%PDF-1.4\n")
    offsets = [0]
    for obj in objs:
        offsets.append(len(out))
        out.extend(obj)
    xref_pos = len(out)
    out.extend(f"xref\n0 {len(objs) + 1}\n0000000000 65535 f \n".encode("latin-1"))
    for off in offsets[1:]:
        out.extend(f"{off:010d} 00000 n \n".encode("latin-1"))
    out.extend(
        f"trailer\n<< /Size {len(objs) + 1} /Root 1 0 R >>\nstartxref\n{xref_pos}\n%%EOF\n".encode("latin-1")
    )
    return bytes(out)

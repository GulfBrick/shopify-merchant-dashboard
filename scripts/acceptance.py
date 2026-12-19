"""Run the public apparel scenarios in signed-out Chrome. Never log questions or raw events."""
import argparse
from dataclasses import replace
from datetime import datetime, timezone
import json
import math
from pathlib import Path
import re
import time
from xml.etree import ElementTree as ET
from zipfile import ZipFile

from acceptance_cases import CASES, JACKET, JACKET_RETURNS, PRODUCTS, RETURNS, Case
from preview_browser import Preview

PREVIEW = "https://shopify-merchant-dashboar-git-f5f285-danielswart-4443s-projects.vercel.app"
SENSITIVE = re.compile(r"sk-or-|guest\d|customerId|lineItemId|orderId|apiKey|OPENROUTER_API_KEY|@\w+\.", re.I)
WEEKS = ["2025-09-27", "2025-09-29", "2025-10-06", "2025-10-13", "2025-10-20"]
TOOLS = {c.tool for c in CASES.values() if c.tool}
ALLOWED = {"startDate", "endDate", "salesChannel", "category", "categories", "product",
           "groupBy", "rankBy", "limit", "interval", "ordersPerBuyer"}


def workbook_cases(path, selected):
    """Read the ID and question columns locally. Only send the selected questions."""
    result = {}
    with ZipFile(path) as book:
        if sum(i.file_size for i in book.infolist()) > 8_000_000:
            raise ValueError("Workbook too large")
        def entries(name, tag):
            return ET.fromstring(book.read(name)).findall(".//{*}" + tag)

        shared = []
        if "xl/sharedStrings.xml" in book.namelist():
            shared = ["".join(v.itertext()) for v in entries("xl/sharedStrings.xml", "si")]
        for row in entries("xl/worksheets/sheet1.xml", "row"):
            cells = {}
            for c in row.findall("{*}c"):
                col = re.sub(r"\d+$", "", c.get("r", ""))
                if col not in ("A", "B"):
                    continue
                if c.find("{*}f") is not None:
                    raise ValueError("Formulas are not accepted")
                value = c.findtext("{*}v") or "".join(t.text or "" for t in c.findall(".//{*}t"))
                cells[col] = shared[int(value)] if c.get("t") == "s" else value
            key, text = cells.get("A"), cells.get("B", "")
            if row.get("r") == "1" and (key, text) != ("Question ID", "Question Text"):
                raise ValueError("Unexpected worksheet header")
            if key not in selected:
                continue
            if key in result or not 1 <= len(text.strip()) <= 500 or SENSITIVE.search(text) or "\n" in text:
                raise ValueError("Check the question column")
            result[key] = replace(CASES[key], question=text)
    if result.keys() != set(selected):
        raise ValueError("Missing question IDs")
    return result


def safe_args(args):
    clean = {}
    labels = {"Jackets", "Boots", "Hoodies", "Sweaters", "Beanies", "Scarves", "Online Store",
              "Point of Sale", "product", "category", "reason", "channel", "unitsOrdered",
              "netSalesCents", "netUnitsSold", "winter jacket", "winter jackets", "day", "week", "month"}
    for key, value in args.items():
        if key not in ALLOWED:
            clean["extra_argument"] = True
        elif isinstance(value, list) and all(isinstance(v, str) and v in labels for v in value):
            clean[key] = value
        elif isinstance(value, str) and (value in labels or re.fullmatch(r"\d{4}-\d{2}-\d{2}", value)):
            clean[key] = value
        elif type(value) is int and 0 < value <= 100:
            clean[key] = value
        else:
            clean[key] = "[other]"
    return clean


def normalized(tool, args):
    # Only defaults that have the same meaning in buildReport are interchangeable.
    args = dict(args)
    if tool == PRODUCTS:
        args.setdefault("groupBy", "product")
        args.setdefault("rankBy", "unitsOrdered")
    if "categories" in args:
        args["categories"] = sorted(args["categories"])
    return args


def matching_report(case: Case, report, result):
    rows = report.get("rows", [])
    if report.get("source") != "apparel" or report.get("metric") != case.tool:
        return False
    if [row["value"] for row in rows] != case.values:
        return False
    if case.labels and tuple(row["label"] for row in rows) != case.labels:
        return False
    if case.refunds and tuple(row.get("refundCents") for row in rows) != case.refunds:
        return False
    if case.display == "line" and [row.get("startDate") for row in rows] != WEEKS:
        return False
    if case.values == [None] and rows[0].get("totalCustomers") != 0:
        return False
    def formatted(n):
        if n is None:
            return "N/A"
        if report["unit"] == "cents":
            return f"${n/100:,.2f}"
        return str(n) + ("%" if report["unit"] == "percent" else "")

    if case.display == "number" and formatted(case.values[0]) not in result["text"].splitlines():
        return False
    if case.display in ("bar", "table"):
        counts = [formatted(n) for n in case.values]
        if result["counts"] != counts:
            return False
    return all(label.lower() in result["text"].lower() for label in case.labels + case.visible)


def score(key, case, result):
    errors = list(result["errors"])
    row = {k: result.get(k) for k in ("page_status", "http_status", "submitted", "crashed", "display",
                                     "first_visible_ms", "answer_received_ms", "render_ms")}
    row.update(id=key, correct_call=False, correct_answer=False, rendered=False, errors=errors)
    ms = row["first_visible_ms"]
    row["first_chart_ms"] = ms if row["display"] in ("bar", "table", "number", "line") else None
    row["under_5s"] = ms is not None and ms < 5000 and (not case.tool or row["first_chart_ms"] is not None)
    raw = result["stream"]
    if SENSITIVE.search(raw + result["text"]):
        errors.append("sensitive_marker")
        return row
    if not result["submitted"] or row["http_status"] != 200 or not raw.strip().endswith("data: [DONE]"):
        errors.append("incomplete_response")
        return row
    events = [json.loads(l[6:]) for l in raw.splitlines() if l.startswith("data: {")]
    calls = [e for e in events if e.get("type") == "tool-input-available"]
    outputs = [e for e in events if e.get("type") == "tool-output-available"]
    row.update(calls=len(calls), outputs=len(outputs))
    for event in events:
        if event.get("type") == "data-timing":
            timing = event["data"]
            for k in ("modelMs", "reportMs", "serverMs", "toolReadyMs", "reportReadyMs"):
                d = timing.get(k)
                if isinstance(d, (int, float)) and math.isfinite(d) and 0 <= d < 120000:
                    row[k] = d
    if not all(k in row for k in ("modelMs", "reportMs", "serverMs")):
        errors.append("missing_timings")
    elif outputs and not (row["modelMs"] <= row.get("toolReadyMs", -1)
                          and row["toolReadyMs"] + row["reportMs"] <= row.get("reportReadyMs", -1) + 0.02
                          and row["reportReadyMs"] <= row["serverMs"]):
        errors.append("invalid_checkpoints")
    if any(e["type"] in ("error", "abort") for e in events):
        errors.append("stream_error")
    if not case.tool:
        row["correct_call"] = not calls and not outputs
        row["correct_answer"] = row["correct_call"] and all(v in result["text"] for v in case.visible)
    elif len(calls) == len(outputs) == 1:
        call, output = calls[0], outputs[0]
        tool, args = call["toolName"], call["input"]
        row.update(tool=tool if tool in TOOLS else "[unknown]", args=safe_args(args))
        if key == "AQ-05" and tool == RETURNS:
            case = CASES["AQ-03"] if args.get("groupBy") == "product" else JACKET_RETURNS
        row["correct_call"] = (tool == case.tool and bool(call.get("toolCallId"))
                               and call["toolCallId"] == output["toolCallId"]
                               and normalized(tool, args) == normalized(tool, case.args))
        row["correct_answer"] = matching_report(case, output["output"], result)
        if row["correct_answer"]:
            row["values"] = case.values
    elif "question limit" in result["text"]:
        errors.append("provider_limit")
    elif "model is busy" in result["text"]:
        errors.append("provider_busy")
    elif "confirm one report" in result["text"]:
        errors.append("unvalidated_call")
    else:
        errors.append("missing_or_multiple_calls")
    row["rendered"] = ms is not None and row["display"] == case.display and not row["crashed"]
    if not row["correct_call"]:
        errors.append("wrong_call")
    if not row["correct_answer"]:
        errors.append("answer_mismatch")
    if not row["rendered"]:
        errors.append("missing_expected_display")
    if not row["under_5s"]:
        errors.append("over_5s_or_missing")
    return row


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--workbook", type=Path, help="Use the selected questions from a local course workbook")
    parser.add_argument("--only", nargs="+", choices=[*CASES, "jacket"], help="Rerun selected IDs")
    parser.add_argument("--include-jacket", action="store_true", help="Also capture the winter jacket chart")
    parser.add_argument("--local-port", type=int, choices=range(1024, 65536), metavar="PORT")
    parser.add_argument("--base-url", default=PREVIEW, help="Public apparel preview origin")
    parser.add_argument("--out", type=Path, help="New output directory, defaults to live-results/<timestamp>")
    options = parser.parse_args()
    keys = options.only or ["AQ-01", "AQ-06", "AQ-12", "AQ-16", "AQ-18"]
    selected = set(keys) - {"jacket"}
    cases = workbook_cases(options.workbook, selected) if options.workbook else dict(CASES)
    if options.include_jacket:
        keys = ["jacket", *keys]
    cases["jacket"] = JACKET
    origin = f"http://127.0.0.1:{options.local_port}" if options.local_port else options.base_url.rstrip("/")
    if options.workbook and origin != PREVIEW and not options.local_port:
        parser.error("Only use the original workbook on the reviewed preview or a local server.")
    started = datetime.now(timezone.utc)
    folder = options.out or Path("live-results", started.strftime("%Y%m%dT%H%M%SZ"))
    folder.mkdir(parents=True, exist_ok=False)
    rows = []
    log = dict(origin=origin, started_utc=started.isoformat(), source="apparel",
               questions="workbook" if options.workbook else "public equivalents", rows=rows)
    print(f"{origin} | {log['questions']} | signed-out Chrome | no retries", flush=True)
    with Preview(origin) as preview:
        last = -math.inf
        for key in dict.fromkeys(keys):
            # Stay below the public 12/minute firewall rule. Exclude this wait from timing.
            if not options.local_port:
                time.sleep(max(0, last + 5.6 - time.monotonic()))
            last = time.monotonic()
            image = folder / "winter-jacket.png" if key == "jacket" else None
            result = preview.ask(cases[key].question, screenshot=image)
            try:
                row = score(key, cases[key], result)
            except (ValueError, TypeError, KeyError, IndexError, AttributeError):
                row = dict(id=key, errors=["invalid_response"], correct_call=False,
                           rendered=False, correct_answer=False, under_5s=False)
            rows.append(row)
            (folder / "results.json").write_text(json.dumps(log, indent=2) + "\n", encoding="utf-8")
            print(key, row.get("tool", "—"), row.get("display"), row.get("first_visible_ms"), "ms",
                  "model", row.get("modelMs"), "ms", "report", row.get("reportMs"), "ms",
                  "handler", row.get("serverMs"), "ms", "browser", row.get("render_ms"), "ms",
                  ", ".join(row["errors"]) or "PASS", flush=True)
            if not result["submitted"] or any(code in row["errors"] for code in (
                    "provider_limit", "sensitive_marker", "unexpected_sensitive_marker")):
                break
    scored = rows
    n = len(set(keys))
    for field in ("correct_call", "correct_answer", "rendered", "under_5s"):
        if n:
            print(field, sum(bool(r[field]) for r in scored), "/", n)
    print(f"Saved {len(rows)} observations in {folder}")
    return int(len(rows) != len(set(keys)) or any(r["errors"] for r in rows))


if __name__ == "__main__":
    try:
        raise SystemExit(main())
    except Exception as exc:
        print(f"Check failed ({type(exc).__name__}). Check Chrome, the input workbook and the output path.")
        raise SystemExit(2)

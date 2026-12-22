#!/usr/bin/env python3
"""
Standalone local receiver for the Naukri Local Tracker Firefox extension.

Listens on http://127.0.0.1:8765 (localhost only, Python stdlib only).
Appends newly applied Naukri jobs to a CSV file (default: ./tracker.csv).

Usage:
  python3 receiver.py
  python3 receiver.py --csv /path/to/tracker.csv --port 8765
"""

import argparse
import csv
import datetime
import json
import os
import re
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from urllib.parse import urlparse, urlunparse

FIELDS = [
    "company",
    "role",
    "track",
    "status",
    "applied_date",
    "last_contact",
    "next_action",
    "resume_dir",
    "source",
    "notes",
]
OPEN_STATUSES = {"applied", "screening", "assessment", "interview"}

FILE_LOCK = threading.Lock()
CONFIG = {
    "csv_path": os.path.abspath("tracker.csv"),
    "default_track": "",
    "default_resume_dir": "",
    "save_jd_dir": "",
    "generic_dir": "",
    "source": "Naukri",
    "follow_up_days": 10,
}


def slugify(text: str) -> str:
    s = re.sub(r"[^a-z0-9]+", "_", (text or "").lower()).strip("_")
    return s[:60] or "unknown_company"


def save_jd_bundle(company: str, role: str, location: str, url: str, source: str, today: datetime.date, jd: str) -> str:
    """Create <save_jd_dir>/<company_slug>/jd.md and symlink generic resume files if configured."""
    base = CONFIG["save_jd_dir"]
    if not base:
        return CONFIG["default_resume_dir"]

    slug = slugify(company)
    folder = os.path.join(base, slug)
    os.makedirs(folder, exist_ok=True)

    jd_path = os.path.join(folder, "jd.md")
    if jd and not os.path.exists(jd_path):
        header = (
            f"# {company} — {role}\n\n"
            f"- **Source:** {source}\n"
            f"- **Applied Date:** {today.isoformat()}\n"
            f"- **Location:** {location or 'Not listed'}\n"
            f"- **Resume Used:** {CONFIG['default_resume_dir'] or 'generic'} (symlinked)\n"
            f"- **URL:** {url}\n\n"
            f"## Job Description\n\n{jd.strip()}\n"
        )
        with open(jd_path, "w", encoding="utf-8") as f:
            f.write(header)

    generic_dir = CONFIG["generic_dir"]
    if generic_dir and os.path.isdir(generic_dir):
        for fname in ("ppandya.pdf", "ppandya.md"):
            src = os.path.join(generic_dir, fname)
            dst = os.path.join(folder, fname)
            if os.path.exists(src) and not os.path.exists(dst) and not os.path.islink(dst):
                rel = os.path.relpath(src, folder)
                os.symlink(rel, dst)

    return slug


def clean_url(raw: str) -> str:
    """Strip tracking query params and fragments from a Naukri job URL."""
    raw = (raw or "").strip()
    if not raw:
        return ""
    parsed = urlparse(raw)
    return urlunparse((parsed.scheme, parsed.netloc, parsed.path, "", "", ""))


def load_rows(path: str) -> list[dict[str, str]]:
    if not os.path.exists(path):
        return []
    with open(path, "r", encoding="utf-8", newline="") as f:
        reader = csv.DictReader(f)
        return [{k: (row.get(k) or "").strip() for k in FIELDS} for row in reader]


def save_rows(path: str, rows: list[dict[str, str]]) -> None:
    parent = os.path.dirname(os.path.abspath(path))
    if parent:
        os.makedirs(parent, exist_ok=True)
    with open(path, "w", encoding="utf-8", newline="") as f:
        writer = csv.DictWriter(f, fieldnames=FIELDS)
        writer.writeheader()
        for row in rows:
            writer.writerow({k: row.get(k, "") for k in FIELDS})


def is_duplicate(rows: list[dict[str, str]], company: str, role: str, url: str) -> bool:
    comp_l = company.lower().strip()
    role_l = role.lower().strip()
    for r in rows:
        notes = r.get("notes", "")
        if url and url in notes:
            return True
        if (
            r.get("company", "").lower().strip() == comp_l
            and r.get("role", "").lower().strip() == role_l
            and r.get("status", "").lower().strip() in OPEN_STATUSES
        ):
            return True
    return False


class ReceiverHandler(BaseHTTPRequestHandler):
    def _send_json(self, code: int, payload: dict) -> None:
        body = json.dumps(payload).encode("utf-8")
        self.send_response(code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Access-Control-Allow-Origin", "*")
        self.send_header("Access-Control-Allow-Methods", "GET, POST, OPTIONS")
        self.send_header("Access-Control-Allow-Headers", "Content-Type")
        self.end_headers()
        self.wfile.write(body)

    def do_OPTIONS(self) -> None:
        self._send_json(200, {"ok": True})

    def do_GET(self) -> None:
        if self.path == "/health":
            self._send_json(200, {"ok": True, "csv": CONFIG["csv_path"]})
            return
        self._send_json(404, {"ok": False, "error": "not_found"})

    def do_POST(self) -> None:
        if self.path != "/apply":
            self._send_json(404, {"ok": False, "error": "not_found"})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
            raw = self.rfile.read(length) if length > 0 else b"{}"
            data = json.loads(raw.decode("utf-8"))
        except Exception as exc:
            self._send_json(400, {"ok": False, "error": f"invalid_json: {exc}"})
            return

        company = (data.get("company") or "").strip()
        role = (data.get("role") or "").strip()
        url = clean_url(data.get("url") or "")
        location = (data.get("location") or "").strip()
        source = (data.get("source") or CONFIG["source"]).strip()
        apply_type = (data.get("apply_type") or "apply").strip()
        jd = (data.get("jd") or "").strip()

        if not company and not role:
            self._send_json(400, {"ok": False, "error": "missing_company_and_role"})
            return

        if not company:
            company = "Unknown (Naukri)"
        if not role:
            role = "Unknown Role"

        with FILE_LOCK:
            rows = load_rows(CONFIG["csv_path"])
            if is_duplicate(rows, company, role, url):
                print(f"[SKIP] Duplicate: {company} | {role}", flush=True)
                self._send_json(200, {"ok": True, "duplicate": True, "company": company, "role": role})
                return

            today = datetime.date.today()
            followup = today + datetime.timedelta(days=CONFIG["follow_up_days"])
            resume_dir = save_jd_bundle(company, role, location, url, source, today, jd) if jd else CONFIG["default_resume_dir"]

            notes_parts = []
            if location:
                notes_parts.append(location)
            if CONFIG["default_resume_dir"] == "generic" or (jd and CONFIG["generic_dir"]):
                notes_parts.append("generic resume (symlinked)" if jd and CONFIG["generic_dir"] else "generic resume")
            if url:
                notes_parts.append(url)
            if apply_type == "external":
                notes_parts.append("Clicked Apply on company site — verify submission")

            row = {
                "company": company,
                "role": role,
                "track": CONFIG["default_track"],
                "status": "applied",
                "applied_date": today.isoformat(),
                "last_contact": today.isoformat(),
                "next_action": f"Follow up after {followup.isoformat()} if silent",
                "resume_dir": resume_dir,
                "source": source,
                "notes": " | ".join(notes_parts),
            }

            rows.append(row)
            save_rows(CONFIG["csv_path"], rows)

        print(f"[LOGGED] {company} | {role} | {url}", flush=True)
        self._send_json(201, {"ok": True, "duplicate": False, "company": company, "role": role})

    def log_message(self, format: str, *args) -> None:
        pass


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description="Local CSV receiver for Naukri & LinkedIn Local Tracker.")
    parser.add_argument("--csv", default="tracker.csv", help="Path to output CSV file (default: ./tracker.csv)")
    parser.add_argument("--host", default="127.0.0.1", help="Bind host (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=8765, help="Bind port (default: 8765)")
    parser.add_argument("--track", default="", help="Default value for the 'track' column (optional)")
    parser.add_argument("--resume-dir", default="", help="Default value for 'resume_dir' when no JD folder is created (e.g. generic)")
    parser.add_argument("--save-jd-dir", default="", help="Optional base directory to save <company>/jd.md on each apply")
    parser.add_argument("--generic-dir", default="", help="Optional generic resume folder to symlink into each new JD folder")
    parser.add_argument("--source", default="Naukri", help="Fallback value for the 'source' column (default: Naukri)")
    parser.add_argument("--follow-up-days", type=int, default=10, help="Days until follow-up reminder (default: 10)")
    return parser.parse_args()


def main() -> None:
    args = parse_args()
    CONFIG["csv_path"] = os.path.abspath(os.path.expanduser(args.csv))
    CONFIG["default_track"] = args.track
    CONFIG["default_resume_dir"] = args.resume_dir
    CONFIG["save_jd_dir"] = os.path.abspath(os.path.expanduser(args.save_jd_dir)) if args.save_jd_dir else ""
    CONFIG["generic_dir"] = os.path.abspath(os.path.expanduser(args.generic_dir)) if args.generic_dir else ""
    CONFIG["source"] = args.source
    CONFIG["follow_up_days"] = args.follow_up_days

    server = ThreadingHTTPServer((args.host, args.port), ReceiverHandler)
    print(f"Naukri Local Tracker listening on http://{args.host}:{args.port}", flush=True)
    print(f"Writing to: {CONFIG['csv_path']}", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        print("\nStopped.", flush=True)
        server.server_close()


if __name__ == "__main__":
    main()

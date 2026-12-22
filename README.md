# Naukri & LinkedIn Local Tracker

A tiny, privacy-first **Firefox WebExtension + local Python receiver** that automatically logs every **Naukri** and **LinkedIn** job you apply to into a local CSV file.

- **No scraping / no bots / no CAPTCHAs** — it only logs the job when *you* click **Apply** (or **Submit application** on LinkedIn Easy Apply).
- **No email access** — works even when portals don't send confirmation emails.
- **No external dependencies** — `receiver.py` uses Python's standard library only (`~12 MB` RAM idle, `0%` CPU when idle).
- **Localhost only** — binds to `127.0.0.1:8765` by default; nothing leaves your machine.

## How It Works

```text
You apply on naukri.com or linkedin.com/jobs
        │
        ▼
extension/adapters/{naukri,linkedin}.js (reads role, company, location, clean URL)
        │
        ▼
extension/background.js (POST http://127.0.0.1:8765/apply)
        │
        ▼
receiver.py (deduplicates & appends row to tracker.csv)
```

### LinkedIn Notes
- **Easy Apply:** Only logs when you click the final **Submit application** button (not when you open the modal).
- **External Apply:** Logs when you click **Apply** with a note (`Clicked Apply on company site — verify submission`).
- **Canonical URL:** Automatically converts split-pane `currentJobId=<id>` URLs into clean `https://www.linkedin.com/jobs/view/<id>/` links.

## Quick Start

### 1. Run the receiver

```bash
python3 receiver.py --csv ~/job-tracker/tracker.csv
```

Verify it is running:

```bash
curl http://127.0.0.1:8765/health
```

### 2. Load the extension (Firefox / Zen / FireZ / LibreWolf)

1. Open `about:debugging#/runtime/this-firefox`
2. Click **Load Temporary Add-on...**
3. Select `extension/manifest.json`

*(Temporary add-ons unload when the browser restarts. On Firefox forks that allow unsigned extensions, you can set `xpinstall.signatures.required` to `false` in `about:config` and install a `.xpi`/`.zip` of `extension/`, or sign it free as an unlisted add-on on AMO.)*

### 3. Auto-start on login (Linux `systemd --user`)

Copy `naukri-tracker.service.example` to `~/.config/systemd/user/naukri-tracker.service`, update the paths, and enable it:

```bash
systemctl --user daemon-reload
systemctl --user enable --now naukri-tracker.service
systemctl --user status naukri-tracker.service
```

## CLI Options

| Flag | Default | Description |
| :--- | :--- | :--- |
| `--csv` | `./tracker.csv` | Path to output CSV file |
| `--host` | `127.0.0.1` | Bind host |
| `--port` | `8765` | Bind port |
| `--track` | `""` | Default value for the `track` column |
| `--source` | `Naukri` | Fallback value for `source` if not sent by the adapter |
| `--follow-up-days` | `10` | Days until the generated follow-up reminder |

## CSV Schema

```text
company,role,track,status,applied_date,last_contact,next_action,resume_dir,source,notes
```

## Test Without Applying

```bash
curl -X POST http://127.0.0.1:8765/apply \
  -H "Content-Type: application/json" \
  -d '{"source":"LinkedIn","company":"TestCorp","role":"Senior Backend Engineer","location":"Remote","url":"https://www.linkedin.com/jobs/view/123456/"}'
```

## Privacy & Security

- `receiver.py` binds to `127.0.0.1` only.
- The extension only matches `*://*.naukri.com/*` and `*://*.linkedin.com/*`, and only requests permission for `http://127.0.0.1:8765/*`.
- `tracker.csv` is gitignored so your personal job pipeline stays private.

## License

MIT

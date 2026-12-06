"""Bounded username lookup bridge. JSON stdout only; no reports or contact extraction."""
import asyncio
import contextlib
import json
import logging
import os
from pathlib import Path
import re
import sys


async def lookup(username):
    import maigret
    from maigret.sites import MaigretDatabase

    database = Path(maigret.__file__).parent / "resources" / "data.json"
    db = MaigretDatabase().load_from_path(str(database))
    sites = dict(list(db.ranked_sites_dict(top=100, disabled=False, excluded_tags=["nsfw", "dating"]).items())[:100])
    # Bundled database only; no recursive pivots, page parsing, AI or auto-update.
    results = await asyncio.wait_for(maigret.search(
        username=username, site_dict=sites, logger=logging.getLogger("maigret"),
        timeout=6, is_parsing_enabled=False, is_enrich_enabled=False, max_connections=10,
        no_progressbar=True, retries=1, dns_resolver="threaded",
    ), timeout=100)
    findings = []
    for name, result in results.items():
        status = result.get("status")
        findings.append({
            "site": name, "url": result.get("url_user", ""),
            "status": str(status.status) if status else "Unknown",
        })
    return {"version": maigret.__version__, "checked": len(results), "findings": findings}


def main():
    username = sys.argv[1] if len(sys.argv) == 2 else ""
    if not re.fullmatch(r"[\w.-]{2,100}", username) or username.startswith("-"):
        print(json.dumps({"error": "INVALID_USERNAME"}))
        return 2
    logging.disable(logging.CRITICAL)
    try:
        # Libraries may print progress; never mix it with the JSON protocol.
        with open(os.devnull, "w") as quiet, contextlib.redirect_stdout(quiet), contextlib.redirect_stderr(quiet):
            data = asyncio.run(lookup(username))
        print(json.dumps(data, ensure_ascii=True))
        return 0
    except ImportError:
        print(json.dumps({"error": "MAIGRET_NOT_INSTALLED"}))
    except (TimeoutError, asyncio.TimeoutError):
        print(json.dumps({"error": "MAIGRET_TIMEOUT"}))
    except Exception:
        print(json.dumps({"error": "MAIGRET_FAILED"}))
    return 1


if __name__ == "__main__":
    sys.exit(main())

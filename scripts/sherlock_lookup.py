"""Sherlock library bridge with bounded, local site selection and JSON-only stdout."""
import contextlib
import json
import logging
import os
from pathlib import Path
import re
import sys


def lookup(username):
    import sherlock_project
    from sherlock_project.sherlock import sherlock
    from sherlock_project.notify import QueryNotify

    data_path = Path(sherlock_project.__file__).parent / "resources" / "data.json"
    with data_path.open(encoding="utf-8") as handle:
        data = json.load(handle)
    data.pop("$schema", None)
    priority = ["GitHub", "GitLab", "Instagram", "Twitter", "Reddit", "YouTube", "Facebook", "mastodon.social", "Fosstodon", "mastodon.cloud", "mastodon.xyz", "Pinterest", "Telegram", "Tumblr", "Medium", "Patreon", "SoundCloud", "Vimeo", "Wikipedia"]
    names = list(dict.fromkeys(priority + sorted(data)))
    sites = {name: data[name] for name in names if name in data and not data[name].get("isNSFW", False)}
    sites = dict(list(sites.items())[:100])
    results = sherlock(username, sites, QueryNotify(), timeout=6)
    findings = []
    for name, result in results.items():
        query = result.get("status")
        status = str(query.status) if query else "Unknown"
        findings.append({"site": name, "url": result.get("url_user", ""), "status": "Unknown" if status == "WAF" else status})
    return {"version": sherlock_project.__version__, "checked": len(results), "findings": findings}


def main():
    username = sys.argv[1] if len(sys.argv) == 2 else ""
    if not re.fullmatch(r"[\w.-]{2,100}", username) or username.startswith("-"):
        print(json.dumps({"error": "INVALID_USERNAME"}))
        return 2
    logging.disable(logging.CRITICAL)
    try:
        with open(os.devnull, "w") as quiet, contextlib.redirect_stdout(quiet), contextlib.redirect_stderr(quiet):
            data = lookup(username)
        print(json.dumps(data, ensure_ascii=True))
        return 0
    except ImportError:
        code = "SHERLOCK_NOT_INSTALLED"
    except FileNotFoundError:
        code = "SHERLOCK_DATA_MISSING"
    except Exception:
        code = "SHERLOCK_FAILED"
    print(json.dumps({"error": code}))
    return 1


if __name__ == "__main__":
    sys.exit(main())

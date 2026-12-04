"""holehe bridge: which platforms report an email as registered. JSON-only stdout.

Only signup/login-availability style modules in non-sensitive categories are run. The
password-recovery modules (adobe, mail_ru, odnoklassniki, samsung) and adult/sensitive
categories are excluded. No update check, no CSV files, no terminal output.
"""
import contextlib
import json
import logging
import os
import re
import sys

CATEGORIES = ["social_media", "medias", "music", "programing", "productivity"]
EXCLUDED = {"adobe", "mail_ru", "odnoklassniki", "samsung"}


async def run(email):
    import httpx
    import trio
    from holehe.core import get_functions, import_submodules, launch_module

    functions = []
    for category in CATEGORIES:
        modules = import_submodules(f"holehe.modules.{category}")
        functions += [f for f in get_functions(modules) if f.__name__ not in EXCLUDED]
    out = []
    client = httpx.AsyncClient(timeout=8)
    try:
        with trio.move_on_after(45):
            async with trio.open_nursery() as nursery:
                for function in functions:
                    nursery.start_soon(launch_module, function, email, client, out)
    finally:
        await client.aclose()
    return len(functions), out


def lookup(email):
    import holehe
    import trio

    checked, out = trio.run(run, email)
    findings = []
    for row in sorted(out, key=lambda r: r.get("name", ""))[:100]:
        status = "Unknown" if row.get("rateLimit") else "Registered" if row.get("exists") else "NotRegistered"
        findings.append({"site": str(row.get("name", ""))[:100], "domain": str(row.get("domain", ""))[:200], "method": str(row.get("method", ""))[:40], "status": status})
    return {"engine": "holehe", "version": getattr(holehe, "__version__", "unknown"), "checked": checked, "findings": findings}


def main():
    email = sys.argv[1] if len(sys.argv) == 2 else ""
    if len(email) > 254 or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        print(json.dumps({"error": "INVALID_INPUT"}))
        return 2
    logging.disable(logging.CRITICAL)
    try:
        with open(os.devnull, "w") as quiet, contextlib.redirect_stdout(quiet), contextlib.redirect_stderr(quiet):
            data = lookup(email)
        print(json.dumps(data, ensure_ascii=True))
        return 0
    except ImportError:
        code = "HOLEHE_NOT_INSTALLED"
    except Exception:
        code = "HOLEHE_FAILED"
    print(json.dumps({"error": code}))
    return 1


if __name__ == "__main__":
    sys.exit(main())

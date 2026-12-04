"""ignorant bridge: which platforms report a phone number as registered. JSON-only stdout.

Arguments: country calling code (digits) and national number (digits), both validated.
No update check and no terminal output.
"""
import contextlib
import json
import logging
import os
import re
import sys


async def run(country_code, phone):
    import httpx
    import trio
    from ignorant.core import get_functions, import_submodules, launch_module

    functions = get_functions(import_submodules("ignorant.modules"))
    out = []
    client = httpx.AsyncClient(timeout=8)
    try:
        with trio.move_on_after(30):
            async with trio.open_nursery() as nursery:
                for function in functions:
                    nursery.start_soon(launch_module, function, phone, country_code, client, out)
    finally:
        await client.aclose()
    return len(functions), out


def lookup(country_code, phone):
    import ignorant
    import trio

    checked, out = trio.run(run, country_code, phone)
    findings = []
    for row in sorted(out, key=lambda r: r.get("name", ""))[:20]:
        status = "Unknown" if row.get("rateLimit") else "Registered" if row.get("exists") else "NotRegistered"
        findings.append({"site": str(row.get("name", ""))[:100], "domain": str(row.get("domain", ""))[:200], "method": str(row.get("method", ""))[:40], "status": status})
    return {"engine": "ignorant", "version": getattr(ignorant, "__version__", "unknown"), "checked": checked, "findings": findings}


def main():
    args = sys.argv[1:]
    if len(args) != 2 or not re.fullmatch(r"\d{1,3}", args[0]) or not re.fullmatch(r"\d{4,14}", args[1]):
        print(json.dumps({"error": "INVALID_INPUT"}))
        return 2
    logging.disable(logging.CRITICAL)
    try:
        with open(os.devnull, "w") as quiet, contextlib.redirect_stdout(quiet), contextlib.redirect_stderr(quiet):
            data = lookup(args[0], args[1])
        print(json.dumps(data, ensure_ascii=True))
        return 0
    except ImportError:
        code = "IGNORANT_NOT_INSTALLED"
    except Exception:
        code = "IGNORANT_FAILED"
    print(json.dumps({"error": code}))
    return 1


if __name__ == "__main__":
    sys.exit(main())

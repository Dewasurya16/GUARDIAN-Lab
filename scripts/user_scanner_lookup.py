"""user-scanner bridge (kaifcodec/user-scanner, MIT). JSON-only stdout.

Usage: user_scanner_lookup.py username <handle> [categories,comma,separated]
       user_scanner_lookup.py email <address>

Runs one scan with a verified-only cross-scan (named checks, no sweep) and prints a compact,
normalised result: accounts found (with metadata, confidence and pivot source), platforms that
report an email as registered, and the emails/phone numbers published in account metadata.

Safety:
  * never --allow-loud: modules that send password-reset/notification mail to the target are skipped;
  * never --hudson: no third-party breach-log lookups;
  * sensitive categories (adult, dating, women_health) and NSFW sites are not scanned;
  * --cross-links verified / --cross-emails verified: only platform-verified links and addresses a
    site published in its own email field are followed; --cross-sweep 0 disables handle sweeps.
"""
import json
import os
import re
import subprocess
import sys
import tempfile

USERNAME_CATEGORIES = ["social", "dev", "creator", "community"]
EMAIL_CATEGORIES = ["community", "creator", "crm", "dev", "entertainment", "fitness", "gaming", "hosting", "jobs", "learning",
                    "music", "news", "other", "shopping", "social", "sports", "travel"]
BLOCKED_CATEGORIES = {"adult", "dating", "women_health", "political"}
# Below the web route's gathering deadline (285 s budget − 50 s reserve = 235 s); the email scan starts at the
# beginning of a combined search and runs alongside the username engines, which slows it down.
TIMEOUT = int(os.environ.get("USER_SCANNER_TIMEOUT", "200"))
# Email scans hit ~200 platforms one request each; at the default concurrency (25) and a 12 s request
# timeout, unreachable sites push a scan past TIMEOUT (measured ~194 s), and the JSON is only written at
# the end, so the whole result was lost. Concurrency 60 with an 8 s timeout finishes in ~125 s, same hits.
EMAIL_SPEED = ["-t", "8", "-C", "60"]

EMAIL_RE = re.compile(r"[A-Za-z0-9._%+-]{1,64}@[A-Za-z0-9.-]{1,190}\.[A-Za-z]{2,24}")
PHONE_RE = re.compile(r"\+?\d[\d\s().-]{6,20}\d")
NOREPLY = re.compile(r"(^|[._+-])(no-?reply|donotreply|do-not-reply|postmaster|mailer-daemon|bounce)([._+-]|@)|@users\.noreply\.|@noreply\.|@(example|test|invalid|localhost)\.", re.I)
EMAIL_KEYS = ("email", "emails", "public_emails", "contact_email")
PHONE_KEYS = ("phone_numbers", "phone", "phones", "telnumbers")
NAME_KEYS = ("name", "fullname", "full_name", "display_name", "displayname", "real_name")
KEEP_KEYS = NAME_KEYS + ("location", "country", "company", "bio", "headline", "job_title", "followers", "follower_count", "following",
                         "following_count", "public_repos", "post_count", "posts", "created_at", "created", "joined", "verified",
                         "private", "is_private", "level", "ranking", "website", "external_url", "verified_accounts", "links")


def text(value, limit=300):
    if isinstance(value, (list, tuple)):
        value = ", ".join(str(v) for v in value)
    return re.sub(r"\s+", " ", str(value)).strip()[:limit]


def emails_in(extra):
    found = []
    for key in EMAIL_KEYS:
        for match in EMAIL_RE.findall(text(extra.get(key, ""), 2000)):
            address = match.lower().strip(".")
            if not NOREPLY.search(address) and address not in found:
                found.append(address)
    return found[:5]


def phones_in(extra):
    found = []
    for key in PHONE_KEYS:
        for match in PHONE_RE.findall(text(extra.get(key, ""), 1000)):
            digits = re.sub(r"[^\d+]", "", match)
            if 7 <= len(digits.lstrip("+")) <= 15 and digits not in found:
                found.append(digits)
    return found[:5]


def normalise(rows, kind, target):
    accounts, registered = [], []
    counts = {"checked": 0, "found": 0, "registeredCount": 0, "errors": 0}
    for row in rows:
        if not isinstance(row, dict):
            continue
        category = text(row.get("category", ""), 40)
        if category.lower() in BLOCKED_CATEGORIES:
            continue
        status = row.get("status")
        counts["checked"] += 1
        if status == "Error":
            counts["errors"] += 1
            continue
        extra = row.get("extra") if isinstance(row.get("extra"), dict) else {}
        site = text(row.get("site_name", ""), 80)
        url = text(row.get("url", ""), 500)
        if status == "Registered" and row.get("email"):
            counts["registeredCount"] += 1
            registered.append({"site": site, "category": category, "url": url})
            # Some email modules (Gravatar) also return a profile; keep it as an account.
            if extra.get("profile_url") or extra.get("username"):
                accounts.append(account(site, category, text(extra.get("profile_url") or url, 500), text(extra.get("username", ""), 100), extra))
        elif status == "Found":
            counts["found"] += 1
            accounts.append(account(site, category, url, text(row.get("username", ""), 100), extra))
    return {"engine": "user-scanner", "version": version(), "kind": kind, "target": target, **counts,
            "accounts": accounts[:150], "registered": registered[:150]}


def account(site, category, url, username, extra):
    metadata = {key: text(extra[key], 300) for key in KEEP_KEYS if key in extra and text(extra[key])}
    return {"site": site, "category": category, "url": url, "username": username,
            "confidence": text(extra.get("confidence", ""), 20) or None,
            "pivotSource": text(extra.get("pivot_source", ""), 160) or None,
            "emails": emails_in(extra), "phones": phones_in(extra), "metadata": metadata}


def version():
    try:
        from importlib.metadata import version as v
        return v("user-scanner")
    except Exception:
        return "unknown"


def main():
    if len(sys.argv) not in (3, 4) or sys.argv[1] not in ("username", "email"):
        print(json.dumps({"error": "INVALID_INPUT"}))
        return 2
    kind, target = sys.argv[1], sys.argv[2].strip()
    if target.startswith("-"):
        print(json.dumps({"error": "INVALID_INPUT"}))
        return 2
    if kind == "email" and (len(target) > 254 or not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", target)):
        print(json.dumps({"error": "INVALID_INPUT"}))
        return 2
    if kind == "username" and not re.fullmatch(r"[\w.-]{2,100}", target, re.U):
        print(json.dumps({"error": "INVALID_INPUT"}))
        return 2
    try:
        import user_scanner  # noqa: F401
    except ImportError:
        print(json.dumps({"error": "USER_SCANNER_NOT_INSTALLED"}))
        return 1
    requested = [c.strip().lower() for c in sys.argv[3].split(",")] if len(sys.argv) == 4 and kind == "username" else USERNAME_CATEGORIES
    if any(not re.fullmatch(r"[a-z_]{2,20}", c) for c in requested):
        print(json.dumps({"error": "INVALID_INPUT"}))
        return 2
    categories = [c for c in (requested if kind == "username" else EMAIL_CATEGORIES) if c not in BLOCKED_CATEGORIES]
    with tempfile.TemporaryDirectory(prefix="guardian-us-") as work:
        out = os.path.join(work, "result.json")
        command = [sys.executable, "-m", "user_scanner", "-u" if kind == "username" else "-e", target,
                   "-c", *categories, "--no-nsfw", "--cross-scan", "--cross-sweep", "0",
                   "--cross-links", "verified", "--cross-emails", "verified", "--cross-depth", "1",
                   *(EMAIL_SPEED if kind == "email" else ["-t", "12"]), "-f", "json", "-o", out]
        env = {**os.environ, "PYTHONIOENCODING": "utf-8", "PYTHONUTF8": "1", "NO_COLOR": "1"}
        try:
            subprocess.run(command, stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL,
                           timeout=TIMEOUT, cwd=work, env=env, check=False)
        except subprocess.TimeoutExpired:
            if not os.path.exists(out):
                print(json.dumps({"error": "USER_SCANNER_TIMEOUT"}))
                return 1
        try:
            with open(out, encoding="utf-8") as handle:
                rows = json.load(handle)
        except Exception:
            print(json.dumps({"error": "USER_SCANNER_FAILED"}))
            return 1
    print(json.dumps(normalise(rows if isinstance(rows, list) else [], kind, target), ensure_ascii=True))
    return 0


if __name__ == "__main__":
    sys.exit(main())

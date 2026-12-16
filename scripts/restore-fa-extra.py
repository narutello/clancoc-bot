#!/usr/bin/env python3
"""Restore locales/fa-extra.json from main and merge broadcast section."""
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "locales" / "fa-extra.json"

# Keep this as JSON text (BMP + \u escapes only) so the file stays pure UTF-8.
BROADCAST_JSON = r"""
{
  "owner_only": "\u26d4 \u0641\u0642\u0637 \u0645\u0627\u0644\u06a9 \u0631\u0628\u0627\u062a \u0645\u06cc\u200c\u062a\u0648\u0627\u0646\u062f \u0627\u0632 \u0627\u06cc\u0646 \u062f\u0633\u062a\u0648\u0631 \u0627\u0633\u062a\u0641\u0627\u062f\u0647 \u06a9\u0646\u062f.",
  "usage": "\ud83d\udce3 <b>\u0627\u0631\u0633\u0627\u0644 \u062f\u0633\u062a\u06cc</b>\n\n<code>/broadcast group \u0645\u062a\u0646...</code> \u2014 \u0628\u0647 \u06af\u0631\u0648\u0647 \u06a9\u0644\u0646\n<code>/broadcast users \u0645\u062a\u0646...</code> \u2014 \u0628\u0647 \u06a9\u0627\u0631\u0628\u0631\u0627\u0646\u06cc \u06a9\u0647 \u0631\u0628\u0627\u062a \u0631\u0627 \u0627\u0633\u062a\u0627\u0631\u062a \u06a9\u0631\u062f\u0647\u200c\u0627\u0646\u062f\n\n\u0645\u06cc\u200c\u062a\u0648\u0627\u0646\u06cc \u0631\u0648\u06cc \u06cc\u06a9 \u067e\u06cc\u0627\u0645 \u0631\u06cc\u067e\u0644\u0627\u06cc \u06a9\u0646\u06cc \u0648 \u0641\u0642\u0637 \u0628\u0646\u0648\u06cc\u0633\u06cc:\n<code>/broadcast group</code>\n\n\u0642\u0628\u0644 \u0627\u0632 \u0627\u0631\u0633\u0627\u0644 \u067e\u06cc\u0634\u200c\u0646\u0645\u0627\u06cc\u0634 \u0648 \u062a\u0623\u06cc\u06cc\u062f \u0645\u06cc\u200c\u0622\u06cc\u062f.",
  "no_group": "\u26a0\ufe0f \u0634\u0646\u0627\u0633\u0647 \u06af\u0631\u0648\u0647 \u062a\u0646\u0638\u06cc\u0645 \u0646\u0634\u062f\u0647 \u0627\u0633\u062a.",
  "no_users": "\u26a0\ufe0f \u0647\u0646\u0648\u0632 \u06a9\u0627\u0631\u0628\u0631\u06cc \u062f\u0631 \u062f\u06cc\u062a\u0627\u0628\u06cc\u0633 \u0646\u06cc\u0633\u062a.",
  "preview": "\ud83d\udce3 <b>\u067e\u06cc\u0634\u200c\u0646\u0645\u0627\u06cc\u0634 \u0627\u0631\u0633\u0627\u0644</b>\n\u0647\u062f\u0641: <b>{{target}}</b>\n\u06af\u06cc\u0631\u0646\u062f\u0647: <b>{{count}}</b>\n\n{{text}}\n\n\u0627\u0631\u0633\u0627\u0644 \u0634\u0648\u062f\u061f",
  "target_group": "\u06af\u0631\u0648\u0647 \u06a9\u0644\u0646",
  "target_users": "\u06a9\u0627\u0631\u0628\u0631\u0627\u0646 \u0631\u0628\u0627\u062a",
  "confirm_btn": "\u2705 \u0627\u0631\u0633\u0627\u0644",
  "cancel_btn": "\u274c \u0644\u063a\u0648",
  "cancelled": "\u0644\u063a\u0648 \u0634\u062f.",
  "expired": "\u23f1 \u0627\u06cc\u0646 \u067e\u06cc\u0634\u200c\u0646\u0645\u0627\u06cc\u0634 \u0645\u0646\u0642\u0636\u06cc \u0634\u062f\u0647. \u062f\u0648\u0628\u0627\u0631\u0647 /broadcast \u0628\u0632\u0646.",
  "sending": "\u23f3 \u062f\u0631 \u062d\u0627\u0644 \u0627\u0631\u0633\u0627\u0644...",
  "done": "\u2705 \u062a\u0645\u0627\u0645 \u0634\u062f.\n\u0627\u0631\u0633\u0627\u0644 \u0645\u0648\u0641\u0642: <b>{{ok}}</b> / {{total}}\n\u0628\u0644\u0627\u06a9\u200c\u0634\u062f\u0647: <b>{{blocked}}</b>\n\u062e\u0637\u0627: <b>{{failed}}</b>"
}
"""


def main() -> int:
    raw = subprocess.check_output(
        ["git", "show", "main:locales/fa-extra.json"],
        cwd=ROOT,
        text=True,
    )
    data = json.loads(raw)
    # json.loads correctly decodes surrogate pairs in JSON \u escapes
    data["broadcast"] = json.loads(BROADCAST_JSON)

    body = data.get("help", {}).get("body_owner", "")
    if "/broadcast" not in body:
        needle = "<code>/testw</code> \u2014 \u067e\u06cc\u0634\u200c\u0646\u0645\u0627\u06cc\u0634 \u0648\u06cc\u062c\u062a"
        insert = (
            needle
            + "\n<code>/broadcast</code> \u2014 \u067e\u06cc\u0627\u0645 \u062f\u0633\u062a\u06cc \u0628\u0647 \u06af\u0631\u0648\u0647 \u06a9\u0644\u0646 \u06cc\u0627 \u0647\u0645\u0647\u0654 \u06a9\u0627\u0631\u0628\u0631\u0627\u0646 \u0631\u0628\u0627\u062a"
        )
        # Decode the unicode escapes in needle/insert via unicode_escape
        needle = needle.encode("utf-8").decode("unicode_escape")
        insert = insert.encode("utf-8").decode("unicode_escape")
        if needle in body:
            body = body.replace(needle, insert)
        else:
            body = (
                body.rstrip()
                + "\n<code>/broadcast</code> \u2014 \u067e\u06cc\u0627\u0645 \u062f\u0633\u062a\u06cc \u0628\u0647 \u06af\u0631\u0648\u0647 \u06a9\u0644\u0646 \u06cc\u0627 \u0647\u0645\u0647\u0654 \u06a9\u0627\u0631\u0628\u0631\u0627\u0646 \u0631\u0628\u0627\u062a\n".encode(
                    "utf-8"
                ).decode("unicode_escape")
            )
        data.setdefault("help", {})["body_owner"] = body

    text = json.dumps(data, ensure_ascii=False, indent=2) + "\n"
    OUT.write_text(text, encoding="utf-8")
    print(f"wrote {OUT} with keys: {sorted(data.keys())}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

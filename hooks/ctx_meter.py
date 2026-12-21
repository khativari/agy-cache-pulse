#!/usr/bin/env python3
"""PreInvocation context-window & cache-hit meter for Google Antigravity.

Adds ZERO tokens to model context and never breaks the prompt cache
(displays a UI-only notice via `metadata.user_markdown`).

Features:
1. Per-turn neutral line (`invocationNum == 0`):
   `✦ 105K / 512K (21%) · cache 98%`
2. On-demand `/ctx` command (guarded by `last_user_step` so background wakeups
   never re-trigger it).
3. One-time 75% context reminder (auto-resets below 70%).

Toggle off: create `~/.gemini/config/ctx-meter-off` (or use the checkbox in
AGY Cache Pulse settings). Language: `AGY_CTX_LANG=en|ru` (default `en`).
"""

from __future__ import annotations

import json
import os
import re
import sys
from pathlib import Path

HOME = Path.home()
OFF_FILE = Path(os.environ.get("AGY_CTX_OFF_FILE", str(HOME / ".gemini" / "config" / "ctx-meter-off")))
LANG = os.environ.get("AGY_CTX_LANG", "en").lower()
IS_RU = LANG.startswith("ru")

MANUAL_TRIGGERS = {"ctx", "!ctx", "/ctx"}
SILENT_COMMANDS = {"/compact", "compact"}
THRESHOLD_PCT = 75.0
RESET_PCT = 70.0

MODEL_LIMITS = (
    ("gemini-4-neon", 512_000),
    ("gemini-4-carbon", 512_000),
    ("gemini-4-hydrogen", 512_000),
    ("gemini-4-argon", 512_000),
    ("gemini-3", 1_000_000),
    ("claude", 200_000),
)
DEFAULT_LIMIT = 512_000


def context_limit(model: str) -> int:
    low = (model or "").lower()
    for prefix, limit in MODEL_LIMITS:
        if prefix in low:
            return limit
    return DEFAULT_LIMIT


def fmt_k(tokens: int) -> str:
    if tokens >= 1_000_000 and tokens % 1_000_000 == 0:
        return f"{tokens // 1_000_000}M"
    if tokens >= 1_000:
        return f"{round(tokens / 1_000)}K"
    return str(tokens)


def read_transcript_info(transcript_path: str) -> tuple[dict | None, int | None]:
    if not transcript_path:
        return None, None
    path = Path(transcript_path)
    if not path.is_file():
        return None, None
    prev_cache: int | None = None
    last: dict | None = None
    last_user_step: int | None = None
    compacted_after_last = False
    compacted_between = False
    try:
        with path.open("r", encoding="utf-8", errors="replace") as f:
            for line in f:
                if (
                    '"PLANNER_RESPONSE"' not in line
                    and '"USER_INPUT"' not in line
                    and '"CHECKPOINT"' not in line
                ):
                    continue
                try:
                    obj = json.loads(line)
                except json.JSONDecodeError:
                    continue
                kind = obj.get("type")
                if kind == "USER_INPUT":
                    step = obj.get("step_index")
                    if step is not None:
                        last_user_step = int(step)
                elif kind == "CHECKPOINT":
                    compacted_after_last = True
                elif kind == "PLANNER_RESPONSE" and "input_tokens" in obj:
                    if last is not None:
                        prev_cache = int(last.get("cache_read_tokens") or 0)
                    compacted_between = compacted_after_last
                    compacted_after_last = False
                    last = obj
    except OSError:
        return None, None
    if not last:
        return None, last_user_step
    inp = int(last.get("input_tokens") or 0)
    cache = int(last.get("cache_read_tokens") or 0)
    used = inp + cache
    model = str(last.get("model") or "")
    return (
        {
            "used": used,
            "input_tokens": inp,
            "cache_read_tokens": cache,
            "prev_cache": prev_cache,
            "compacted_after_last": compacted_after_last,
            "compacted_between": compacted_between,
            "model": model,
        },
        last_user_step,
    )


def state_file(payload: dict) -> Path | None:
    art = str(payload.get("artifactDirectoryPath") or "").strip()
    if not art:
        return None
    return Path(art) / "scratch" / ".ctx_meter_state.json"


def load_state(path: Path | None) -> dict:
    if not path or not path.is_file():
        return {}
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except Exception:
        return {}


def save_state(path: Path | None, data: dict) -> None:
    if not path:
        return
    try:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(data), encoding="utf-8")
    except OSError:
        pass


def make_notice(markdown: str, system_msg: str = "") -> dict:
    steps: list[dict] = [
        {
            "systemMessage": {
                "systemMessage": "",
                "metadata": {"user_markdown": markdown},
            }
        }
    ]
    if system_msg:
        steps.append({"systemMessage": {"systemMessage": system_msg}})
    return {"injectSteps": steps}


def manual_reply(markdown: str) -> dict:
    sys_msg = (
        "[ctx-meter] Результат команды уже показан пользователю в UI. Ответь ровно: Ок."
        if IS_RU
        else "[ctx-meter] Output was already rendered to the user in UI. Reply only: Ok."
    )
    return make_notice(markdown, system_msg=sys_msg)


def normalize_command(user_input: str) -> str:
    text = str(user_input or "")
    m = re.search(r"<USER_REQUEST>\s*(.*?)\s*</USER_REQUEST>", text, flags=re.DOTALL)
    if m:
        text = m.group(1)
    lines = [ln.strip() for ln in text.splitlines() if ln.strip()]
    return lines[0].lower() if lines else ""


def evaluate(payload: dict) -> dict:
    if OFF_FILE.exists():
        return {}
    root = str(payload.get("rootConversationId") or "")
    conv = str(payload.get("conversationId") or "")
    if root and conv and root != conv:
        return {}
    if int(payload.get("invocationNum") or 0) != 0:
        return {}

    user_input = normalize_command(str(payload.get("lastUserInput") or ""))
    if user_input in SILENT_COMMANDS:
        return {}
    st_path = state_file(payload)
    state = load_state(st_path)
    usage, last_user_step = read_transcript_info(str(payload.get("transcriptPath") or ""))

    is_manual = user_input in MANUAL_TRIGGERS and (
        last_user_step is None or state.get("last_cmd_step") != last_user_step
    )

    if not usage:
        if is_manual:
            if last_user_step is not None:
                state["last_cmd_step"] = last_user_step
                save_state(st_path, state)
            msg = "✦ **Контекст:** первый ход сессии." if IS_RU else "✦ **Context:** first turn of session."
            return manual_reply(msg)
        return {}

    if usage.get("compacted_after_last"):
        msg = (
            "✦ Контекст сжат (`/compact`) — актуальный объём после этого хода"
            if IS_RU
            else "✦ Context compacted (`/compact`) — updated size after this turn"
        )
        if is_manual:
            if last_user_step is not None:
                state["last_cmd_step"] = last_user_step
                save_state(st_path, state)
            return manual_reply(msg)
        return make_notice(msg)

    model = usage["model"] or str(payload.get("modelName") or "")
    limit = context_limit(model)
    used = usage["used"]
    pct = (used / limit * 100.0) if limit > 0 else 0.0
    cache_pct = round(usage["cache_read_tokens"] / used * 100) if used > 0 else 0
    cache_lbl = "кэш" if IS_RU else "cache"

    if is_manual:
        if last_user_step is not None:
            state["last_cmd_step"] = last_user_step
            save_state(st_path, state)
        prefix = "✦ **Контекст:**" if IS_RU else "✦ **Context:**"
        msg = f"{prefix} {fmt_k(used)} / {fmt_k(limit)} ({pct:.0f}%) · {cache_lbl} {cache_pct}%" + (
            f" · `{model}`" if model else ""
        )
        return manual_reply(msg)

    state_dirty = False
    lines = [f"✦ {fmt_k(used)} / {fmt_k(limit)} ({pct:.0f}%) · {cache_lbl} {cache_pct}%"]

    # Cache drop alert: only when previous turn already had a warm cache (>=10K)
    # and no /compact CHECKPOINT occurred between turns.
    prev_cache = usage.get("prev_cache")
    cur_cache = usage["cache_read_tokens"]
    if (
        not usage.get("compacted_between")
        and prev_cache is not None
        and prev_cache >= 10_000
        and (cur_cache == 0 or cur_cache < prev_cache * 0.5)
    ):
        lines.append(f"⚠️ cache drop {fmt_k(prev_cache)} → {fmt_k(cur_cache)}")

    notified = bool(state.get("notified_75"))
    if pct < RESET_PCT and notified:
        state["notified_75"] = False
        state_dirty = True
    elif pct >= THRESHOLD_PCT and not notified:
        state["notified_75"] = True
        state_dirty = True
        warn = (
            f"✦ Порог 75% пройден ({pct:.0f}%) — можно сделать `/compact` или новый чат до автокомпакции."
            if IS_RU
            else f"✦ 75% context threshold reached ({pct:.0f}%) — consider `/compact` or a fresh chat."
        )
        lines.append(warn)

    if state_dirty:
        save_state(st_path, state)

    return make_notice("  \n".join(lines))


def main() -> int:
    try:
        raw = sys.stdin.read()
        payload = json.loads(raw) if raw.strip() else {}
    except Exception:
        sys.stdout.write("{}\n")
        return 0
    result = evaluate(payload)
    sys.stdout.write(json.dumps(result, ensure_ascii=False) + "\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

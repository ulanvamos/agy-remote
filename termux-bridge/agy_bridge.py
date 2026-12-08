#!/usr/bin/env python3
"""
AGY Remote v3.0.0 - Termux Background Bridge Server
Zero-dependency pure Python 3 asyncio server (HTTP REST + RFC 6455 WebSocket + Linux PTY).
Features:
  - Structured Chat (`agy -p` stream-json + smart fallback & conversation continuity)
  - Multi-tab Persistent Interactive PTY Terminal (`agy TUI`, `agy -c`, Termux Shell)
  - Live `agy models`, `agy mcp list`, `agy plugin list`, `agy agents`
  - Full Git Review (branch, status, diff, commit, push, discard)
  - Workspace File Browser + File Reader + Image/File Upload from Android Gallery
  - Automations & System Info
"""

import argparse
import asyncio
import base64
import collections
import hashlib
import json
import mimetypes
import os
import re
import shlex
import shutil
import signal
import struct
import subprocess
import tarfile
import tempfile
import time
import urllib.parse
import urllib.request
import uuid
from pathlib import Path
from typing import Any, Dict, List, Optional, Set, Tuple

HAS_PTY = False
try:
    import fcntl
    import pty
    import termios

    HAS_PTY = True
except ImportError:
    HAS_PTY = False

WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11"
VERSION = "3.1.6"

DATA_DIR = Path(os.environ.get("AGY_BRIDGE_DATA", str(Path.home() / ".agy-bridge")))
STATE_FILE = DATA_DIR / "state.json"
UPLOADS_DIR = DATA_DIR / "uploads"

NOISE_LINE_RE = re.compile(r"^ERROR:\s+logging before google\.Init:.*$", re.IGNORECASE)
ANSI_ESCAPE_RE = re.compile(r"\x1b\[[0-9;?]*[ -/]*[@-~]|\x1b\][^\x07]*\x07")


def now_ms() -> int:
    return int(time.time() * 1000)


def is_noise_line(line: str) -> bool:
    return bool(NOISE_LINE_RE.match(line.strip()))


def strip_ansi(text: str) -> str:
    return ANSI_ESCAPE_RE.sub("", text)


def expand_path(raw: str) -> str:
    if not raw:
        return str(Path.home())
    return str(Path(os.path.expanduser(raw)).resolve())


def safe_filename(name: str) -> str:
    base = Path(name or "file").name
    cleaned = re.sub(r"[^A-Za-z0-9._-]+", "_", base).strip("._")
    return cleaned or f"upload_{uuid.uuid4().hex[:6]}"


def build_env() -> Dict[str, str]:
    env = os.environ.copy()
    extra_bins = []
    prefix = env.get("PREFIX", "/data/data/com.termux/files/usr")
    for candidate in [
        f"{prefix}/bin",
        str(Path.home() / ".local" / "bin"),
        str(Path.home() / "bin"),
        "/usr/local/bin",
        "/usr/bin",
    ]:
        if os.path.isdir(candidate) and candidate not in env.get("PATH", ""):
            extra_bins.append(candidate)
    if extra_bins:
        env["PATH"] = os.pathsep.join(extra_bins + [env.get("PATH", "")])
    env.setdefault("TERM", "xterm-256color")
    env.setdefault("COLORTERM", "truecolor")
    env.setdefault("LANG", "en_US.UTF-8")
    return env


class StateStore:
    def __init__(self, path: Path):
        self.path = path
        self.data: Dict[str, Any] = {}
        self._load()

    def _default_state(self) -> Dict[str, Any]:
        home = str(Path.home())
        proj_id = "proj-default"
        sess_id = "sess-welcome"
        return {
            "config": {
                "agyBin": os.environ.get("AGY_BIN", "agy"),
                "model": "",
                "effort": "high",
                "mode": "auto",
                "skipPermissions": False,
                "extraFlags": "",
            },
            "projects": [
                {
                    "id": proj_id,
                    "name": Path(home).name or "home",
                    "path": home,
                    "createdAt": now_ms(),
                }
            ],
            "sessions": [
                {
                    "id": sess_id,
                    "projectId": proj_id,
                    "title": "New Conversation",
                    "conversationId": "",
                    "status": "idle",
                    "unread": False,
                    "updatedAt": now_ms(),
                    "messages": [],
                }
            ],
            "automations": [
                {"id": "auto-git", "title": "Git Status & Summary", "prompt": "Summarize git status and recent changes"},
                {"id": "auto-review", "title": "Code Review", "prompt": "Review recent changes for bugs and improvements"},
                {"id": "auto-test", "title": "Run Tests", "prompt": "Find and run the test suite, then summarize results"},
                {"id": "auto-arch", "title": "Project Overview", "prompt": "Summarize this project's architecture and folder structure"},
            ],
        }

    def _load(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        if self.path.exists():
            try:
                loaded = json.loads(self.path.read_text(encoding="utf-8"))
                if isinstance(loaded, dict) and "projects" in loaded and "sessions" in loaded:
                    self.data = loaded
                    defaults = self._default_state()
                    self.data.setdefault("config", defaults["config"])
                    self.data.setdefault("automations", defaults["automations"])
                    for s in self.data.get("sessions", []):
                        if s.get("status") == "running":
                            s["status"] = "idle"
                        s.setdefault("unread", False)
                    return
            except Exception:
                pass
        self.data = self._default_state()
        self.save()

    def save(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        tmp = self.path.with_suffix(".tmp")
        tmp.write_text(json.dumps(self.data, ensure_ascii=False, indent=2), encoding="utf-8")
        tmp.replace(self.path)

    @property
    def config(self) -> Dict[str, Any]:
        return self.data["config"]

    def get_project(self, project_id: str) -> Optional[Dict[str, Any]]:
        for p in self.data["projects"]:
            if p["id"] == project_id:
                return p
        return None

    def get_session(self, session_id: str) -> Optional[Dict[str, Any]]:
        for s in self.data["sessions"]:
            if s["id"] == session_id:
                return s
        return None

    def add_project(self, path: str, name: Optional[str] = None) -> Dict[str, Any]:
        resolved = expand_path(path)
        for existing in self.data["projects"]:
            if existing["path"] == resolved:
                return existing
        proj = {
            "id": f"proj-{uuid.uuid4().hex[:8]}",
            "name": (name or Path(resolved).name or resolved).strip(),
            "path": resolved,
            "createdAt": now_ms(),
        }
        self.data["projects"].append(proj)
        self.save()
        return proj

    def delete_project(self, project_id: str) -> bool:
        if len(self.data["projects"]) <= 1:
            return False
        before = len(self.data["projects"])
        self.data["projects"] = [p for p in self.data["projects"] if p["id"] != project_id]
        fallback_pid = self.data["projects"][0]["id"]
        for s in self.data["sessions"]:
            if s["projectId"] == project_id:
                s["projectId"] = fallback_pid
        if len(self.data["projects"]) != before:
            self.save()
            return True
        return False

    def create_session(self, project_id: str, title: str = "New Conversation") -> Dict[str, Any]:
        if not self.get_project(project_id):
            if self.data["projects"]:
                project_id = self.data["projects"][0]["id"]
            else:
                proj = self.add_project(str(Path.home()))
                project_id = proj["id"]
        sess = {
            "id": f"sess-{uuid.uuid4().hex[:10]}",
            "projectId": project_id,
            "title": title.strip() or "New Conversation",
            "conversationId": "",
            "status": "idle",
            "unread": False,
            "updatedAt": now_ms(),
            "messages": [],
        }
        self.data["sessions"].insert(0, sess)
        self.save()
        return sess

    def update_session(self, session_id: str, patch: Dict[str, Any]) -> Optional[Dict[str, Any]]:
        sess = self.get_session(session_id)
        if not sess:
            return None
        if "title" in patch and str(patch["title"]).strip():
            sess["title"] = str(patch["title"]).strip()[:80]
        if "unread" in patch:
            sess["unread"] = bool(patch["unread"])
        if "projectId" in patch and self.get_project(str(patch["projectId"])):
            sess["projectId"] = str(patch["projectId"])
        if patch.get("clearMessages"):
            sess["messages"] = []
            sess["conversationId"] = ""
            sess["updatedAt"] = now_ms()
        self.save()
        return sess

    def delete_session(self, session_id: str) -> bool:
        before = len(self.data["sessions"])
        self.data["sessions"] = [s for s in self.data["sessions"] if s["id"] != session_id]
        if len(self.data["sessions"]) != before:
            self.save()
            return True
        return False

    def session_summaries(self) -> List[Dict[str, Any]]:
        return [
            {
                "id": s["id"],
                "projectId": s["projectId"],
                "title": s["title"],
                "conversationId": s.get("conversationId", ""),
                "status": s.get("status", "idle"),
                "unread": bool(s.get("unread", False)),
                "updatedAt": s.get("updatedAt", 0),
                "messageCount": len(s.get("messages", [])),
            }
            for s in self.data["sessions"]
        ]


# ---------------------------------------------------------------------------
# Pure Python RFC 6455 WebSocket Connection
# ---------------------------------------------------------------------------


class WebSocketClosed(Exception):
    pass


class WebSocketConn:
    def __init__(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter):
        self.reader = reader
        self.writer = writer
        self.closed = False
        self._write_lock = asyncio.Lock()

    async def send_frame(self, opcode: int, payload: bytes) -> None:
        if self.closed:
            return
        header = bytearray()
        header.append(0x80 | (opcode & 0x0F))
        length = len(payload)
        if length < 126:
            header.append(length)
        elif length < 65536:
            header.append(126)
            header.extend(struct.pack("!H", length))
        else:
            header.append(127)
            header.extend(struct.pack("!Q", length))
        async with self._write_lock:
            if self.closed:
                return
            try:
                self.writer.write(bytes(header) + payload)
                await self.writer.drain()
            except Exception:
                self.closed = True

    async def send_text(self, text: str) -> None:
        await self.send_frame(0x1, text.encode("utf-8", errors="replace"))

    async def send_json(self, obj: Any) -> None:
        await self.send_text(json.dumps(obj, ensure_ascii=False))

    async def close(self, code: int = 1000) -> None:
        if not self.closed:
            try:
                await self.send_frame(0x8, struct.pack("!H", code))
            except Exception:
                pass
            self.closed = True
            try:
                self.writer.close()
            except Exception:
                pass

    async def recv(self) -> Tuple[int, bytes]:
        fragments: List[bytes] = []
        first_opcode: Optional[int] = None
        while True:
            try:
                head = await self.reader.readexactly(2)
            except (asyncio.IncompleteReadError, ConnectionError, OSError):
                self.closed = True
                raise WebSocketClosed()

            b1, b2 = head[0], head[1]
            fin = (b1 & 0x80) != 0
            opcode = b1 & 0x0F
            masked = (b2 & 0x80) != 0
            length = b2 & 0x7F

            if length == 126:
                ext = await self.reader.readexactly(2)
                length = struct.unpack("!H", ext)[0]
            elif length == 127:
                ext = await self.reader.readexactly(8)
                length = struct.unpack("!Q", ext)[0]

            mask_key = await self.reader.readexactly(4) if masked else None
            payload = await self.reader.readexactly(length) if length > 0 else b""

            if masked and mask_key:
                payload = bytes(b ^ mask_key[i & 3] for i, b in enumerate(payload))

            if opcode == 0x8:
                await self.close()
                raise WebSocketClosed()
            if opcode == 0x9:
                await self.send_frame(0xA, payload)
                continue
            if opcode == 0xA:
                continue

            if first_opcode is None:
                first_opcode = opcode
            fragments.append(payload)
            if fin:
                return first_opcode, b"".join(fragments)


# ---------------------------------------------------------------------------
# Interactive PTY Manager (Linux / Termux)
# ---------------------------------------------------------------------------


class PtySession:
    def __init__(self, term_id: str, cwd: str, command: List[str], cols: int = 100, rows: int = 32):
        self.term_id = term_id
        self.cwd = cwd
        self.command = command
        self.cols = cols
        self.rows = rows
        self.master_fd: Optional[int] = None
        self.proc: Optional[subprocess.Popen] = None
        self.clients: Set[WebSocketConn] = set()
        self.scrollback: collections.deque[bytes] = collections.deque(maxlen=400)
        self.scrollback_bytes = 0
        self.max_scrollback_bytes = 65536
        self.alive = False
        self._loop: Optional[asyncio.AbstractEventLoop] = None

    def start(self, loop: asyncio.AbstractEventLoop) -> None:
        if not HAS_PTY:
            raise RuntimeError("PTY is only available on Linux/Termux.")
        self._loop = loop
        master_fd, slave_fd = pty.openpty()
        self.master_fd = master_fd
        self._set_winsize(self.cols, self.rows)

        work_dir = self.cwd if os.path.isdir(self.cwd) else str(Path.home())
        env = build_env()
        self.proc = subprocess.Popen(
            self.command,
            stdin=slave_fd,
            stdout=slave_fd,
            stderr=slave_fd,
            cwd=work_dir,
            env=env,
            start_new_session=True,
            close_fds=True,
        )
        os.close(slave_fd)
        os.set_blocking(master_fd, False)
        self.alive = True
        loop.add_reader(master_fd, self._on_readable)

    def _set_winsize(self, cols: int, rows: int) -> None:
        if self.master_fd is None or not HAS_PTY:
            return
        cols = max(20, min(cols, 500))
        rows = max(5, min(rows, 200))
        self.cols, self.rows = cols, rows
        winsize = struct.pack("HHHH", rows, cols, 0, 0)
        try:
            fcntl.ioctl(self.master_fd, termios.TIOCSWINSZ, winsize)
        except OSError:
            pass

    def resize(self, cols: int, rows: int) -> None:
        self._set_winsize(cols, rows)
        if self.proc and self.proc.poll() is None:
            try:
                os.killpg(os.getpgid(self.proc.pid), signal.SIGWINCH)
            except OSError:
                pass

    def write(self, data: bytes) -> None:
        if self.master_fd is None or not self.alive:
            return
        try:
            os.write(self.master_fd, data)
        except OSError:
            pass

    def _append_scrollback(self, chunk: bytes) -> None:
        self.scrollback.append(chunk)
        self.scrollback_bytes += len(chunk)
        while self.scrollback_bytes > self.max_scrollback_bytes and len(self.scrollback) > 1:
            removed = self.scrollback.popleft()
            self.scrollback_bytes -= len(removed)

    def get_replay_text(self) -> str:
        return b"".join(self.scrollback).decode("utf-8", errors="replace")

    def _on_readable(self) -> None:
        if self.master_fd is None:
            return
        try:
            data = os.read(self.master_fd, 8192)
        except BlockingIOError:
            return
        except OSError:
            data = b""

        if not data:
            self._handle_exit()
            return

        self._append_scrollback(data)
        text = data.decode("utf-8", errors="replace")
        if self._loop:
            self._loop.create_task(self._broadcast({"type": "output", "data": text}))

    def _handle_exit(self) -> None:
        self.alive = False
        if self._loop and self.master_fd is not None:
            try:
                self._loop.remove_reader(self.master_fd)
            except Exception:
                pass
        if self.master_fd is not None:
            try:
                os.close(self.master_fd)
            except OSError:
                pass
            self.master_fd = None
        code = self.proc.poll() if self.proc else 0
        if self._loop:
            self._loop.create_task(self._broadcast({"type": "exit", "code": code}))

    async def _broadcast(self, msg: Dict[str, Any]) -> None:
        dead = []
        for ws in list(self.clients):
            if ws.closed:
                dead.append(ws)
                continue
            await ws.send_json(msg)
        for ws in dead:
            self.clients.discard(ws)

    def stop(self) -> None:
        self.alive = False
        if self._loop and self.master_fd is not None:
            try:
                self._loop.remove_reader(self.master_fd)
            except Exception:
                pass
        if self.proc and self.proc.poll() is None:
            try:
                os.killpg(os.getpgid(self.proc.pid), signal.SIGTERM)
            except OSError:
                try:
                    self.proc.terminate()
                except OSError:
                    pass
        if self.master_fd is not None:
            try:
                os.close(self.master_fd)
            except OSError:
                pass
            self.master_fd = None


# ---------------------------------------------------------------------------
# Stream-JSON Normalizer & CLI Helpers
# ---------------------------------------------------------------------------


def _extract_nested_text(obj: Any, depth: int = 0) -> str:
    if depth > 6 or obj is None:
        return ""
    if isinstance(obj, str):
        return obj
    if isinstance(obj, list):
        return "".join(_extract_nested_text(item, depth + 1) for item in obj)
    if isinstance(obj, dict):
        role = str(obj.get("role") or "").lower()
        if role == "user":
            return ""
        btype = str(obj.get("type") or "").lower()
        if btype in ("user", "input", "tool_use", "tool_call", "tool_result", "thinking", "thought", "reasoning", "system", "init"):
            return ""
        for key in ("text", "output_text", "response", "result", "markdown"):
            val = obj.get(key)
            if isinstance(val, str) and val:
                return val
        for key in ("delta", "content", "parts", "message", "item", "data", "payload", "candidates", "choices", "output"):
            if key in obj:
                found = _extract_nested_text(obj[key], depth + 1)
                if found:
                    return found
    return ""


def extract_stream_event(raw_line: str) -> Dict[str, Any]:
    stripped = raw_line.strip()
    if not stripped or is_noise_line(stripped):
        return {"kind": "noop"}
    if not stripped.startswith("{"):
        return {"kind": "delta", "text": raw_line}
    try:
        obj = json.loads(stripped)
    except json.JSONDecodeError:
        return {"kind": "delta", "text": raw_line}

    if not isinstance(obj, dict):
        return {"kind": "delta", "text": raw_line}

    data_dict = obj.get("data") if isinstance(obj.get("data"), dict) else {}
    meta_dict = obj.get("metadata") if isinstance(obj.get("metadata"), dict) else {}
    conv_id = (
        obj.get("conversation_id")
        or obj.get("conversationId")
        or obj.get("session_id")
        or obj.get("sessionId")
        or meta_dict.get("conversation_id")
        or data_dict.get("conversation_id")
        or ""
    )

    ev_type = str(obj.get("type") or obj.get("event") or "").lower()
    role = str(obj.get("role") or (obj.get("message") or {}).get("role") or "").lower()

    if role == "user" or ev_type in ("user", "user_message", "init", "session", "start", "ping"):
        return {"kind": "meta", "conversationId": conv_id} if conv_id else {"kind": "noop"}

    if ev_type in ("thought", "thinking", "reasoning", "thought_delta", "thinking_delta"):
        text = obj.get("text") or obj.get("delta") or obj.get("content") or obj.get("thinking") or ""
        return {"kind": "thought", "text": str(text), "conversationId": conv_id}

    if ev_type in ("tool_call", "tool_use", "function_call", "tool"):
        name = obj.get("name") or obj.get("tool") or (obj.get("tool_call") or {}).get("name") or "tool"
        args = obj.get("args") or obj.get("input") or obj.get("arguments") or {}
        return {"kind": "tool_call", "toolName": str(name), "toolArgs": args, "conversationId": conv_id}

    if ev_type in ("tool_result", "function_response"):
        name = obj.get("name") or obj.get("tool") or "tool"
        out = obj.get("output") or obj.get("result") or obj.get("content") or ""
        return {"kind": "tool_result", "toolName": str(name), "text": str(out)[:400], "conversationId": conv_id}

    if ev_type == "error" or ("error" in obj and isinstance(obj["error"], (str, dict)) and obj["error"]):
        err = obj.get("error")
        msg = err.get("message", str(err)) if isinstance(err, dict) else str(err)
        return {"kind": "error", "text": msg, "conversationId": conv_id}

    if ev_type in ("result", "done", "complete", "final", "turn_complete", "response"):
        return {"kind": "result", "text": _extract_nested_text(obj), "conversationId": conv_id}

    delta = obj.get("delta")
    if isinstance(delta, dict) and (delta.get("type") == "thinking_delta" or "thinking" in delta):
        return {"kind": "thought", "text": str(delta.get("thinking") or delta.get("text") or ""), "conversationId": conv_id}

    extracted = _extract_nested_text(obj)
    if extracted:
        return {"kind": "delta", "text": extracted, "conversationId": conv_id}

    if conv_id:
        return {"kind": "meta", "conversationId": conv_id}

    return {"kind": "noop"}


async def run_quick_cmd(cmd: List[str], cwd: Optional[str] = None, timeout: float = 15.0) -> Tuple[int, str, str]:
    try:
        proc = await asyncio.create_subprocess_exec(
            *cmd,
            cwd=cwd,
            env=build_env(),
            stdin=asyncio.subprocess.DEVNULL,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.PIPE,
        )
        out_b, err_b = await asyncio.wait_for(proc.communicate(), timeout=timeout)
        out_lines = [
            strip_ansi(l)
            for l in out_b.decode("utf-8", errors="replace").splitlines()
            if not is_noise_line(l)
        ]
        err_lines = [
            strip_ansi(l)
            for l in err_b.decode("utf-8", errors="replace").splitlines()
            if not is_noise_line(l)
        ]
        return proc.returncode or 0, "\n".join(out_lines).strip(), "\n".join(err_lines).strip()
    except Exception as exc:
        return -1, "", str(exc)


async def get_git_summary(cwd: str) -> Dict[str, Any]:
    if not cwd or not os.path.isdir(cwd):
        return {"isRepo": False, "branch": "", "files": [], "filesChanged": 0, "insertions": 0, "deletions": 0}
    rc, top, _ = await run_quick_cmd(["git", "rev-parse", "--is-inside-work-tree"], cwd=cwd, timeout=5)
    if rc != 0 or top.strip() != "true":
        return {"isRepo": False, "branch": "", "files": [], "filesChanged": 0, "insertions": 0, "deletions": 0}

    _, branch, _ = await run_quick_cmd(["git", "rev-parse", "--abbrev-ref", "HEAD"], cwd=cwd, timeout=5)
    _, status_out, _ = await run_quick_cmd(["git", "status", "--porcelain"], cwd=cwd, timeout=6)
    _, numstat_out, _ = await run_quick_cmd(["git", "diff", "--numstat"], cwd=cwd, timeout=6)
    _, staged_numstat, _ = await run_quick_cmd(["git", "diff", "--cached", "--numstat"], cwd=cwd, timeout=6)

    stats_map: Dict[str, List[int]] = {}
    for blob in (numstat_out, staged_numstat):
        for line in blob.splitlines():
            parts = line.split("\t")
            if len(parts) >= 3:
                add = int(parts[0]) if parts[0].isdigit() else 0
                rem = int(parts[1]) if parts[1].isdigit() else 0
                fname = parts[2]
                prev = stats_map.get(fname, [0, 0])
                stats_map[fname] = [prev[0] + add, prev[1] + rem]

    files = []
    total_add = 0
    total_del = 0
    for line in status_out.splitlines():
        if len(line) < 4:
            continue
        code = line[:2].strip() or "M"
        fname = line[3:].strip().strip('"')
        add, rem = stats_map.get(fname, [0, 0])
        total_add += add
        total_del += rem
        files.append({"path": fname, "status": code, "insertions": add, "deletions": rem})

    return {
        "isRepo": True,
        "branch": branch.strip(),
        "files": files,
        "filesChanged": len(files),
        "insertions": total_add,
        "deletions": total_del,
    }


def parse_models_output(raw: str) -> List[Dict[str, str]]:
    trimmed = raw.strip()
    if trimmed.startswith("[") or trimmed.startswith("{"):
        try:
            data = json.loads(trimmed)
            arr = data if isinstance(data, list) else data.get("models", [])
            out = []
            for item in arr:
                if isinstance(item, str):
                    out.append({"id": item, "label": item, "description": ""})
                elif isinstance(item, dict):
                    mid = str(item.get("id") or item.get("name") or item.get("model") or "").strip()
                    if mid:
                        out.append({
                            "id": mid,
                            "label": str(item.get("displayName") or item.get("label") or mid),
                            "description": str(item.get("description") or ""),
                        })
            if out:
                return out
        except Exception:
            pass

    models: List[Dict[str, str]] = []
    seen = set()
    for line in raw.splitlines():
        clean = line.strip()
        if not clean or clean.startswith("-") or clean.startswith("=") or clean.lower().startswith("available"):
            continue
        clean = re.sub(r"^[\*\-•>✓\s]+", "", clean).strip()
        if not clean:
            continue
        parts = re.split(r"\s{2,}|\t|\s+-\s+|\s+:\s+", clean, maxsplit=1)
        first = parts[0].strip()
        desc = parts[1].strip() if len(parts) > 1 else ""
        if first.lower() in ("model", "id", "name", "alias", "models"):
            continue
        model_id = first.split()[0] if first else ""
        if not model_id or model_id in seen:
            continue
        seen.add(model_id)
        label = first if len(first) > len(model_id) else model_id
        models.append({"id": model_id, "label": label, "description": desc})
    return models


def _install_agy_arm64_fallback() -> Tuple[bool, str]:
    """Fallback for x86_64 Android environments (WSA / Chromebook / Emulators) with ARM64 translation."""
    manifest_url = "https://antigravity-cli-auto-updater-974169037036.us-central1.run.app/manifests/android_arm64.json"
    logs = ["Fallback: downloading android_arm64 package..."]
    try:
        with urllib.request.urlopen(manifest_url, timeout=20) as resp:
            manifest = json.loads(resp.read().decode("utf-8"))
        tar_url = manifest["url"]
        ver = manifest.get("version", "latest")
        logs.append(f"Manifest fetched: v{ver}")

        target_dir = Path.home() / ".local" / "bin"
        target_dir.mkdir(parents=True, exist_ok=True)
        dest_bin = target_dir / "agy"

        with tempfile.TemporaryDirectory() as tmpdir:
            tar_path = Path(tmpdir) / "agy_arm64.tar.gz"
            with urllib.request.urlopen(tar_url, timeout=120) as r, open(tar_path, "wb") as out_f:
                shutil.copyfileobj(r, out_f)
            logs.append("Archive downloaded, extracting...")
            extracted = False
            with tarfile.open(tar_path, "r:gz") as tf:
                members = [m for m in tf.getmembers() if m.isfile()]
                target_member = next(
                    (m for m in members if Path(m.name).name in ("antigravity", "agy")),
                    max(members, key=lambda m: m.size, default=None),
                )
                if target_member is not None:
                    src_f = tf.extractfile(target_member)
                    if src_f is not None:
                        with open(dest_bin, "wb") as dst_f:
                            shutil.copyfileobj(src_f, dst_f)
                        os.chmod(dest_bin, 0o755)
                        extracted = True
            if not extracted:
                logs.append("Error: executable binary not found in archive.")
                return False, "\n".join(logs)
        try:
            subprocess.run([str(dest_bin), "install"], env=build_env(), timeout=20, check=False)
        except Exception:
            pass
        logs.append(f"Installed: {dest_bin}")
        return True, "\n".join(logs)
    except Exception as exc:
        logs.append(f"Fallback error: {exc}")
        return False, "\n".join(logs)


class BridgeServer:
    def __init__(self, host: str, port: int, token: str, ui_dir: Optional[Path] = None):
        self.host = host
        self.port = port
        self.token = token.strip()
        self.ui_dir = ui_dir
        self.store = StateStore(STATE_FILE)
        self.chat_clients: Set[WebSocketConn] = set()
        self.active_procs: Dict[str, asyncio.subprocess.Process] = {}
        self.pty_sessions: Dict[str, PtySession] = {}
        self.stream_json_supported = True
        self.started_at = now_ms()
        self._auth_pty: Optional[PtySession] = None
        self._auth_url: str = ""
        self._auth_cache: Optional[Dict[str, Any]] = None
        self._auth_cache_at: float = 0.0
        self._auth_lock = asyncio.Lock()

    def _stop_auth_pty(self) -> None:
        if self._auth_pty is not None:
            try:
                self._auth_pty.stop()
            except Exception:
                pass
            self._auth_pty = None
        self._auth_url = ""

    @staticmethod
    def _extract_oauth_url(raw_text: str) -> str:
        # 1. Prefer OSC 8 hyperlink (never wrapped by terminal width)
        m = re.search(r"\x1b\]8;[^;\x07\x1b]*;(https://accounts\.google\.com/[^\x07\x1b\s]+)", raw_text)
        if m:
            url = m.group(1).strip()
            if "state=" in url or "redirect_uri=" in url:
                return url
        # 2. Fallback: strip ANSI and reconstruct wrapped URL
        clean = re.sub(r"\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)", "", raw_text)
        clean = re.sub(r"\x1b\[[0-9;?]*[ -/]*[@-~]", "", clean)
        clean = clean.replace("\r", "\n")
        idx = clean.find("https://accounts.google.com/o/oauth2/")
        if idx == -1:
            return ""
        tail = clean[idx:]
        parts: List[str] = []
        for line in tail.splitlines():
            s = line.strip()
            if not s:
                if parts:
                    break
                continue
            low = s.lower()
            if low.startswith("copy and paste") or low.startswith("click here") or low.startswith("if you aren") or "───" in s:
                break
            if " " in s and not s.startswith("https://"):
                break
            parts.append(s.split(" ")[0])
        url = "".join(parts)
        if "redirect_uri=" in url and "state=" in url:
            return url
        return ""

    @staticmethod
    def _guess_signed_in_account() -> str:
        # Check CLI settings for Gemini API key mode first
        try:
            settings_p = Path.home() / ".gemini" / "antigravity-cli" / "settings.json"
            if settings_p.is_file():
                cfg = json.loads(settings_p.read_text(encoding="utf-8", errors="replace"))
                if cfg.get("modelProvider") == "gemini" and os.environ.get("GEMINI_API_KEY"):
                    return "Gemini API key"
        except Exception:
            pass
        # Best-effort email lookup from local metadata (never fails)
        for cand in (
            Path.home() / ".gemini" / "antigravity-cli" / "jetski_state.pbtxt",
            Path.home() / ".gemini" / "config" / "config.json",
        ):
            try:
                if cand.is_file():
                    txt = cand.read_text(encoding="utf-8", errors="replace")
                    for m in re.findall(r"[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}", txt):
                        low = m.lower()
                        if not low.endswith((".example.com", ".local")) and "noreply" not in low:
                            return m
            except Exception:
                pass
        return ""

    async def _check_auth_status(self, force: bool = False) -> Dict[str, Any]:
        now_t = time.monotonic()
        if not force and self._auth_cache is not None and (now_t - self._auth_cache_at) < 45.0:
            cached = dict(self._auth_cache)
            cached["pending"] = bool(self._auth_pty and self._auth_pty.alive)
            cached["authUrl"] = self._auth_url if cached["pending"] else ""
            return cached

        agy_path = shutil.which(self.store.config.get("agyBin", "agy"), path=build_env().get("PATH"))
        if not agy_path:
            local_agy = Path.home() / ".local" / "bin" / "agy"
            if local_agy.is_file():
                agy_path = str(local_agy)
        if not agy_path:
            res = {"ok": True, "agyFound": False, "signedIn": False, "method": "none", "account": "", "pending": False, "authUrl": "", "error": ""}
            self._auth_cache = res
            self._auth_cache_at = now_t
            return res

        # Fast check for Gemini API key mode
        try:
            settings_p = Path.home() / ".gemini" / "antigravity-cli" / "settings.json"
            if settings_p.is_file():
                cfg = json.loads(settings_p.read_text(encoding="utf-8", errors="replace"))
                if cfg.get("modelProvider") == "gemini" and os.environ.get("GEMINI_API_KEY"):
                    res = {"ok": True, "agyFound": True, "signedIn": True, "method": "api_key", "account": "Gemini API key", "pending": False, "authUrl": "", "error": ""}
                    self._auth_cache = res
                    self._auth_cache_at = now_t
                    return res
        except Exception:
            pass

        rc, out, err = await run_quick_cmd([agy_path, "models"], timeout=16.0)
        combined = (out + "\n" + err).lower()
        needs_login = ("please sign in" in combined) or ("not signed in" in combined) or ("unauthenticated" in combined)
        signed_in = (not needs_login) and (rc == 0 or bool(parse_models_output(out)))
        account = self._guess_signed_in_account() if signed_in else ""
        res = {
            "ok": True,
            "agyFound": True,
            "signedIn": signed_in,
            "method": "google" if signed_in else "none",
            "account": account,
            "pending": bool(self._auth_pty and self._auth_pty.alive),
            "authUrl": self._auth_url if (self._auth_pty and self._auth_pty.alive) else "",
            "error": "" if signed_in else (err or out).strip()[:240],
        }
        self._auth_cache = res
        self._auth_cache_at = time.monotonic()
        return res

    async def _start_google_auth(self, method: str = "google") -> Dict[str, Any]:
        if not HAS_PTY:
            return {"ok": False, "error": "Interactive sign-in requires Termux PTY support."}
        async with self._auth_lock:
            self._stop_auth_pty()
            agy_bin = self._resolve_agy_bin()
            sess = PtySession(term_id="__oauth__", cwd=str(Path.home()), command=[agy_bin], cols=2000, rows=40)
            try:
                sess.start(asyncio.get_running_loop())
            except Exception as exc:
                return {"ok": False, "error": f"Failed to launch Antigravity CLI: {exc}"}
            self._auth_pty = sess

            sent_method = False
            sent_gcp_next = False
            deadline = time.monotonic() + 24.0
            boot_t = time.monotonic()

            while time.monotonic() < deadline and sess.alive:
                raw = sess.get_replay_text()
                clean = strip_ansi(raw)

                if not sent_method and ("Google OAuth" in clean or "Select login method" in clean):
                    sent_method = True
                    await asyncio.sleep(0.25)
                    if method == "gcp":
                        sess.write(b"\x1b[B\r")
                    else:
                        sess.write(b"\r")
                    await asyncio.sleep(0.35)
                    continue

                if method == "gcp" and sent_method and not sent_gcp_next and "Continue with Google Cloud" in clean:
                    sent_gcp_next = True
                    await asyncio.sleep(0.25)
                    sess.write(b"\r")
                    await asyncio.sleep(0.35)
                    continue

                url = self._extract_oauth_url(raw)
                if url:
                    await asyncio.sleep(0.35)
                    url2 = self._extract_oauth_url(sess.get_replay_text()) or url
                    self._auth_url = url2
                    return {
                        "ok": True,
                        "status": "waiting_code",
                        "authUrl": url2,
                        "method": method,
                    }

                # If CLI skipped login completely after 7s, verify if already signed in
                if not sent_method and (time.monotonic() - boot_t) > 7.5 and "not signed in" not in clean.lower():
                    st = await self._check_auth_status(force=True)
                    if st.get("signedIn"):
                        self._stop_auth_pty()
                        return {"ok": True, "alreadySignedIn": True, "signedIn": True, "account": st.get("account", "")}

                await asyncio.sleep(0.25)

            self._stop_auth_pty()
            return {"ok": False, "error": "Timed out preparing Google sign-in link. Please try again."}

    async def _submit_auth_code(self, code: str) -> Dict[str, Any]:
        cleaned_code = "".join(code.strip().split())
        if not cleaned_code:
            return {"ok": False, "error": "Please paste the authorization code."}
        async with self._auth_lock:
            sess = self._auth_pty
            if not sess or not sess.alive:
                return {"ok": False, "error": "Sign-in session expired. Tap Continue with Google again."}

            before_len = len(sess.get_replay_text())
            sess.write((cleaned_code + "\r").encode("utf-8"))

            deadline = time.monotonic() + 24.0
            next_probe = time.monotonic() + 2.2

            while time.monotonic() < deadline:
                raw_now = sess.get_replay_text()
                delta = strip_ansi(raw_now[before_len:]).lower()

                if any(tok in delta for tok in ("invalid_grant", "invalid code", "failed to exchange", "authentication failed", "invalid authorization")):
                    return {"ok": False, "error": "Invalid or expired code. Please try signing in again."}

                if time.monotonic() >= next_probe:
                    st = await self._check_auth_status(force=True)
                    if st.get("signedIn"):
                        self._stop_auth_pty()
                        return {"ok": True, "signedIn": True, "account": st.get("account", "")}
                    next_probe = time.monotonic() + 2.2

                await asyncio.sleep(0.35)

            # One last status verification
            st = await self._check_auth_status(force=True)
            if st.get("signedIn"):
                self._stop_auth_pty()
                return {"ok": True, "signedIn": True, "account": st.get("account", "")}
            return {"ok": False, "error": "Could not verify sign-in. Double-check the code or try again."}

    async def _logout_google_auth(self) -> Dict[str, Any]:
        async with self._auth_lock:
            self._stop_auth_pty()
            if HAS_PTY:
                agy_bin = self._resolve_agy_bin()
                sess = PtySession(term_id="__logout__", cwd=str(Path.home()), command=[agy_bin], cols=120, rows=30)
                try:
                    sess.start(asyncio.get_running_loop())
                    await asyncio.sleep(3.2)
                    sess.write(b"/logout\r")
                    await asyncio.sleep(2.2)
                except Exception:
                    pass
                finally:
                    sess.stop()
            self._auth_cache = None
            self._auth_cache_at = 0.0
            st = await self._check_auth_status(force=True)
            return {"ok": True, "signedIn": bool(st.get("signedIn")), "account": st.get("account", "")}

    def _check_auth(self, headers: Dict[str, str], query: Dict[str, List[str]]) -> bool:
        if not self.token:
            return True
        auth = headers.get("authorization", "")
        if auth.startswith("Bearer ") and auth[7:].strip() == self.token:
            return True
        if headers.get("x-agy-token", "").strip() == self.token:
            return True
        q_tok = (query.get("token") or [""])[0].strip()
        return q_tok == self.token

    async def broadcast_chat(self, payload: Dict[str, Any]) -> None:
        dead = []
        for ws in list(self.chat_clients):
            if ws.closed:
                dead.append(ws)
                continue
            await ws.send_json(payload)
        for ws in dead:
            self.chat_clients.discard(ws)

    def _resolve_agy_bin(self) -> str:
        configured = self.store.config.get("agyBin", "agy").strip() or "agy"
        found = shutil.which(configured, path=build_env().get("PATH"))
        return found or configured

    def _build_contextual_prompt(self, sess: Dict[str, Any], prompt: str) -> str:
        """If no CLI conversationId is tracked yet, prepend brief recent turns so follow-ups keep context."""
        if sess.get("conversationId"):
            return prompt
        prev = sess.get("messages", [])[:-1]  # exclude just-appended user msg
        if not prev:
            return prompt
        recent = prev[-6:]
        lines = ["[Previous conversation context]"]
        for m in recent:
            who = "User" if m.get("role") == "user" else "Assistant"
            snippet = str(m.get("text", "")).strip()
            if len(snippet) > 600:
                snippet = snippet[:600] + "..."
            lines.append(f"{who}: {snippet}")
        lines.append("\n[New message]\n" + prompt)
        return "\n".join(lines)

    async def run_chat_turn(self, session_id: str, prompt: str) -> None:
        sess = self.store.get_session(session_id)
        if not sess:
            return
        proj = self.store.get_project(sess["projectId"])
        cwd = proj["path"] if proj and os.path.isdir(proj["path"]) else str(Path.home())

        if session_id in self.active_procs:
            await self.cancel_chat_turn(session_id)

        user_msg = {
            "id": f"msg-{uuid.uuid4().hex[:8]}",
            "role": "user",
            "text": prompt,
            "createdAt": now_ms(),
        }
        sess["messages"].append(user_msg)
        if sess["title"] in ("New Conversation", "New Chat", "Yeni Sohbet", "") and prompt.strip():
            clean_title = re.sub(r"\s+", " ", prompt.strip())
            sess["title"] = clean_title[:44] + ("…" if len(clean_title) > 44 else "")
        sess["status"] = "running"
        sess["unread"] = False
        sess["updatedAt"] = now_ms()
        self.store.save()

        assistant_id = f"msg-{uuid.uuid4().hex[:8]}"
        start_t = time.monotonic()

        await self.broadcast_chat(
            {
                "type": "turn_start",
                "sessionId": session_id,
                "title": sess["title"],
                "userMessage": user_msg,
                "assistantId": assistant_id,
            }
        )

        cfg = self.store.config
        agy_bin = self._resolve_agy_bin()
        effective_prompt = self._build_contextual_prompt(sess, prompt)
        base_args = [agy_bin, "-p", effective_prompt]
        if sess.get("conversationId"):
            base_args += ["--conversation", sess["conversationId"]]
        if cfg.get("model"):
            base_args += ["--model", cfg["model"]]
        if cfg.get("effort"):
            base_args += ["--effort", cfg["effort"]]

        mode_val = cfg.get("mode", "auto")
        if mode_val == "yolo" or cfg.get("skipPermissions"):
            base_args += ["--dangerously-skip-permissions"]
        elif mode_val in ("plan", "accept-edits"):
            base_args += ["--mode", mode_val]

        if cfg.get("extraFlags"):
            try:
                base_args += shlex.split(cfg["extraFlags"])
            except ValueError:
                pass

        cmd_json = base_args + ["--output-format", "stream-json"]

        text_parts: List[str] = []
        thought_parts: List[str] = []
        tool_calls: List[Dict[str, Any]] = []
        stderr_lines: List[str] = []
        final_result_text = ""

        async def _execute(cmd: List[str]) -> int:
            nonlocal final_result_text
            env = build_env()
            print(f"[agy-bridge] exec: {cmd[:4]} ... (cwd={cwd})", flush=True)
            proc = await asyncio.create_subprocess_exec(
                *cmd,
                cwd=cwd,
                env=env,
                stdin=asyncio.subprocess.DEVNULL,
                stdout=asyncio.subprocess.PIPE,
                stderr=asyncio.subprocess.PIPE,
            )
            self.active_procs[session_id] = proc

            async def _read_stderr():
                assert proc.stderr is not None
                while True:
                    line = await proc.stderr.readline()
                    if not line:
                        break
                    decoded = line.decode("utf-8", errors="replace")
                    if not is_noise_line(decoded):
                        stderr_lines.append(decoded)

            stderr_task = asyncio.create_task(_read_stderr())
            assert proc.stdout is not None
            try:
                while True:
                    raw = await proc.stdout.readline()
                    if not raw:
                        break
                    line = raw.decode("utf-8", errors="replace")
                    ev = extract_stream_event(line)
                    if ev.get("conversationId"):
                        sess["conversationId"] = ev["conversationId"]
                    kind = ev.get("kind")
                    if kind == "delta" and ev.get("text"):
                        text_parts.append(ev["text"])
                        await self.broadcast_chat(
                            {
                                "type": "delta",
                                "sessionId": session_id,
                                "assistantId": assistant_id,
                                "text": ev["text"],
                            }
                        )
                    elif kind == "thought" and ev.get("text"):
                        thought_parts.append(ev["text"])
                        await self.broadcast_chat(
                            {
                                "type": "thought",
                                "sessionId": session_id,
                                "assistantId": assistant_id,
                                "text": ev["text"],
                            }
                        )
                    elif kind == "tool_call":
                        tc = {"name": ev.get("toolName", "tool"), "args": ev.get("toolArgs", {})}
                        tool_calls.append(tc)
                        await self.broadcast_chat(
                            {
                                "type": "tool_call",
                                "sessionId": session_id,
                                "assistantId": assistant_id,
                                "tool": tc,
                            }
                        )
                    elif kind == "result" and ev.get("text"):
                        final_result_text = ev["text"]
                    elif kind == "error" and ev.get("text"):
                        stderr_lines.append(ev["text"] + "\n")
            finally:
                await stderr_task
                rc = await proc.wait()
                self.active_procs.pop(session_id, None)
            return rc

        try:
            if self.stream_json_supported:
                rc = await _execute(cmd_json)
            else:
                rc = await _execute(base_args)
            err_blob = "".join(stderr_lines)

            if not text_parts and not final_result_text:
                if self.stream_json_supported:
                    self.stream_json_supported = False
                    stderr_lines.clear()
                    rc = await _execute(base_args)
                    err_blob = "".join(stderr_lines)
                if not text_parts and not final_result_text:
                    stderr_lines.clear()
                    minimal_cmd = [agy_bin, "-p", effective_prompt]
                    if sess.get("conversationId"):
                        minimal_cmd += ["--conversation", sess["conversationId"]]
                    if cfg.get("model"):
                        minimal_cmd += ["--model", cfg["model"]]
                    rc = await _execute(minimal_cmd)
                    err_blob = "".join(stderr_lines)

            worked_ms = int((time.monotonic() - start_t) * 1000)
            full_text = "".join(text_parts).strip() or final_result_text.strip()
            if not full_text:
                if err_blob.strip():
                    full_text = f"CLI Error (exit {rc}):\n```\n{err_blob.strip()}\n```"
                elif rc != 0:
                    full_text = f"`agy` exited with code {rc}."
                else:
                    full_text = "(Empty response)"

            git_sum = await get_git_summary(cwd)
            diff_badge = None
            if git_sum.get("isRepo") and git_sum.get("filesChanged", 0) > 0:
                diff_badge = {
                    "filesChanged": git_sum["filesChanged"],
                    "insertions": git_sum["insertions"],
                    "deletions": git_sum["deletions"],
                }

            assistant_msg = {
                "id": assistant_id,
                "role": "assistant",
                "text": full_text,
                "thoughts": "".join(thought_parts).strip(),
                "toolCalls": tool_calls,
                "workedMs": worked_ms,
                "modelUsed": cfg.get("model") or "",
                "diffSummary": diff_badge,
                "createdAt": now_ms(),
            }
            sess["messages"].append(assistant_msg)
            sess["status"] = "idle"
            sess["updatedAt"] = now_ms()
            self.store.save()

            await self.broadcast_chat(
                {
                    "type": "turn_done",
                    "sessionId": session_id,
                    "title": sess["title"],
                    "message": assistant_msg,
                }
            )
        except Exception as exc:
            worked_ms = int((time.monotonic() - start_t) * 1000)
            assistant_msg = {
                "id": assistant_id,
                "role": "assistant",
                "text": f"Error: `{exc}`",
                "thoughts": "",
                "toolCalls": [],
                "workedMs": worked_ms,
                "modelUsed": cfg.get("model") or "",
                "diffSummary": None,
                "createdAt": now_ms(),
            }
            sess["messages"].append(assistant_msg)
            sess["status"] = "idle"
            sess["updatedAt"] = now_ms()
            self.store.save()
            await self.broadcast_chat(
                {
                    "type": "turn_done",
                    "sessionId": session_id,
                    "title": sess["title"],
                    "message": assistant_msg,
                }
            )

    async def cancel_chat_turn(self, session_id: str) -> bool:
        proc = self.active_procs.get(session_id)
        if not proc:
            return False
        try:
            proc.send_signal(signal.SIGINT)
        except Exception:
            try:
                proc.terminate()
            except Exception:
                pass
        return True

    # -----------------------------------------------------------------------
    # HTTP & WebSocket Connection Handler
    # -----------------------------------------------------------------------

    async def handle_client(self, reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        try:
            request_line = await asyncio.wait_for(reader.readline(), timeout=15)
            if not request_line:
                writer.close()
                return
            parts = request_line.decode("latin-1").strip().split(" ")
            if len(parts) < 2:
                writer.close()
                return
            method, raw_target = parts[0].upper(), parts[1]

            headers: Dict[str, str] = {}
            while True:
                line = await reader.readline()
                if not line or line in (b"\r\n", b"\n"):
                    break
                decoded = line.decode("latin-1").strip()
                if ":" in decoded:
                    k, v = decoded.split(":", 1)
                    headers[k.strip().lower()] = v.strip()

            parsed = urllib.parse.urlparse(raw_target)
            path = parsed.path
            query = urllib.parse.parse_qs(parsed.query)

            if method == "OPTIONS":
                await self._send_http(writer, 204, b"", "text/plain")
                return

            if headers.get("upgrade", "").lower() == "websocket":
                if not self._check_auth(headers, query):
                    await self._send_http(writer, 401, b'{"error":"Unauthorized"}', "application/json")
                    return
                await self._handle_websocket(reader, writer, path, query, headers)
                return

            content_length = int(headers.get("content-length", "0") or "0")
            if content_length > 25 * 1024 * 1024:
                await self._send_json(writer, 413, {"error": "Payload too large (max 25MB)"})
                return
            body = await reader.readexactly(content_length) if content_length > 0 else b""

            if path.startswith("/api/"):
                if path != "/api/health" and not self._check_auth(headers, query):
                    await self._send_json(writer, 401, {"error": "Unauthorized"})
                    return
                await self._handle_api(writer, method, path, query, body)
                return

            await self._handle_static(writer, path)
        except Exception:
            try:
                writer.close()
            except Exception:
                pass

    async def _send_http(
        self,
        writer: asyncio.StreamWriter,
        status: int,
        body: bytes,
        content_type: str = "application/json; charset=utf-8",
    ) -> None:
        reasons = {
            200: "OK",
            201: "Created",
            204: "No Content",
            400: "Bad Request",
            401: "Unauthorized",
            404: "Not Found",
            413: "Payload Too Large",
            500: "Internal Server Error",
        }
        reason = reasons.get(status, "OK")
        resp = (
            f"HTTP/1.1 {status} {reason}\r\n"
            f"Content-Type: {content_type}\r\n"
            f"Content-Length: {len(body)}\r\n"
            "Access-Control-Allow-Origin: *\r\n"
            "Access-Control-Allow-Methods: GET, POST, PATCH, DELETE, OPTIONS\r\n"
            "Access-Control-Allow-Headers: Content-Type, Authorization, X-Agy-Token\r\n"
            "Cache-Control: no-store\r\n"
            "Connection: close\r\n\r\n"
        ).encode("latin-1") + body
        writer.write(resp)
        await writer.drain()
        writer.close()

    async def _send_json(self, writer: asyncio.StreamWriter, status: int, data: Any) -> None:
        body = json.dumps(data, ensure_ascii=False).encode("utf-8")
        await self._send_http(writer, status, body, "application/json; charset=utf-8")

    async def _handle_static(self, writer: asyncio.StreamWriter, path: str) -> None:
        if not self.ui_dir or not self.ui_dir.is_dir():
            await self._send_json(writer, 200, {"name": "AGY Remote Bridge", "version": VERSION, "status": "ok"})
            return
        rel = "index.html" if path in ("", "/") else path.lstrip("/")
        target = (self.ui_dir / rel).resolve()
        if not str(target).startswith(str(self.ui_dir.resolve())) or not target.is_file():
            target = self.ui_dir / "index.html"
        if not target.is_file():
            await self._send_json(writer, 404, {"error": "Not found"})
            return
        mime, _ = mimetypes.guess_type(str(target))
        await self._send_http(writer, 200, target.read_bytes(), mime or "application/octet-stream")

    def _get_cwd_for_project(self, pid: str) -> str:
        proj = self.store.get_project(pid) if pid else (self.store.data["projects"][0] if self.store.data["projects"] else None)
        return proj["path"] if proj and os.path.isdir(proj["path"]) else str(Path.home())

    async def _handle_api(
        self,
        writer: asyncio.StreamWriter,
        method: str,
        path: str,
        query: Dict[str, List[str]],
        body: bytes,
    ) -> None:
        payload: Dict[str, Any] = {}
        if body:
            try:
                payload = json.loads(body.decode("utf-8"))
            except Exception:
                await self._send_json(writer, 400, {"error": "Invalid JSON"})
                return

        if method == "GET" and path == "/api/health":
            agy_path = shutil.which(self.store.config.get("agyBin", "agy"), path=build_env().get("PATH"))
            await self._send_json(
                writer,
                200,
                {
                    "ok": True,
                    "version": VERSION,
                    "ptySupported": HAS_PTY,
                    "activePtys": sum(1 for p in self.pty_sessions.values() if p.alive),
                    "agyFound": bool(agy_path),
                    "agyPath": agy_path or self.store.config.get("agyBin", "agy"),
                    "home": str(Path.home()),
                    "uptimeMs": now_ms() - self.started_at,
                    "authRequired": bool(self.token),
                    "signedIn": self._auth_cache.get("signedIn") if self._auth_cache else None,
                },
            )
            return

        if method == "GET" and path == "/api/auth/status":
            force = (query.get("refresh") or ["0"])[0] == "1"
            st = await self._check_auth_status(force=force)
            await self._send_json(writer, 200, st)
            return

        if method == "POST" and path == "/api/auth/start":
            auth_method = str(payload.get("method", "google")).strip().lower()
            if auth_method not in ("google", "gcp"):
                auth_method = "google"
            res = await self._start_google_auth(method=auth_method)
            await self._send_json(writer, 200 if res.get("ok") else 500, res)
            return

        if method == "POST" and path == "/api/auth/code":
            code = str(payload.get("code", ""))
            res = await self._submit_auth_code(code)
            await self._send_json(writer, 200 if res.get("ok") else 400, res)
            return

        if method == "POST" and path == "/api/auth/cancel":
            self._stop_auth_pty()
            await self._send_json(writer, 200, {"ok": True})
            return

        if method == "POST" and path == "/api/auth/logout":
            res = await self._logout_google_auth()
            await self._send_json(writer, 200, res)
            return

        if method == "GET" and path == "/api/state":
            await self._send_json(
                writer,
                200,
                {
                    "version": VERSION,
                    "config": self.store.config,
                    "projects": self.store.data["projects"],
                    "sessions": self.store.session_summaries(),
                    "automations": self.store.data.get("automations", []),
                },
            )
            return

        if method == "GET" and path == "/api/config":
            await self._send_json(writer, 200, self.store.config)
            return

        if method == "POST" and path == "/api/config":
            for k in ("agyBin", "model", "effort", "mode", "skipPermissions", "extraFlags"):
                if k in payload:
                    self.store.config[k] = payload[k]
            self.store.save()
            await self._send_json(writer, 200, self.store.config)
            return

        if method == "POST" and path == "/api/install-agy":
            bash_bin = shutil.which("bash", path=build_env().get("PATH")) or "/data/data/com.termux/files/usr/bin/bash"
            rc, out, err = await run_quick_cmd(
                [bash_bin, "-lc", "curl -fsSL https://antigravity.google/cli/install.sh | bash"],
                cwd=str(Path.home()),
                timeout=180.0,
            )
            combined = (out + ("\n" + err if err else "")).strip()
            agy_path = shutil.which(self.store.config.get("agyBin", "agy"), path=build_env().get("PATH"))
            if not agy_path:
                local_agy = Path.home() / ".local" / "bin" / "agy"
                if local_agy.is_file():
                    agy_path = str(local_agy)

            # Automatic fallback for android_amd64 (WSA / Chromebook / x86_64 emulators with ARM64 translation)
            if not agy_path and "android_amd64" in combined:
                fb_ok, fb_log = await asyncio.to_thread(_install_agy_arm64_fallback)
                combined = combined + "\n\n" + fb_log
                if fb_ok:
                    local_agy = Path.home() / ".local" / "bin" / "agy"
                    if local_agy.is_file():
                        agy_path = str(local_agy)

            ok = bool(agy_path) or rc == 0
            await self._send_json(
                writer,
                200 if ok else 500,
                {
                    "ok": ok,
                    "agyFound": bool(agy_path),
                    "agyPath": agy_path or "",
                    "output": combined,
                },
            )
            return

        if method == "GET" and path == "/api/models":
            agy_bin = self._resolve_agy_bin()
            rc, out, err = await run_quick_cmd([agy_bin, "models"], timeout=12)
            parsed = parse_models_output(out)
            await self._send_json(writer, 200, {"models": parsed, "raw": out, "error": err if rc != 0 else ""})
            return

        if method == "GET" and path == "/api/plugins":
            agy_bin = self._resolve_agy_bin()
            _, mcp_out, _ = await run_quick_cmd([agy_bin, "mcp", "list"], timeout=12)
            _, plug_out, _ = await run_quick_cmd([agy_bin, "plugin", "list"], timeout=12)
            _, ag_out, _ = await run_quick_cmd([agy_bin, "agents"], timeout=12)
            await self._send_json(writer, 200, {"mcp": mcp_out, "plugins": plug_out, "agents": ag_out})
            return

        if method == "POST" and path == "/api/uploads":
            name = safe_filename(str(payload.get("name", "attachment.png")))
            b64 = str(payload.get("dataBase64", ""))
            if not b64:
                await self._send_json(writer, 400, {"error": "dataBase64 required"})
                return
            if "," in b64:
                b64 = b64.split(",", 1)[1]
            try:
                raw = base64.b64decode(b64)
            except Exception:
                await self._send_json(writer, 400, {"error": "Invalid base64"})
                return
            UPLOADS_DIR.mkdir(parents=True, exist_ok=True)
            dest = UPLOADS_DIR / f"{int(time.time())}_{name}"
            dest.write_bytes(raw)
            await self._send_json(writer, 201, {"path": str(dest), "name": dest.name, "size": len(raw)})
            return

        if method == "GET" and path == "/api/automations":
            await self._send_json(writer, 200, {"automations": self.store.data.get("automations", [])})
            return

        if method == "POST" and path == "/api/automations":
            title = str(payload.get("title", "")).strip()
            prompt = str(payload.get("prompt", "")).strip()
            if not title or not prompt:
                await self._send_json(writer, 400, {"error": "title and prompt required"})
                return
            item = {"id": f"auto-{uuid.uuid4().hex[:8]}", "title": title, "prompt": prompt}
            self.store.data.setdefault("automations", []).append(item)
            self.store.save()
            await self._send_json(writer, 201, item)
            return

        m_auto = re.match(r"^/api/automations/([^/]+)$", path)
        if method == "DELETE" and m_auto:
            aid = m_auto.group(1)
            self.store.data["automations"] = [a for a in self.store.data.get("automations", []) if a["id"] != aid]
            self.store.save()
            await self._send_json(writer, 200, {"deleted": True})
            return

        # Git endpoints
        if method == "GET" and path == "/api/git/status":
            cwd = self._get_cwd_for_project((query.get("projectId") or [""])[0])
            await self._send_json(writer, 200, await get_git_summary(cwd))
            return

        if method == "GET" and path == "/api/git/diff":
            cwd = self._get_cwd_for_project((query.get("projectId") or [""])[0])
            file_arg = (query.get("file") or [""])[0]
            cmd = ["git", "diff", "HEAD"] + (["--", file_arg] if file_arg else [])
            rc, diff_out, _ = await run_quick_cmd(cmd, cwd=cwd, timeout=8)
            if rc != 0 or not diff_out:
                cmd2 = ["git", "diff"] + (["--", file_arg] if file_arg else [])
                _, diff_out, _ = await run_quick_cmd(cmd2, cwd=cwd, timeout=8)
            # If untracked new file, display its content as added lines
            if not diff_out and file_arg:
                fp = (Path(cwd) / file_arg).resolve()
                if fp.is_file() and str(fp).startswith(str(Path(cwd).resolve())):
                    lines = fp.read_bytes()[:65536].decode("utf-8", errors="replace").splitlines()
                    diff_out = f"--- /dev/null\n+++ b/{file_arg}\n@@ -0,0 +1,{len(lines)} @@\n" + "\n".join("+" + l for l in lines)
            await self._send_json(writer, 200, {"diff": diff_out[:120000]})
            return

        if method == "POST" and path == "/api/git/commit":
            cwd = self._get_cwd_for_project(str(payload.get("projectId", "")))
            msg = str(payload.get("message", "")).strip()
            if not msg:
                await self._send_json(writer, 400, {"error": "Commit message is required"})
                return
            await run_quick_cmd(["git", "add", "-A"], cwd=cwd, timeout=10)
            rc, out, err = await run_quick_cmd(["git", "commit", "-m", msg], cwd=cwd, timeout=15)
            await self._send_json(writer, 200 if rc == 0 else 400, {"ok": rc == 0, "output": out or err})
            return

        if method == "POST" and path == "/api/git/push":
            cwd = self._get_cwd_for_project(str(payload.get("projectId", "")))
            rc, out, err = await run_quick_cmd(["git", "push"], cwd=cwd, timeout=30)
            await self._send_json(writer, 200 if rc == 0 else 400, {"ok": rc == 0, "output": out or err})
            return

        if method == "POST" and path == "/api/git/discard":
            cwd = self._get_cwd_for_project(str(payload.get("projectId", "")))
            file_arg = str(payload.get("file", "")).strip()
            if not file_arg:
                await self._send_json(writer, 400, {"error": "file required"})
                return
            rc, out, err = await run_quick_cmd(["git", "checkout", "--", file_arg], cwd=cwd, timeout=10)
            await self._send_json(writer, 200 if rc == 0 else 400, {"ok": rc == 0, "output": out or err})
            return

        # Projects & Sessions
        if method == "GET" and path == "/api/projects":
            await self._send_json(writer, 200, {"projects": self.store.data["projects"]})
            return

        if method == "POST" and path == "/api/projects":
            p_path = str(payload.get("path", "")).strip()
            p_name = payload.get("name")
            if not p_path:
                await self._send_json(writer, 400, {"error": "path is required"})
                return
            proj = self.store.add_project(p_path, p_name)
            await self._send_json(writer, 201, proj)
            return

        m_proj = re.match(r"^/api/projects/([^/]+)$", path)
        if method == "DELETE" and m_proj:
            deleted = self.store.delete_project(m_proj.group(1))
            await self._send_json(writer, 200 if deleted else 400, {"deleted": deleted})
            return

        if method == "GET" and path == "/api/sessions":
            await self._send_json(writer, 200, {"sessions": self.store.session_summaries()})
            return

        if method == "POST" and path == "/api/sessions":
            proj_id = str(payload.get("projectId", ""))
            title = str(payload.get("title", "New Conversation"))
            sess = self.store.create_session(proj_id, title)
            await self._send_json(writer, 201, sess)
            return

        m_sess = re.match(r"^/api/sessions/([^/]+)$", path)
        if m_sess:
            sid = m_sess.group(1)
            if method == "GET":
                sess = self.store.get_session(sid)
                if not sess:
                    await self._send_json(writer, 404, {"error": "Session not found"})
                    return
                await self._send_json(writer, 200, sess)
                return
            if method == "PATCH":
                updated = self.store.update_session(sid, payload)
                if not updated:
                    await self._send_json(writer, 404, {"error": "Session not found"})
                    return
                await self._send_json(writer, 200, updated)
                return
            if method == "DELETE":
                await self.cancel_chat_turn(sid)
                deleted = self.store.delete_session(sid)
                await self._send_json(writer, 200 if deleted else 404, {"deleted": deleted})
                return

        m_chat = re.match(r"^/api/sessions/([^/]+)/chat$", path)
        if method == "POST" and m_chat:
            sid = m_chat.group(1)
            prompt = str(payload.get("prompt", "")).strip()
            if not prompt:
                await self._send_json(writer, 400, {"error": "prompt is required"})
                return
            if not self.store.get_session(sid):
                await self._send_json(writer, 404, {"error": "Session not found"})
                return
            asyncio.create_task(self.run_chat_turn(sid, prompt))
            await self._send_json(writer, 200, {"accepted": True, "sessionId": sid})
            return

        m_cancel = re.match(r"^/api/sessions/([^/]+)/cancel$", path)
        if method == "POST" and m_cancel:
            cancelled = await self.cancel_chat_turn(m_cancel.group(1))
            await self._send_json(writer, 200, {"cancelled": cancelled})
            return

        if method == "GET" and path == "/api/fs/list":
            raw_dir = (query.get("path") or [str(Path.home())])[0]
            include_files = (query.get("includeFiles") or ["0"])[0] == "1"
            target = Path(expand_path(raw_dir))
            if not target.is_dir():
                await self._send_json(writer, 400, {"error": f"Not a directory: {target}"})
                return
            dirs = []
            files = []
            try:
                for entry in sorted(target.iterdir(), key=lambda x: x.name.lower()):
                    if entry.name.startswith(".") and entry.name not in (".github", ".env.example"):
                        continue
                    if entry.is_dir():
                        dirs.append({"name": entry.name, "path": str(entry)})
                    elif include_files and entry.is_file():
                        try:
                            sz = entry.stat().st_size
                        except OSError:
                            sz = 0
                        files.append({"name": entry.name, "path": str(entry), "size": sz})
            except PermissionError:
                pass
            await self._send_json(
                writer,
                200,
                {
                    "path": str(target),
                    "parent": str(target.parent) if target.parent != target else "",
                    "dirs": dirs[:120],
                    "files": files[:180],
                },
            )
            return

        if method == "GET" and path == "/api/fs/read":
            raw_file = (query.get("path") or [""])[0]
            target = Path(expand_path(raw_file))
            if not target.is_file():
                await self._send_json(writer, 404, {"error": "File not found"})
                return
            try:
                raw_bytes = target.read_bytes()[:131072]
                content = raw_bytes.decode("utf-8", errors="replace")
                await self._send_json(writer, 200, {"path": str(target), "name": target.name, "content": content})
            except Exception as exc:
                await self._send_json(writer, 500, {"error": str(exc)})
            return

        await self._send_json(writer, 404, {"error": f"Unknown route: {method} {path}"})

    async def _handle_websocket(
        self,
        reader: asyncio.StreamReader,
        writer: asyncio.StreamWriter,
        path: str,
        query: Dict[str, List[str]],
        headers: Dict[str, str],
    ) -> None:
        ws_key = headers.get("sec-websocket-key", "")
        if not ws_key:
            await self._send_http(writer, 400, b"Missing Sec-WebSocket-Key", "text/plain")
            return
        accept = base64.b64encode(hashlib.sha1((ws_key + WS_GUID).encode("ascii")).digest()).decode("ascii")
        handshake = (
            "HTTP/1.1 101 Switching Protocols\r\n"
            "Upgrade: websocket\r\n"
            "Connection: Upgrade\r\n"
            f"Sec-WebSocket-Accept: {accept}\r\n\r\n"
        ).encode("latin-1")
        writer.write(handshake)
        await writer.drain()

        ws = WebSocketConn(reader, writer)
        if path == "/ws/chat":
            await self._ws_chat_loop(ws)
        elif path == "/ws/terminal":
            await self._ws_terminal_loop(ws, query)
        else:
            await ws.close(1008)

    async def _ws_chat_loop(self, ws: WebSocketConn) -> None:
        self.chat_clients.add(ws)
        try:
            await ws.send_json({"type": "hello", "version": VERSION, "ptySupported": HAS_PTY})
            while True:
                opcode, payload = await ws.recv()
                if opcode != 0x1:
                    continue
                try:
                    msg = json.loads(payload.decode("utf-8"))
                except Exception:
                    continue
                mtype = msg.get("type")
                if mtype == "ping":
                    await ws.send_json({"type": "pong"})
                elif mtype == "chat":
                    sid = str(msg.get("sessionId", ""))
                    prompt = str(msg.get("prompt", "")).strip()
                    if sid and prompt:
                        asyncio.create_task(self.run_chat_turn(sid, prompt))
                elif mtype == "cancel":
                    sid = str(msg.get("sessionId", ""))
                    if sid:
                        await self.cancel_chat_turn(sid)
        except WebSocketClosed:
            pass
        finally:
            self.chat_clients.discard(ws)

    def _get_or_create_pty(
        self,
        term_id: str,
        cwd: str,
        mode: str,
        cols: int,
        rows: int,
        restart: bool = False,
    ) -> PtySession:
        existing = self.pty_sessions.get(term_id)
        if existing and restart:
            existing.stop()
            self.pty_sessions.pop(term_id, None)
            existing = None

        if existing and existing.alive:
            return existing

        agy_bin = self._resolve_agy_bin()
        if mode == "shell":
            shell = os.environ.get("SHELL") or shutil.which("bash") or "/bin/sh"
            cmd = [shell, "-l"]
        elif mode == "agy-continue":
            cmd = [agy_bin, "-c"]
        else:
            cmd = [agy_bin]

        sess = PtySession(term_id=term_id, cwd=cwd, command=cmd, cols=cols, rows=rows)
        sess.start(asyncio.get_running_loop())
        self.pty_sessions[term_id] = sess
        return sess

    async def _ws_terminal_loop(self, ws: WebSocketConn, query: Dict[str, List[str]]) -> None:
        if not HAS_PTY:
            await ws.send_json(
                {
                    "type": "output",
                    "data": "\r\n\x1b[33m[AGY Remote] PTY is only supported on Linux/Termux.\x1b[0m\r\n",
                }
            )
            try:
                while True:
                    await ws.recv()
            except WebSocketClosed:
                return

        term_id = (query.get("id") or ["main"])[0]
        project_id = (query.get("projectId") or [""])[0]
        mode = (query.get("mode") or ["agy"])[0]
        restart = (query.get("restart") or ["0"])[0] == "1"
        cols = int((query.get("cols") or ["90"])[0])
        rows = int((query.get("rows") or ["28"])[0])

        cwd = self._get_cwd_for_project(project_id)

        try:
            pty_sess = self._get_or_create_pty(term_id, cwd, mode, cols, rows, restart=restart)
        except Exception as exc:
            await ws.send_json({"type": "output", "data": f"\r\n\x1b[31m[PTY Error] {exc}\x1b[0m\r\n"})
            await ws.close()
            return

        pty_sess.clients.add(ws)
        try:
            replay = pty_sess.get_replay_text()
            if replay:
                await ws.send_json({"type": "output", "data": replay})
            await ws.send_json({"type": "ready", "termId": term_id, "cwd": pty_sess.cwd, "mode": mode})

            while True:
                opcode, payload = await ws.recv()
                if opcode != 0x1:
                    continue
                try:
                    msg = json.loads(payload.decode("utf-8"))
                except Exception:
                    continue
                mtype = msg.get("type")
                if mtype == "input":
                    data = str(msg.get("data", ""))
                    if data:
                        pty_sess.write(data.encode("utf-8", errors="replace"))
                elif mtype == "resize":
                    c = int(msg.get("cols", 90))
                    r = int(msg.get("rows", 28))
                    pty_sess.resize(c, r)
                elif mtype == "restart":
                    new_mode = str(msg.get("mode", mode))
                    pty_sess.clients.discard(ws)
                    pty_sess = self._get_or_create_pty(term_id, cwd, new_mode, pty_sess.cols, pty_sess.rows, restart=True)
                    pty_sess.clients.add(ws)
                    await ws.send_json({"type": "ready", "termId": term_id, "cwd": pty_sess.cwd, "mode": new_mode})
        except WebSocketClosed:
            pass
        finally:
            pty_sess.clients.discard(ws)


async def run_server(host: str, port: int, token: str, ui_dir: Optional[Path]) -> None:
    bridge = BridgeServer(host=host, port=port, token=token, ui_dir=ui_dir)
    server = await asyncio.start_server(bridge.handle_client, host, port)
    print(f"[agy-bridge] v{VERSION} listening on http://{host}:{port} (PTY={HAS_PTY})", flush=True)
    async with server:
        await server.serve_forever()


def main() -> None:
    parser = argparse.ArgumentParser(description="AGY Remote Termux Bridge Server")
    parser.add_argument("--host", default=os.environ.get("AGY_BRIDGE_HOST", "127.0.0.1"))
    parser.add_argument("--port", type=int, default=int(os.environ.get("AGY_BRIDGE_PORT", "8787")))
    parser.add_argument("--token", default=os.environ.get("AGY_BRIDGE_TOKEN", ""))
    parser.add_argument("--ui-dir", default=os.environ.get("AGY_BRIDGE_UI_DIR", ""))
    args = parser.parse_args()

    ui_dir: Optional[Path] = None
    if args.ui_dir:
        ui_dir = Path(args.ui_dir)
    else:
        sibling_ui = Path(__file__).resolve().parent.parent / "android-app" / "app" / "src" / "main" / "assets" / "ui"
        local_ui = Path(__file__).resolve().parent / "ui"
        if local_ui.is_dir():
            ui_dir = local_ui
        elif sibling_ui.is_dir():
            ui_dir = sibling_ui

    try:
        asyncio.run(run_server(args.host, args.port, args.token, ui_dir))
    except KeyboardInterrupt:
        print("\n[agy-bridge] stopped.", flush=True)


if __name__ == "__main__":
    main()

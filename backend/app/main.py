"""HTTP + WebSocket server. Serves the built React app too, so the whole game is one service on one URL."""

from __future__ import annotations

import asyncio
import contextlib
import json
import os
import random
import secrets
from pathlib import Path
from typing import Any
from urllib.parse import unquote

import httpx
from fastapi import FastAPI, HTTPException, Request, WebSocket, WebSocketDisconnect
from fastapi.responses import FileResponse, JSONResponse, PlainTextResponse, Response
from fastapi.staticfiles import StaticFiles

from .game import AVATARS, DEFAULT_SETTINGS, Conn, GameError, Lobby, Room, now_ms
from .questions import SetError, normalize_set

ROOT = Path(__file__).resolve().parent.parent
SETS_DIR = ROOT / "sets"
STATIC_DIR = Path(os.environ.get("STATIC_DIR", ROOT.parent / "frontend" / "dist"))

# Games are saved here on every change and restored on start, so a restart (or a --reload while developing)
# doesn't end them. Set STATE_FILE to "" to keep games in memory only.
STATE_FILE = os.environ.get("STATE_FILE", str(ROOT / ".state" / "rooms.pickle"))
lobby = Lobby(STATE_FILE or None)


@contextlib.asynccontextmanager
async def lifespan(_app: FastAPI):
    async def janitor():
        while True:
            await asyncio.sleep(600)
            lobby.cleanup()

    restored = lobby.restore()
    if restored:
        print(f"Restored {restored} game(s) from {STATE_FILE}")
    task = asyncio.create_task(janitor())
    yield
    task.cancel()
    lobby.save()


app = FastAPI(title="Trivia", lifespan=lifespan)


# ---------------------------------------------------------------- built-in sets

def load_builtin_sets() -> list[dict]:
    sets = []
    for path in sorted(SETS_DIR.glob("*.json")):
        try:
            raw = json.loads(path.read_text(encoding="utf-8"))
            clean = normalize_set(raw)
        except (OSError, ValueError) as exc:
            print(f"Skipping built-in set {path.name}: {exc}")
            continue
        clean["builtIn"] = True
        clean["order"] = raw.get("order", 100)
        sets.append(clean)
    sets.sort(key=lambda s: (s["order"], s["title"]))
    return sets


@app.get("/api/health")
async def health():
    return {"ok": True, "rooms": len(lobby.rooms)}


@app.get("/api/config")
async def config():
    return {"defaults": DEFAULT_SETTINGS, "avatars": AVATARS, "theme": os.environ.get("TRIVIA_THEME", "auto")}


@app.get("/api/sets")
async def builtin_sets():
    return load_builtin_sets()


# ---------------------------------------------------------------- rooms

@app.post("/api/rooms")
async def create_room(request: Request):
    try:
        body = await request.json()
    except ValueError:
        raise HTTPException(400, "Invalid JSON") from None
    try:
        qset = normalize_set(body.get("set"))
    except SetError as exc:
        raise HTTPException(400, str(exc)) from None
    room = lobby.create(qset, body.get("settings") or {})
    return {"code": room.code, "hostToken": room.host_token}


@app.get("/api/rooms/{code}")
async def room_info(code: str):
    room = lobby.get(code)
    if not room:
        return JSONResponse({"exists": False}, status_code=404)
    joinable = room.phase == "lobby" or room.settings["allowLateJoin"]
    return {"exists": True, "code": room.code, "title": room.title, "phase": room.phase, "joinable": joinable}


@app.get("/api/rooms/{code}/review/{index}")
async def review_question(code: str, index: int, token: str = ""):
    """Host only: look back at a question that's already been played."""
    room = lobby.get(code)
    if not room or not secrets.compare_digest(room.host_token, token):
        raise HTTPException(404, "No such game")
    view = room.review(index)
    if view is None:
        raise HTTPException(404, "That question hasn't been played yet")
    return view


@app.get("/api/rooms/{code}/summary")
async def game_summary(code: str, token: str = ""):
    """Host only: the full results of the game, for the host's history page."""
    room = lobby.get(code)
    if not room or not secrets.compare_digest(room.host_token, token):
        raise HTTPException(404, "No such game")
    return room.summary()


@app.get("/api/rooms/{code}/leaderboard")
async def room_leaderboard(code: str):
    """The standings players can pull up from their phone (the same list the big screen shows)."""
    room = lobby.get(code)
    if not room:
        raise HTTPException(404, "No such game")
    return {"rows": room._leaderboard(200), "playerCount": len(room.players)}


@app.get("/api/rooms/{code}/results.csv")
async def results_csv(code: str, token: str = ""):
    room = lobby.get(code)
    if not room or not secrets.compare_digest(room.host_token, token):
        raise HTTPException(404, "No such game")
    filename = f"trivia-{room.code}-results.csv"
    return Response(
        "﻿" + room.results_csv(),
        media_type="text/csv; charset=utf-8",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


# ---------------------------------------------------------------- Open Trivia DB import

OPENTDB = "https://opentdb.com"


@app.get("/api/opentdb/categories")
async def opentdb_categories():
    async with httpx.AsyncClient(timeout=10) as client:
        try:
            res = await client.get(f"{OPENTDB}/api_category.php")
            res.raise_for_status()
        except httpx.HTTPError as exc:
            raise HTTPException(502, f"Open Trivia DB is not reachable: {exc}") from None
    return res.json().get("trivia_categories", [])


@app.get("/api/opentdb/questions")
async def opentdb_questions(amount: int = 10, category: int = 0, difficulty: str = "", type: str = ""):
    params: dict[str, Any] = {"amount": max(1, min(50, amount)), "encode": "url3986"}
    if category:
        params["category"] = category
    if difficulty in ("easy", "medium", "hard"):
        params["difficulty"] = difficulty
    if type in ("multiple", "boolean"):
        params["type"] = type
    async with httpx.AsyncClient(timeout=10) as client:
        try:
            res = await client.get(f"{OPENTDB}/api.php", params=params)
            res.raise_for_status()
        except httpx.HTTPError as exc:
            raise HTTPException(502, f"Open Trivia DB is not reachable: {exc}") from None
    data = res.json()
    code = data.get("response_code")
    if code == 1:
        raise HTTPException(404, "Open Trivia DB doesn't have that many questions for this filter. Try fewer.")
    if code == 5:
        raise HTTPException(429, "Open Trivia DB is rate limited. Wait 5 seconds and try again.")
    if code != 0:
        raise HTTPException(502, f"Open Trivia DB error {code}")
    out = []
    for item in data.get("results", []):
        prompt = unquote(item["question"])
        correct = unquote(item["correct_answer"])
        category_name = unquote(item.get("category", "")).replace("Entertainment: ", "").replace("Science: ", "")
        q: dict[str, Any] = {
            "id": "otdb-" + secrets.token_hex(4),
            "prompt": prompt,
            "category": category_name,
            "difficulty": unquote(item.get("difficulty", "")),
            "source": "Open Trivia DB (CC BY-SA 4.0)",
        }
        if item.get("type") == "boolean":
            q["type"] = "true_false"
            q["correct"] = [0 if correct == "True" else 1]
        else:
            choices = [unquote(c) for c in item.get("incorrect_answers", [])] + [correct]
            random.shuffle(choices)
            q["type"] = "multiple_choice"
            q["choices"] = choices
            q["correct"] = [choices.index(correct)]
        out.append(q)
    return out


# ---------------------------------------------------------------- WebSocket

async def _sender(conn: Conn, room: Room) -> None:
    try:
        while True:
            message = await conn.queue.get()
            if message is Conn.STATE:
                conn.dirty = False
                message = room.snapshot(conn)
            await conn.ws.send_text(json.dumps(message, ensure_ascii=False, separators=(",", ":")))
    except Exception:  # noqa: BLE001 - socket gone; the receive loop cleans up
        return


def _handle(room: Room, conn: Conn, msg: dict) -> None:
    kind = msg.get("type")
    if kind == "ping":
        conn.send({"type": "pong", "now": now_ms()})
        return
    if conn.role == "player":
        if kind == "join":
            if conn.player:
                raise GameError("You're already in")
            player = room.join(msg.get("name"), msg.get("avatar"))
            conn.player = player
            player.conns += 1
            conn.send({"type": "joined", "token": player.token, "playerId": player.id})
            room.broadcast()
            return
        if not conn.player or conn.player.id not in room.players:
            conn.send({"type": "need_join"})
            return
        if kind == "answer":
            room.answer(conn.player, msg.get("qIndex"), msg.get("value"))
        elif kind == "pick":
            room.pick(msg.get("index"), conn.player)
        elif kind == "profile":
            room.update_player(conn.player, msg.get("name"), msg.get("avatar"))
        return
    if conn.role != "host":
        return
    room.touch()
    # Commands carry the phase/question they were meant for; drop stale ones (e.g. a double-pressed "next").
    if "phase" in msg and msg["phase"] != room.phase:
        return
    if "qIndex" in msg and msg["qIndex"] != room.qi:
        return
    if kind == "start":
        room.start()
    elif kind == "next":
        room.next()
    elif kind == "reveal":
        room.reveal()
    elif kind == "pick":
        room.pick(msg.get("index"), None)
    elif kind == "leaderboard":
        room.show_leaderboard()
    elif kind == "skip":
        room.skip()
    elif kind == "finish":
        room.finish()
    elif kind == "play_again":
        room.play_again()
    elif kind == "timer":
        room.timer(str(msg.get("action")), msg.get("seconds"))
    elif kind == "show_display":
        room.set_show_display(msg.get("show"))
    elif kind == "set_correct":
        room.set_correct(msg.get("indexes"), msg.get("round"))
    elif kind == "adjust":
        room.adjust(msg.get("playerId"), msg.get("delta"))
    elif kind == "override":
        room.override(msg.get("key"), msg.get("correct"), msg.get("round"))
    elif kind == "add_bots":
        room.add_bots(msg.get("count"))
    elif kind == "remove_bots":
        room.remove_bots()
    elif kind == "kick":
        room.kick(str(msg.get("playerId")))
    elif kind == "settings":
        room.update_settings(msg.get("settings"))
    elif kind == "advance":
        room.pause_advance(msg.get("paused"))
    elif kind == "recap":
        room.set_recap(msg.get("index"))
    elif kind == "score_chart":
        room.set_score_chart(msg.get("show"))
    elif kind == "hover":
        room.set_hover(msg.get("index"))


@app.websocket("/ws/{code}")
async def websocket_endpoint(ws: WebSocket, code: str):
    await ws.accept()
    room = lobby.get(code)
    if not room:
        await ws.send_json({"type": "error", "code": "no_room", "message": "That game doesn't exist (or has ended)."})
        await ws.close()
        return
    try:
        hello = json.loads(await asyncio.wait_for(ws.receive_text(), 15))
    except (asyncio.TimeoutError, ValueError, WebSocketDisconnect):
        await ws.close()
        return
    role = hello.get("role")
    if role not in ("host", "display", "player"):
        await ws.close()
        return
    if role == "host" and not secrets.compare_digest(room.host_token, str(hello.get("token") or "")):
        await ws.send_json({"type": "error", "code": "bad_token", "message": "This browser isn't the host of that game."})
        await ws.close()
        return

    conn = Conn(ws, role)
    if role == "player":
        player = room.player_by_token(hello.get("token"))
        if player:
            conn.player = player
            conn.send({"type": "joined", "token": player.token, "playerId": player.id})
        else:
            conn.send({"type": "need_join", "title": room.title})
    room.attach(conn)
    conn.mark_dirty()
    sender = asyncio.create_task(_sender(conn, room))
    try:
        while True:
            text = await ws.receive_text()
            try:
                msg = json.loads(text)
                if not isinstance(msg, dict):
                    continue
                _handle(room, conn, msg)
            except GameError as exc:
                conn.send({"type": "error", "action": msg.get("type"), "message": str(exc)})
            except ValueError:
                continue
    except WebSocketDisconnect:
        pass
    except RuntimeError:
        pass
    finally:
        room.detach(conn)
        sender.cancel()


# ---------------------------------------------------------------- static frontend

if (STATIC_DIR / "assets").is_dir():
    app.mount("/assets", StaticFiles(directory=STATIC_DIR / "assets"), name="assets")


@app.get("/{path:path}", include_in_schema=False)
async def spa(path: str):
    if path.startswith(("api/", "ws/")):
        raise HTTPException(404)
    file = (STATIC_DIR / path).resolve()
    if path and file.is_file() and STATIC_DIR.resolve() in file.parents:
        return FileResponse(file)
    index = STATIC_DIR / "index.html"
    if index.is_file():
        return FileResponse(index, headers={"Cache-Control": "no-cache"})
    return PlainTextResponse("Frontend not built. Run `npm run build` in frontend/.", status_code=503)

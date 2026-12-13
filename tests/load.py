"""Load test: N simulated phones join a game and answer a few questions over real WebSockets.

Usage: python tests/load.py [base_url] [players]   (server must be running)
"""

import asyncio
import json
import random
import sys
import time
import urllib.request

import websockets

BASE = next((a for a in sys.argv[1:] if a.startswith("http")), "http://127.0.0.1:8765")
N = int(next((a for a in sys.argv[1:] if a.isdigit()), "150"))
WS = BASE.replace("http", "ws", 1)

SET = {
    "title": "Load test",
    "questions": [
        {"type": "multiple_choice", "prompt": f"Q{i}", "choices": ["a", "b", "c", "d"], "correct": [i % 4]}
        for i in range(3)
    ] + [{"type": "free_text", "prompt": "Fe?", "accepted": ["iron"]}],
}


def post(path, body):
    req = urllib.request.Request(BASE + path, json.dumps(body).encode(), {"Content-Type": "application/json"})
    return json.load(urllib.request.urlopen(req))


async def player(code, i, stats):
    async with websockets.connect(f"{WS}/ws/{code}", max_size=2**22) as ws:
        await ws.send(json.dumps({"role": "player"}))
        await ws.send(json.dumps({"type": "join", "name": f"Player {i}", "avatar": None}))
        answered = set()
        async for raw in ws:
            msg = json.loads(raw)
            stats["msgs"] += 1
            stats["bytes"] += len(raw)
            if msg["type"] != "state":
                continue
            if msg["phase"] == "question" and msg["qIndex"] not in answered and "me" in msg:
                answered.add(msg["qIndex"])
                await asyncio.sleep(random.uniform(0.2, 2.5))
                q = msg["question"]
                value = random.randrange(len(q["choices"])) if q.get("choices") else random.choice(["iron", "Iron!", "irn", "lead"])
                await ws.send(json.dumps({"type": "answer", "qIndex": msg["qIndex"], "value": value}))
            if msg["phase"] == "final":
                stats["final"] += 1
                stats["scores"].append(msg["me"]["score"])
                return


async def host(code, token, stats):
    async with websockets.connect(f"{WS}/ws/{code}", max_size=2**24) as ws:
        await ws.send(json.dumps({"role": "host", "token": token}))
        state = {}

        async def reader():
            async for raw in ws:
                msg = json.loads(raw)
                if msg["type"] == "state":
                    state.update(msg)

        task = asyncio.create_task(reader())
        while state.get("playerCount", 0) < N:
            await asyncio.sleep(0.1)
        print(f"{N} players joined")
        await ws.send(json.dumps({"type": "start"}))
        for q in range(len(SET["questions"])):
            t0 = time.time()
            while state.get("qIndex") != q or (state.get("phase") == "question" and not state["timer"]["allIn"]):
                await asyncio.sleep(0.05)
            if state["phase"] == "question":  # everyone's in: end now instead of waiting out the 10 s
                await asyncio.sleep(0.5)
                await ws.send(json.dumps({"type": "timer", "action": "end", "phase": "question", "qIndex": q}))
            while state.get("phase") == "question":
                await asyncio.sleep(0.05)
            # timer is cut to 10 s once everyone answers; end it early to keep the test short
            print(f"Q{q + 1}: closed after {time.time() - t0:.1f}s, phase {state['phase']}, answered {state['answeredCount']}/{N}")
            stats["answered"].append(state["answeredCount"])
            await ws.send(json.dumps({"type": "next"}))
            await asyncio.sleep(0.2)
            if state.get("phase") == "leaderboard":
                await ws.send(json.dumps({"type": "next"}))
            await asyncio.sleep(0.2)
        task.cancel()


async def end_early(code, token):
    """Act as a second host connection that ends each question 1 s after everyone is in."""
    async with websockets.connect(f"{WS}/ws/{code}", max_size=2**24) as ws:
        await ws.send(json.dumps({"role": "host", "token": token}))
        async for raw in ws:
            msg = json.loads(raw)
            if msg["type"] == "state" and msg["phase"] == "question" and msg.get("timer", {}).get("allIn"):
                await asyncio.sleep(1)
                await ws.send(json.dumps({"type": "timer", "action": "end"}))
            if msg["type"] == "state" and msg["phase"] == "final":
                return


async def main():
    room = post("/api/rooms", {"set": SET, "settings": {"leaderboardEvery": 2}})
    code, token = room["code"], room["hostToken"]
    stats = {"msgs": 0, "bytes": 0, "final": 0, "scores": [], "answered": []}
    t0 = time.time()
    await asyncio.gather(
        host(code, token, stats),
        *(player(code, i, stats) for i in range(N)),
    )
    dt = time.time() - t0
    print(f"done in {dt:.1f}s: {stats['final']}/{N} players reached the final screen; "
          f"{stats['msgs']} messages ({stats['bytes'] / 1e6:.1f} MB) to players; answered per question {stats['answered']}")
    assert stats["final"] == N and all(a == N for a in stats["answered"])


asyncio.run(main())

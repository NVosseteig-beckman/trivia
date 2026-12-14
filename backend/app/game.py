"""Rooms, players and the game flow.

Everything runs on the asyncio event loop, so game state needs no locks. Clients never get raw state: after any change
the room marks every connection dirty and each connection's sender computes a snapshot for its role (host, display or
player) just before sending, so bursts of changes coalesce into one message and players never see other players'
answers or the correct answer early.
"""

from __future__ import annotations

import asyncio
import csv
import io
import os
import pickle
import random
import secrets
import statistics
import time
from dataclasses import dataclass, field
from typing import Any

from better_profanity import profanity

from .questions import (
    QUESTION_OVERRIDES,
    TYPES,
    build_board,
    deal_board,
    format_number,
    free_text_matches,
    normalize_text,
    parse_answer,
)

# Only block the genuinely nasty stuff: strong swear words and slurs. The library's default list (~1,000 words) flags
# harmless names and answers like "organ", "test3", "hell" or "Dick", which is no fun at a trivia night. Common
# look-alike spellings (sh1t, $hit, ...) are still caught because the library expands each word into variants.
BLOCKED_WORDS = [
    "fuck", "fucker", "fuckers", "fucking", "fucked", "fuckface", "motherfucker", "motherfucking", "fuk", "fck", "stfu",
    "shit", "shitty", "shithead", "bullshit", "horseshit", "dipshit",
    "cunt", "cunts", "twat", "wanker", "wank", "bellend", "knobhead",
    "bitch", "bitches", "asshole", "arsehole", "dickhead", "cocksucker", "jackass",
    "slut", "whore", "porn", "porno", "rape", "rapist", "pedo", "paedo", "pedophile", "nazi",
    "nigger", "nigga", "niggers", "faggot", "fag", "fags", "retard", "retarded", "kike", "spic", "chink", "tranny",
    "wetback", "gook", "raghead", "towelhead",
]
profanity.load_censor_words(custom_words=BLOCKED_WORDS)

CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ"
# Avatar groups, shown as tabs on the phone (the app puts Holiday first while the winter theme is on).
AVATAR_GROUPS = [
    {"id": "holiday", "label": "Holiday", "avatars": [
        "🎄", "⛄", "🦌", "🎅", "🤶", "🎁", "🔔", "🕯️", "❄️", "🧣", "🧤", "🧦",
        "🍪", "🍬", "🍭", "🍫", "☕", "🌟", "🛷", "⛸️", "🎿", "🏂", "🎀", "🥶",
    ]},
    {"id": "science", "label": "Science", "avatars": [
        "🧪", "🔬", "🧬", "⚛️", "🧲", "🔭", "🧠", "💡", "⚙️", "🛰️", "🦠", "🚀", "🪐", "🤖", "🌋", "🔋",
    ]},
    {"id": "animals", "label": "Animals", "avatars": [
        "🦉", "🐙", "🦊", "🐢", "🦄", "🐝", "🐧", "🦖", "🐼", "🐨", "🦁", "🐸", "🦋", "🐳", "🐬", "🦒",
    ]},
    {"id": "fun", "label": "Fun", "avatars": [
        "🍕", "🎲", "🎸", "🧩", "🌈", "🔥", "🌵", "🍩", "🎨", "🎮", "⚽", "🎯", "🍦", "🌮", "🎳", "🎧",
    ]},
]
AVATARS = list(dict.fromkeys(a for g in AVATAR_GROUPS for a in g["avatars"]))
NAME_MAX = 20
BOT_NAMES = [
    "Marie Curiebot", "Isaac Newbot", "Ada Bytelace", "Nikola Teslabot", "Alan Turingbot", "Grace Hopbot",
    "Rosalind Botlin", "Botzmann", "Niels Bot", "Robo Feynman", "Carl Saganbot", "Lise Meitbot", "Max Planckbot",
    "Bot Pasteur", "Johannes Keplbot", "Ohmbot", "Faradroid", "Darwinbot", "Mendelbot", "Hypatibot",
]

DEFAULT_SETTINGS: dict[str, Any] = {
    "timeLimit": 20,               # seconds per question
    "points": 1000,                # points for a correct answer
    "speedBonus": True,            # faster correct answers score more (50% to 100%)
    "allowAnswerChange": True,     # players may change their answer until time is up
    "shuffleChoices": False,       # shuffle multiple choice options
    "closestWins": False,          # numeric: the closest guess also counts as correct (even outside the tolerance)
    "showResponsesOnDisplay": False,  # live response breakdown on the projector during questions
    "showJoinOnDisplay": False,    # keep the join QR code and game code on the projector during the game
    "autoReveal": True,            # reveal the answer as soon as time is up
    "allAnsweredSeconds": 0,       # when everyone has answered, cut the timer to this (-1 off, 0 end now)
    "leaderboardEvery": 10,        # leaderboard after every N questions (0 = only at the end)
    "showQuestionOnPhones": True,  # show the question text on phones too
    "allowLateJoin": True,         # players may join after the game has started
    "maxPlayers": 250,
    "boardPicker": "host",         # board format: who picks the next tile ("host" or "player" = fastest correct)
    "wrongPenalty": False,         # wrong answers lose the question's points
    "autoAdvanceSeconds": 7,       # board format: back to the board this long after the reveal (0 = off)
    "holidayTheme": True,          # seasonal look on every screen while the server's season is on (TRIVIA_THEME)
    "snowfall": True,              # falling snowflakes as part of the seasonal look
}

_CHOICE_RULES: dict[str, tuple] = {
    "boardPicker": ("host", "player"),
}

_SETTING_RULES: dict[str, tuple] = {
    "timeLimit": (int, 5, 600),
    "points": (int, 0, 100000),
    "allAnsweredSeconds": (int, -1, 120),
    "leaderboardEvery": (int, 0, 100),
    "maxPlayers": (int, 1, 1000),
    "autoAdvanceSeconds": (int, 0, 120),
}


class GameError(Exception):
    """An action that is not allowed right now; the message is shown to the user."""


def now_ms() -> int:
    return int(time.time() * 1000)


def clean_settings(raw: Any, base: dict | None = None) -> dict:
    out = dict(base or DEFAULT_SETTINGS)
    if not isinstance(raw, dict):
        return out
    for key, value in raw.items():
        if key not in DEFAULT_SETTINGS or value is None:
            continue
        rule = _SETTING_RULES.get(key)
        if key in _CHOICE_RULES:
            if value in _CHOICE_RULES[key]:
                out[key] = value
        elif rule:
            try:
                number = int(float(value))
            except (TypeError, ValueError):
                continue
            out[key] = max(rule[1], min(rule[2], number))
        else:
            out[key] = bool(value)
    return out


def clean_name(raw: Any) -> str:
    name = " ".join(str(raw or "").split())[:NAME_MAX].strip()
    if not name:
        raise GameError("Enter a name so we know who's winning")
    if profanity.contains_profanity(name):
        raise GameError("Let's keep it workplace-friendly. Try another name!")
    return name


@dataclass
class Answer:
    value: Any
    remaining: int  # ms left on the clock when answered (for the speed bonus)
    at: int


@dataclass
class Round:
    index: int
    question: dict  # prepared copy (choices possibly shuffled)
    settings: dict
    total: int  # ms on the clock at the start
    answers: dict[str, Answer] = field(default_factory=dict)
    results: dict[str, dict] = field(default_factory=dict)
    overrides: dict[str, bool] = field(default_factory=dict)  # free text: normalized answer -> correct
    correct_override: list[int] | None = None  # choice questions: host-chosen correct choices after closing
    graded: bool = False
    fastest: str | None = None   # board games: the fastest correct player, who picks the next tile
    skipped: bool = False
    all_in: bool = False
    show_display: bool = False


@dataclass
class Player:
    id: str
    token: str
    name: str
    avatar: str
    joined: int
    conns: int = 0
    score: int = 0
    streak: int = 0
    bot: bool = False  # simulated player for testing: always "connected", answers at random

    @property
    def connected(self) -> bool:
        return self.bot or self.conns > 0


class Conn:
    """One WebSocket. Messages go through a queue drained by a single sender task, so sends never interleave."""

    STATE = object()

    def __init__(self, ws, role: str):
        self.ws = ws
        self.role = role
        self.player: Player | None = None
        self.queue: asyncio.Queue = asyncio.Queue()
        self.dirty = False

    def send(self, message: dict) -> None:
        self.queue.put_nowait(message)

    def mark_dirty(self) -> None:
        if not self.dirty:
            self.dirty = True
            self.queue.put_nowait(Conn.STATE)


class Room:
    def __init__(self, code: str, qset: dict, settings: dict):
        self.code = code
        self.host_token = secrets.token_urlsafe(18)
        self.created = now_ms()
        self.started_at: int | None = None  # when the current game left the lobby (for the results history)
        self.game_no = 1  # bumps on "play again", so each run is its own history entry
        self.last_activity = self.created
        # A pool board deals a fresh random board from its pool every game (and again on "play again").
        self.pool_source: dict | None = qset if qset.get("pool") else None
        qset = deal_board(qset)
        self.title = qset["title"]
        self.set_id = qset.get("id", "custom")
        self.questions: list[dict] = qset["questions"]
        self.format = qset.get("format", "sequence")
        self.board = build_board(self.questions) if self.format == "board" else []
        self.picker_id: str | None = None
        self.settings = clean_settings(settings)
        self.players: dict[str, Player] = {}
        self.conns: set[Conn] = set()
        self.phase = "lobby"  # lobby | question | locked | reveal | leaderboard | final
        self.qi = -1
        self.rounds: dict[int, Round] = {}
        self.prev_ranks: dict[str, int] = {}
        self.adjustments: dict[str, int] = {}  # host bonus/penalty points per player
        self.deadline = 0
        self.paused_remaining: int | None = None
        self._timer_gen = 0
        self._wake = asyncio.Event()
        self._flush_handle: asyncio.TimerHandle | None = None
        self.on_change = None  # set by the Lobby to save state to disk
        # Board format: after the reveal (and leaderboard) the game heads back to the board on its own.
        self.advance_at: int | None = None     # wall-clock deadline while counting down
        self.advance_left: int | None = None   # ms left while the host has it paused
        self.advance_total = 0
        self._advance_key: tuple | None = None  # (phase, qi) the countdown belongs to
        self._adv_gen = 0
        self.hover: int | None = None  # board tile the host is pointing at (shown on the big screen)
        self.recap: int | None = None  # a past question the host is showing everyone again
        self.score_chart = False       # final results: the host is showing the scores-over-time chart on the big screen

    # ------------------------------------------------------------ save / restore (survives server restarts)

    _TRANSIENT = ("conns", "_wake", "_flush_handle", "on_change")

    def __getstate__(self) -> dict:
        return {k: v for k, v in self.__dict__.items() if k not in self._TRANSIENT}

    def __setstate__(self, state: dict) -> None:
        self.__dict__.update(state)
        self.conns = set()
        self._wake = asyncio.Event()
        self._flush_handle = None
        self.on_change = None
        self.settings = clean_settings(self.settings)  # picks up settings added since the save
        self.__dict__.setdefault("adjustments", {})
        for key, value in (("advance_at", None), ("advance_left", None), ("advance_total", 0), ("_advance_key", None),
                           ("_adv_gen", 0), ("hover", None), ("pool_source", None),
                           ("recap", None), ("started_at", None), ("game_no", 1), ("score_chart", False)):
            self.__dict__.setdefault(key, value)
        for p in self.players.values():
            p.conns = 0

    def resume(self) -> None:
        """Restart the clock and the bots after a restore (needs the running event loop)."""
        loop = asyncio.get_running_loop()
        self._timer_gen += 1
        if self.phase == "question" and self.current:
            loop.create_task(self._run_timer(self._timer_gen))
            for p in self.players.values():
                if p.bot and p.id not in self.current.answers:
                    self._schedule_bot(p)
        elif self.phase == "board":
            picker = self.players.get(self.picker_id or "")
            if self.settings["boardPicker"] == "player" and picker and picker.bot:
                loop.create_task(self._bot_pick(self._timer_gen))
        if self.advance_at is not None and self._advance_live():
            self._adv_gen += 1
            loop.create_task(self._run_advance(self._adv_gen))

    # ------------------------------------------------------------ plumbing

    def touch(self) -> None:
        self.last_activity = now_ms()

    def broadcast(self) -> None:
        """Schedule a state push to every connection (coalesced over ~60 ms)."""
        if self._flush_handle is None:
            loop = asyncio.get_running_loop()
            self._flush_handle = loop.call_later(0.06, self._flush)

    def broadcast_now(self) -> None:
        if self._flush_handle:
            self._flush_handle.cancel()
        self._flush()

    def _flush(self) -> None:
        self._flush_handle = None
        for conn in list(self.conns):
            conn.mark_dirty()
        if self.on_change:
            self.on_change()

    def attach(self, conn: Conn) -> None:
        self.conns.add(conn)
        if conn.player:
            conn.player.conns += 1
        self.touch()
        self.broadcast()

    def detach(self, conn: Conn) -> None:
        if conn not in self.conns:
            return
        self.conns.discard(conn)
        if conn.player and conn.player.id in self.players:
            conn.player.conns = max(0, conn.player.conns - 1)
            if self.phase == "question":
                self._check_all_in()
        self.broadcast()

    # ------------------------------------------------------------ players

    def join(self, name: Any, avatar: Any) -> Player:
        if self.phase != "lobby" and not self.settings["allowLateJoin"]:
            raise GameError("This game has already started")
        if len(self.players) >= self.settings["maxPlayers"]:
            raise GameError("This game is full")
        name = clean_name(name)
        self._check_name_free(name, None)
        if avatar not in AVATARS:
            avatar = random.choice(AVATARS)
        player = Player(secrets.token_hex(6), secrets.token_urlsafe(18), name, avatar, now_ms())
        self.players[player.id] = player
        self.touch()
        self.broadcast()
        return player

    def _check_name_free(self, name: str, me: Player | None) -> None:
        key = name.casefold()
        if any(p.name.casefold() == key and p is not me for p in self.players.values()):
            raise GameError("Someone already has that name. Add an initial?")

    def update_player(self, player: Player, name: Any = None, avatar: Any = None) -> None:
        if name is not None:
            clean = clean_name(name)
            self._check_name_free(clean, player)
            player.name = clean
        if avatar is not None and avatar in AVATARS:
            player.avatar = avatar
        self.broadcast()

    def player_by_token(self, token: Any) -> Player | None:
        if not token:
            return None
        return next((p for p in self.players.values() if secrets.compare_digest(p.token, str(token))), None)

    def kick(self, player_id: str) -> None:
        player = self.players.pop(player_id, None)
        self.adjustments.pop(player_id, None)
        if not player:
            return
        for rnd in self.rounds.values():
            rnd.answers.pop(player_id, None)
            rnd.results.pop(player_id, None)
        for conn in list(self.conns):
            if conn.player is player:
                conn.send({"type": "kicked"})
                conn.player = None
        self._recompute_scores()
        if self.phase == "question":
            self._check_all_in()
        self.broadcast()

    # ------------------------------------------------------------ simulated players (testing)

    def add_bots(self, count: Any) -> None:
        try:
            count = max(1, min(50, int(count)))
        except (TypeError, ValueError):
            count = 1
        used = {p.name.casefold() for p in self.players.values()}
        pool = [n for n in BOT_NAMES if n.casefold() not in used]
        for _ in range(count):
            if len(self.players) >= self.settings["maxPlayers"]:
                break
            name = pool.pop(0) if pool else ""
            while not name or name.casefold() in used:
                name = f"Bot {secrets.token_hex(2).upper()}"
            used.add(name.casefold())
            bot = Player(secrets.token_hex(6), secrets.token_urlsafe(18), name, "🤖", now_ms(), bot=True)
            self.players[bot.id] = bot
            if self.phase == "question":
                self._schedule_bot(bot)
        self.touch()
        self.broadcast()

    def remove_bots(self) -> None:
        for pid in [p.id for p in self.players.values() if p.bot]:
            self.kick(pid)

    def _schedule_bot(self, bot: Player) -> None:
        asyncio.get_running_loop().create_task(self._bot_answer(bot, self.qi, self._timer_gen))

    async def _bot_answer(self, bot: Player, index: int, gen: int) -> None:
        rnd = self.current
        if rnd is None:
            return
        await asyncio.sleep(random.uniform(0.12, 0.7) * rnd.total / 1000)
        if self.phase != "question" or self.qi != index or self._timer_gen != gen or bot.id not in self.players:
            return
        try:
            self.answer(bot, index, self._bot_guess(rnd.question))
        except GameError:
            pass

    @staticmethod
    def _bot_guess(q: dict) -> Any:
        if "choices" in q:
            if q.get("correct") and random.random() < 0.35:
                return random.choice(q["correct"])
            return random.randrange(len(q["choices"]))
        if q["type"] == "free_text":
            if random.random() < 0.4:
                return q["accepted"][0]
            return random.choice(["No idea", "Banana", "42", "Einstein", "Pass", "Mitochondria", "Iron", "Blue"])
        if q["type"] == "numeric":
            answer = q["answer"]
            if answer == int(answer) and 1000 <= answer <= 2100:  # a year
                return int(answer) + random.randint(-40, 40)
            guess = answer * random.uniform(0.5, 1.5)
            return round(guess) if answer == int(answer) else round(guess, 3)
        return None

    async def _bot_pick(self, gen: int) -> None:
        await asyncio.sleep(2.5)
        picker = self.players.get(self.picker_id or "")
        if self.phase == "board" and self._timer_gen == gen and picker and picker.bot:
            tiles = self._remaining_tiles()
            if tiles:
                self._start_question(random.choice(tiles))

    def active_players(self) -> list[Player]:
        return [p for p in self.players.values() if p.connected]

    # ------------------------------------------------------------ settings & questions

    def question_settings(self, q: dict) -> dict:
        eff = dict(self.settings)
        for key, value in (q.get("settings") or {}).items():
            if key in QUESTION_OVERRIDES:
                eff[key] = value
        return eff

    def update_settings(self, raw: Any) -> None:
        self.settings = clean_settings(raw, self.settings)
        self.broadcast()

    @property
    def current(self) -> Round | None:
        return self.rounds.get(self.qi)

    # ------------------------------------------------------------ timer

    def remaining_ms(self) -> int:
        if self.paused_remaining is not None:
            return self.paused_remaining
        return max(0, self.deadline - now_ms())

    def _set_remaining(self, ms: int) -> None:
        ms = max(0, int(ms))
        if self.paused_remaining is not None:
            self.paused_remaining = ms
        else:
            self.deadline = now_ms() + ms
        self._wake.set()
        if ms == 0 and self.phase == "question":
            self.close_question()

    def timer(self, action: str, seconds: Any = None) -> None:
        if self.phase != "question":
            raise GameError("No question is running")
        try:
            secs = float(seconds or 0)
        except (TypeError, ValueError):
            secs = 0
        if action == "add":
            self._set_remaining(self.remaining_ms() + secs * 1000)
        elif action == "set":
            self._set_remaining(secs * 1000)
        elif action == "pause" and self.paused_remaining is None:
            self.paused_remaining = self.remaining_ms()
        elif action == "resume" and self.paused_remaining is not None:
            self.deadline = now_ms() + self.paused_remaining
            self.paused_remaining = None
        elif action == "end":
            self.close_question()
        self._wake.set()
        self.broadcast_now()

    async def _run_timer(self, gen: int) -> None:
        while self._timer_gen == gen and self.phase == "question":
            self._wake.clear()
            if self.paused_remaining is not None:
                await self._wake.wait()
                continue
            remaining = self.deadline - now_ms()
            if remaining <= 0:
                self.close_question()
                return
            try:
                await asyncio.wait_for(self._wake.wait(), remaining / 1000)
            except asyncio.TimeoutError:
                pass

    # ------------------------------------------------------------ flow

    def start(self) -> None:
        if self.phase != "lobby":
            raise GameError("The game has already started")
        self.started_at = now_ms()
        if self.format == "board":
            active = self.active_players() or list(self.players.values())
            self.picker_id = random.choice(active).id if active else None
            self._to_board()
        else:
            self._start_question(0)

    # ------------------------------------------------------------ auto-advance (board format)

    def _advance_live(self) -> bool:
        return self._advance_key == (self.phase, self.qi)

    def _cancel_advance(self) -> None:
        self._adv_gen += 1
        self.advance_at = self.advance_left = None
        self._advance_key = None

    def _schedule_advance(self) -> None:
        """Count down to the next step after a reveal/leaderboard on the board, unless it's switched off."""
        self._cancel_advance()
        seconds = self.settings["autoAdvanceSeconds"]
        if self.format != "board" or seconds <= 0 or self.phase not in ("reveal", "leaderboard") or not self._has_more():
            return
        self.advance_total = seconds * 1000
        self._advance_key = (self.phase, self.qi)
        self._start_advance(self.advance_total)

    def _start_advance(self, ms: int) -> None:
        self._adv_gen += 1
        self.advance_left = None
        self.advance_at = now_ms() + ms
        asyncio.get_running_loop().create_task(self._run_advance(self._adv_gen))

    async def _run_advance(self, gen: int) -> None:
        while self._adv_gen == gen and self.advance_at is not None:
            wait = self.advance_at - now_ms()
            if wait <= 0:
                break
            await asyncio.sleep(wait / 1000)
        if self._adv_gen != gen or self.advance_at is None or not self._advance_live():
            return
        self._cancel_advance()
        try:
            self.next()
        except GameError:
            pass

    def pause_advance(self, paused: Any) -> None:
        if not self._advance_live():
            return
        if paused and self.advance_at is not None:
            self._adv_gen += 1
            self.advance_left = max(0, self.advance_at - now_ms())
            self.advance_at = None
        elif not paused and self.advance_left is not None:
            self._start_advance(max(1500, self.advance_left))
        self.broadcast_now()

    def _advance_view(self) -> dict | None:
        if not self._advance_live() or (self.advance_at is None and self.advance_left is None):
            return None
        return {"deadline": self.advance_at, "paused": self.advance_at is None,
                "remaining": self.advance_left if self.advance_at is None else max(0, self.advance_at - now_ms()),
                "total": self.advance_total}

    def set_recap(self, index: Any) -> None:
        """Show (or stop showing) a finished question on the big screen and phones: the answer, the results and,
        on each phone, what that player answered."""
        if index is None:
            self.recap = None
        else:
            rnd = self.rounds.get(index) if isinstance(index, int) else None
            if rnd is None or not rnd.graded or (self.phase == "question" and index == self.qi):
                raise GameError("You can show a question once it's finished")
            self.recap = index
        self.broadcast_now()

    def set_score_chart(self, show: Any) -> None:
        """Final results: swap the podium on the big screen for the scores-over-time chart (or back)."""
        if self.phase != "final":
            raise GameError("The score chart is shown once the game is over")
        self.score_chart = bool(show)
        self.broadcast_now()

    def score_history(self) -> dict:
        """Everyone's running total after each question, in the order played (host adjustments land on the last
        point, so the chart ends on the final scores)."""
        steps = [r for r in self.rounds.values() if r.graded]
        labels = [(f"{r.question.get('category', '')} {r.settings['points']}".strip() if self.format == "board"
                   else f"Q{r.index + 1}") for r in steps]
        ranks = self.ranks()
        series = []
        for p in sorted(self.players.values(), key=lambda p: (ranks[p.id], p.joined)):
            total, points = 0, [0]
            for r in steps:
                total += r.results.get(p.id, {}).get("points", 0)
                points.append(total)
            points[-1] += self.adjustments.get(p.id, 0)
            series.append({"id": p.id, "name": p.name, "avatar": p.avatar, "bot": p.bot, "rank": ranks[p.id], "points": points})
        return {"labels": labels, "series": series}

    def _recap_round(self) -> Round | None:
        rnd = self.rounds.get(self.recap) if self.recap is not None else None
        return rnd if rnd is not None and rnd.graded else None

    def set_hover(self, index: Any) -> None:
        """The host pointing at a board tile; the big screen highlights it for the room."""
        value = index if isinstance(index, int) and self.phase == "board" and index in self._remaining_tiles() else None
        if value != self.hover:
            self.hover = value
            self.broadcast()

    def _to_board(self) -> None:
        self._cancel_advance()
        self.hover = None
        self.phase = "board"
        self._timer_gen += 1
        picker = self.players.get(self.picker_id or "")
        if self.settings["boardPicker"] == "player" and picker and picker.bot:
            asyncio.get_running_loop().create_task(self._bot_pick(self._timer_gen))
        self.touch()
        self.broadcast_now()

    def _remaining_tiles(self) -> list[int]:
        return [i for col in self.board for i in col["tiles"] if i not in self.rounds]

    def pick(self, index: Any, player: Player | None) -> None:
        """Board format: open a tile. The host can always pick; a player only when it's their turn."""
        if self.format != "board" or self.phase != "board":
            raise GameError("It's not time to pick a tile")
        if player is not None and (self.settings["boardPicker"] != "player" or player.id != self.picker_id):
            raise GameError("It's not your turn to pick")
        if not isinstance(index, int) or index not in self._remaining_tiles():
            raise GameError("That tile is already taken")
        self._start_question(index)

    def _start_question(self, index: int) -> None:
        self._cancel_advance()
        self.hover = None
        self.recap = None
        q = dict(self.questions[index])
        eff = self.question_settings(q)
        if eff["shuffleChoices"] and q["type"] in ("multiple_choice", "poll"):
            order = list(range(len(q["choices"])))
            random.shuffle(order)
            q["choices"] = [q["choices"][i] for i in order]
            if "correct" in q:
                q["correct"] = sorted(order.index(c) for c in q["correct"])
        total = eff["timeLimit"] * 1000
        self.qi = index
        self.rounds[index] = Round(index, q, eff, total, show_display=self.settings["showResponsesOnDisplay"])
        self.phase = "question"
        self.paused_remaining = None
        self.deadline = now_ms() + total
        self._timer_gen += 1
        self._wake = asyncio.Event()
        asyncio.get_running_loop().create_task(self._run_timer(self._timer_gen))
        for p in self.players.values():
            if p.bot:
                self._schedule_bot(p)
        self.touch()
        self.broadcast_now()

    def answer(self, player: Player, index: Any, value: Any) -> None:
        rnd = self.current
        if self.phase != "question" or rnd is None or index != self.qi:
            raise GameError("Time's up for that one!")
        if player.id in rnd.answers and not rnd.settings["allowAnswerChange"]:
            raise GameError("Your answer is already locked in")
        try:
            parsed = parse_answer(rnd.question, value)
        except ValueError as exc:
            raise GameError(str(exc)) from None
        first = player.id not in rnd.answers
        rnd.answers[player.id] = Answer(parsed, self.remaining_ms(), now_ms())
        if first:
            self._check_all_in()
        self.touch()
        self.broadcast()

    def _check_all_in(self) -> None:
        rnd = self.current
        if self.phase != "question" or rnd is None or rnd.all_in:
            return
        active = self.active_players()
        if not active or any(p.id not in rnd.answers for p in active):
            return
        rnd.all_in = True
        grace = self.settings["allAnsweredSeconds"]
        if grace < 0:
            return
        if self.remaining_ms() > grace * 1000:
            self._set_remaining(grace * 1000)
        self.broadcast_now()

    def close_question(self) -> None:
        if self.phase != "question":
            return
        self._timer_gen += 1
        self._wake.set()
        rnd = self.current
        self.paused_remaining = None
        self.deadline = now_ms()
        self._grade(rnd)
        self.phase = "reveal" if rnd.settings["autoReveal"] else "locked"
        if self.phase == "reveal":
            self._schedule_advance()
        self.touch()
        self.broadcast_now()

    def reveal(self) -> None:
        if self.phase == "question":
            self.close_question()
        if self.phase == "locked":
            self.phase = "reveal"
            self._schedule_advance()
            self.broadcast_now()

    def _has_more(self) -> bool:
        if self.format == "board":
            return bool(self._remaining_tiles())
        return self.qi + 1 < len(self.questions)

    def _leaderboard_due(self) -> bool:
        every = self.settings["leaderboardEvery"]
        return every > 0 and len(self.rounds) % every == 0

    def next(self) -> None:
        """The host's one big button: advance to whatever comes next."""
        self._cancel_advance()
        if self.phase == "lobby":
            self.start()
        elif self.phase == "question":
            self.close_question()
        elif self.phase == "locked":
            self.reveal()
        elif self.phase == "reveal" and self._leaderboard_due() and self._has_more():
            self.show_leaderboard()
        elif self.phase in ("reveal", "leaderboard") and self.format == "board":
            if self._has_more():
                self._to_board()
            else:
                self.finish()
        elif self.phase == "board":
            raise GameError("Pick a tile on the board")
        elif self.phase in ("reveal", "leaderboard"):
            if self.qi + 1 < len(self.questions):
                self._start_question(self.qi + 1)
            else:
                self.finish()
        self.touch()

    def show_leaderboard(self) -> None:
        if self.phase in ("reveal", "locked"):
            self.phase = "leaderboard"
            self._schedule_advance()
            self.broadcast_now()

    def skip(self) -> None:
        """Throw out the current question (no points) and move on."""
        rnd = self.current
        if rnd is None or self.phase not in ("question", "locked", "reveal"):
            raise GameError("Nothing to skip")
        self._timer_gen += 1
        self._wake.set()
        rnd.skipped = True
        self._grade(rnd)
        if not self._has_more():
            self.finish()
        elif self.format == "board":
            self._to_board()
        else:
            self._start_question(self.qi + 1)

    def finish(self) -> None:
        self._cancel_advance()
        self.recap = None
        self._timer_gen += 1
        self._wake.set()
        if self.phase == "question" and self.current:
            self._grade(self.current)
        self.phase = "final"
        self.touch()
        self.broadcast_now()

    def play_again(self) -> None:
        self._cancel_advance()
        self.recap = None
        self.score_chart = False
        self._timer_gen += 1
        self._wake.set()
        if self.pool_source:
            self.questions = deal_board(self.pool_source)["questions"]
            self.board = build_board(self.questions)
        self.rounds.clear()
        self.game_no += 1
        self.started_at = None
        self.prev_ranks = {}
        self.adjustments = {}
        self.picker_id = None
        self.qi = -1
        self.phase = "lobby"
        self._recompute_scores()
        self.broadcast_now()

    def set_show_display(self, show: Any) -> None:
        rnd = self.current
        if rnd is None:
            raise GameError("No question yet")
        rnd.show_display = bool(show)
        self.broadcast_now()

    # ------------------------------------------------------------ grading

    def _is_correct(self, rnd: Round, value: Any, closest: set[float]) -> bool:
        q = rnd.question
        qtype = q["type"]
        if qtype in ("multiple_choice", "true_false"):
            return value in self._correct(rnd)
        if qtype == "free_text":
            key = normalize_text(value)
            if key in rnd.overrides:
                return rnd.overrides[key]
            return free_text_matches(q, value)
        if qtype == "numeric":
            return abs(value - q["answer"]) <= q["tolerance"] + 1e-9 or value in closest
        return False

    def _closest(self, rnd: Round) -> set[float]:
        q = rnd.question
        if q["type"] != "numeric" or not rnd.settings["closestWins"] or not rnd.answers:
            return set()
        best = min(abs(a.value - q["answer"]) for a in rnd.answers.values())
        return {a.value for a in rnd.answers.values() if abs(a.value - q["answer"]) == best}

    def _grade(self, rnd: Round) -> None:
        if not rnd.graded:
            played_before = any(r.graded and r is not rnd for r in self.rounds.values())
            self.prev_ranks = self.ranks() if played_before else {}
        q = rnd.question
        scored = TYPES[q["type"]]["scored"] and not rnd.skipped
        closest = self._closest(rnd)
        base = rnd.settings["points"]
        results = {}
        for pid, ans in rnd.answers.items():
            correct = scored and self._is_correct(rnd, ans.value, closest)
            points = 0
            if correct:
                if rnd.settings["speedBonus"] and rnd.total > 0:
                    frac = max(0.0, min(1.0, ans.remaining / rnd.total))
                    points = int(round(base * (0.5 + 0.5 * frac) / 10.0) * 10)
                else:
                    points = base
            elif scored and rnd.settings["wrongPenalty"]:
                points = -base
            results[pid] = {"correct": correct, "points": points}
        rnd.results = results
        if self.format == "board" and scored and rnd.index == self.qi:  # regrading an old round doesn't move the turn
            winners = [(rnd.answers[pid].remaining, pid) for pid, r in results.items()
                       if r["correct"] and pid in self.players]
            rnd.fastest = max(winners)[1] if winners else None
            if winners:
                self.picker_id = rnd.fastest
        rnd.graded = True
        self._recompute_scores()

    @staticmethod
    def _correct(rnd: Round) -> list[int]:
        return rnd.correct_override if rnd.correct_override is not None else rnd.question.get("correct", [])

    def _round_for(self, index: Any) -> Round | None:
        """The current round, or a past one when the host is fixing it from the review screen."""
        if index is None:
            return self.current
        return self.rounds.get(index) if isinstance(index, int) else None

    def set_correct(self, indexes: Any, index: Any = None) -> None:
        """Host changes which choices count as correct after the question closed (a bad or ambiguous question),
        e.g. accept B as well as C, or every choice to give everyone who answered their points."""
        rnd = self._round_for(index)
        q = rnd.question if rnd else None
        if rnd is None or not rnd.graded or q["type"] not in ("multiple_choice", "true_false"):
            raise GameError("You can change the right answer once time is up")
        if not isinstance(indexes, list):
            raise GameError("Pick at least one choice")
        chosen = sorted({i for i in indexes if isinstance(i, int) and 0 <= i < len(q["choices"])})
        if not chosen:
            raise GameError("At least one choice has to be correct")
        rnd.correct_override = None if chosen == q["correct"] else chosen
        self._grade(rnd)
        self.broadcast_now()

    def adjust(self, player_id: Any, delta: Any) -> None:
        """Host gives (or takes) points to a player outside the normal scoring."""
        if player_id not in self.players:
            raise GameError("That player isn't in the game")
        try:
            delta = int(float(delta))
        except (TypeError, ValueError):
            raise GameError("Enter a number of points") from None
        if not delta or abs(delta) > 1_000_000:
            raise GameError("Enter a number of points")
        self.adjustments[player_id] = self.adjustments.get(player_id, 0) + delta
        if not self.adjustments[player_id]:
            del self.adjustments[player_id]
        self._recompute_scores()
        self.broadcast_now()

    def override(self, key: Any, correct: Any, index: Any = None) -> None:
        """Host marks a free text answer group right or wrong (after the question closed)."""
        rnd = self._round_for(index)
        if rnd is None or not rnd.graded or rnd.question["type"] != "free_text":
            raise GameError("You can only adjust free text answers after time is up")
        rnd.overrides[normalize_text(str(key))] = bool(correct)
        self._grade(rnd)
        self.broadcast_now()

    def _recompute_scores(self) -> None:
        graded = [self.rounds[i] for i in sorted(self.rounds) if self.rounds[i].graded]
        for p in self.players.values():
            p.score = sum(r.results.get(p.id, {}).get("points", 0) for r in graded) + self.adjustments.get(p.id, 0)
            streak = 0
            for r in reversed(graded):
                if r.skipped or not TYPES[r.question["type"]]["scored"]:
                    continue
                if r.results.get(p.id, {}).get("correct"):
                    streak += 1
                else:
                    break
            p.streak = streak

    def ranks(self) -> dict[str, int]:
        ordered = sorted(self.players.values(), key=lambda p: (-p.score, p.joined))
        out, last_score, last_rank = {}, None, 0
        for i, p in enumerate(ordered, 1):
            if p.score != last_score:
                last_rank, last_score = i, p.score
            out[p.id] = last_rank
        return out

    # ------------------------------------------------------------ views

    def _breakdown(self, rnd: Round, censor: bool) -> dict:
        q = rnd.question
        answers = list(rnd.answers.values())
        out: dict[str, Any] = {"answered": len(answers)}
        if q["type"] in ("multiple_choice", "true_false", "poll"):
            counts = [0] * len(q["choices"])
            for a in answers:
                counts[a.value] += 1
            out["counts"] = counts
        elif q["type"] == "free_text":
            groups: dict[str, dict] = {}
            for a in answers:
                key = normalize_text(a.value) or a.value.lower()
                g = groups.setdefault(key, {"key": key, "text": a.value, "count": 0, "variants": {}})
                g["count"] += 1
                g["variants"][a.value] = g["variants"].get(a.value, 0) + 1
            items = []
            closest: set[float] = set()
            for g in groups.values():
                text = max(g["variants"], key=g["variants"].get)
                item = {"key": g["key"], "text": profanity.censor(text) if censor else text, "count": g["count"]}
                if rnd.graded:
                    item["correct"] = self._is_correct(rnd, text, closest)
                items.append(item)
            items.sort(key=lambda g: (-g["count"], g["text"].lower()))
            out["groups"] = items[:60]
            out["groupCount"] = len(items)
        elif q["type"] == "numeric":
            values = sorted(a.value for a in answers)
            out["values"] = values[:500]
            if values:
                out["median"] = statistics.median(values)
                out["min"], out["max"] = values[0], values[-1]
        return out

    def _question_view(self, rnd: Round, with_answer: bool) -> dict:
        q = rnd.question
        view = {
            "index": rnd.index,
            "count": len(self.questions),
            "id": q["id"],
            "type": q["type"],
            "prompt": q["prompt"],
            "category": q.get("category"),
            "image": q.get("image"),
            "unit": q.get("unit"),
            "points": rnd.settings["points"] if TYPES[q["type"]]["scored"] else 0,
            "timeLimit": rnd.settings["timeLimit"],
            "allowAnswerChange": rnd.settings["allowAnswerChange"],
            "closestWins": rnd.settings["closestWins"],
            "skipped": rnd.skipped,
        }
        if "choices" in q:
            view["choices"] = q["choices"]
        if with_answer:
            view.update(self._answer_view(rnd))
        return view

    def _answer_view(self, rnd: Round) -> dict:
        q = rnd.question
        out: dict[str, Any] = {"explanation": q.get("explanation")}
        if "correct" in q:
            out["correct"] = self._correct(rnd)
            if rnd.correct_override is not None:
                out["correctChanged"] = True
                out["originalCorrect"] = q["correct"]
        if q["type"] == "free_text":
            out["accepted"] = q["accepted"]
            out["answerText"] = q["accepted"][0]
        if q["type"] == "numeric":
            out["answer"] = q["answer"]
            out["tolerance"] = q["tolerance"]
            out["answerText"] = format_number(q["answer"]) + (f" {q['unit']}" if q.get("unit") else "")
            closest = self._closest(rnd)
            if closest:
                names = [self.players[pid].name for pid, a in rnd.answers.items()
                         if a.value in closest and pid in self.players]
                out["closest"] = {"value": next(iter(closest)), "names": names[:5], "count": len(names)}
        return out

    def _board_view(self) -> list[dict]:
        cols = []
        for col in self.board:
            tiles = []
            for i in col["tiles"]:
                rnd = self.rounds.get(i)
                tiles.append({
                    "index": i,
                    "points": self.question_settings(self.questions[i])["points"],
                    "state": "open" if rnd is None else "skipped" if rnd.skipped else "played",
                })
            cols.append({"name": col["name"], "tiles": tiles})
        return cols

    def _timer_view(self) -> dict:
        rnd = self.current
        return {
            "deadline": self.deadline,
            "remaining": self.remaining_ms(),
            "paused": self.paused_remaining is not None,
            "total": rnd.total if rnd else 0,
            "allIn": bool(rnd and rnd.all_in),
        }

    def _leaderboard(self, limit: int | None = None) -> list[dict]:
        ranks = self.ranks()
        rnd = self.current
        ordered = sorted(self.players.values(), key=lambda p: (ranks[p.id], p.joined))
        rows = []
        for p in ordered[:limit]:
            rows.append({
                "id": p.id,
                "name": p.name,
                "avatar": p.avatar,
                "score": p.score,
                "rank": ranks[p.id],
                "prevRank": self.prev_ranks.get(p.id),
                "delta": rnd.results.get(p.id, {}).get("points", 0) if rnd and rnd.graded else 0,
                "streak": p.streak,
            })
        return rows

    def snapshot(self, conn: Conn) -> dict:
        rnd = self.current
        in_question = self.phase in ("question", "locked", "reveal") and rnd is not None
        players = self.players.values()
        answered = len(rnd.answers) if rnd and in_question else 0
        base: dict[str, Any] = {
            "type": "state",
            "role": conn.role,
            "now": now_ms(),
            "code": self.code,
            "title": self.title,
            "phase": self.phase,
            "qIndex": self.qi,
            "qCount": len(self.questions),
            "playerCount": len(self.players),
            "activeCount": len(self.active_players()),
            "answeredCount": answered,
            "showQuestionOnPhones": self.settings["showQuestionOnPhones"],
            "showJoin": self.settings["showJoinOnDisplay"],
            "look": {"holiday": self.settings["holidayTheme"], "snow": self.settings["snowfall"]},
        }
        if self.phase == "final":
            base["scoreChart"] = self.score_chart
            if conn.role in ("host", "display"):
                base["scoreHistory"] = self.score_history()
        if in_question:
            base["timer"] = self._timer_view()
        advance = self._advance_view()
        if advance:
            base["autoAdvance"] = advance
        if self.format == "board":
            base["format"] = "board"
            base["board"] = self._board_view()
            picker = self.players.get(self.picker_id or "")
            base["picker"] = ({"id": picker.id, "name": picker.name, "avatar": picker.avatar}
                              if picker and self.settings["boardPicker"] == "player" else None)
            # Tell everyone, from the reveal on, who earned the next pick on this question.
            fastest = self.players.get(rnd.fastest or "") if rnd and rnd.graded else None
            if (fastest and self.settings["boardPicker"] == "player" and self.phase in ("reveal", "leaderboard")
                    and rnd.index == self.qi and fastest.id == self.picker_id):
                base["fastest"] = {"id": fastest.id, "name": fastest.name, "avatar": fastest.avatar}
            if self.phase == "board" and self.hover is not None:
                base["hover"] = self.hover
        revealed = self.phase == "reveal"

        if conn.role == "player":
            p = conn.player
            if in_question:
                base["question"] = self._question_view(rnd, with_answer=revealed)
            if p and p.id in self.players:
                ranks = self.ranks()
                me: dict[str, Any] = {
                    "id": p.id, "name": p.name, "avatar": p.avatar, "score": p.score,
                    "rank": ranks.get(p.id), "streak": p.streak,
                }
                if in_question and p.id in rnd.answers:
                    me["answer"] = rnd.answers[p.id].value
                if rnd and rnd.graded and self.phase in ("reveal", "leaderboard", "final"):
                    res = rnd.results.get(p.id)
                    me["result"] = res or {"correct": False, "points": 0, "missed": True}
                if self.phase in ("leaderboard", "final", "reveal"):
                    ahead = [o for o in players if o.score > p.score]
                    if ahead:
                        nearest = min(ahead, key=lambda o: o.score)
                        me["ahead"] = {"name": nearest.name, "gap": nearest.score - p.score}
                base["me"] = me
                past = self._recap_round()
                if past is not None:
                    ans = past.answers.get(p.id)
                    base["recap"] = {
                        "question": self._question_view(past, with_answer=True),
                        "answer": ans.value if ans is not None else None,
                        "result": past.results.get(p.id),
                    }
            base["avatars"] = AVATARS
            base["avatarGroups"] = AVATAR_GROUPS
            return base

        if conn.role == "display":
            base["players"] = [{"id": p.id, "name": p.name, "avatar": p.avatar, "connected": p.connected, "bot": p.bot}
                               for p in sorted(players, key=lambda p: p.joined)]
            if in_question:
                base["question"] = self._question_view(rnd, with_answer=revealed)
                base["showResponses"] = revealed or rnd.show_display
                if base["showResponses"]:
                    base["breakdown"] = self._breakdown(rnd, censor=True)
            if self.phase in ("leaderboard", "final", "reveal", "board"):
                base["leaderboard"] = self._leaderboard(10 if self.phase != "final" else 50)
            past = self._recap_round()
            if past is not None:
                base["recap"] = {"question": self._question_view(past, with_answer=True),
                                 "breakdown": self._breakdown(past, censor=True)}
            return base

        # host
        ranks = self.ranks()
        host_players = []
        for p in sorted(players, key=lambda p: (ranks[p.id], p.joined)):
            row: dict[str, Any] = {
                "id": p.id, "name": p.name, "avatar": p.avatar, "connected": p.connected, "bot": p.bot,
                "score": p.score, "rank": ranks[p.id], "streak": p.streak, "adjust": self.adjustments.get(p.id, 0),
            }
            if rnd and in_question:
                ans = rnd.answers.get(p.id)
                row["answered"] = ans is not None
                if ans is not None:
                    row["answer"] = ans.value
                    row["answeredIn"] = max(0, rnd.total - ans.remaining)
                res = rnd.results.get(p.id) if rnd.graded else None
                if res:
                    row["result"] = res
            host_players.append(row)
        base["players"] = host_players
        base["settings"] = self.settings
        base["questions"] = [
            {"index": i, "type": q["type"], "prompt": q["prompt"], "category": q.get("category"),
             "status": ("skipped" if self.rounds[i].skipped else "done") if i in self.rounds else "todo"}
            for i, q in enumerate(self.questions)
        ]
        if in_question:
            base["question"] = self._question_view(rnd, with_answer=True)
            base["showResponses"] = rnd.show_display
            base["breakdown"] = self._breakdown(rnd, censor=False)
            base["graded"] = rnd.graded
            base["overrides"] = rnd.overrides
        nxt = self.qi + 1
        if nxt < len(self.questions):
            q = self.questions[nxt]
            base["nextQuestion"] = {"index": nxt, "type": q["type"], "prompt": q["prompt"]}
        base["leaderboardDue"] = self.phase == "reveal" and self._leaderboard_due() and nxt < len(self.questions)
        base["leaderboard"] = self._leaderboard()
        if self._recap_round() is not None:
            base["recapIndex"] = self.recap
        return base

    def review(self, index: int) -> dict | None:
        """A finished question as the host saw it: answer, breakdown and what each player picked (read-only)."""
        rnd = self.rounds.get(index)
        if rnd is None or (index == self.qi and self.phase == "question"):
            return None
        rows = []
        for p in self.players.values():
            ans = rnd.answers.get(p.id)
            row: dict[str, Any] = {"id": p.id, "name": p.name, "avatar": p.avatar, "bot": p.bot}
            if ans is not None:
                row["answer"] = ans.value
                row["answeredIn"] = max(0, rnd.total - ans.remaining)
            if rnd.graded and p.id in rnd.results:
                row["result"] = rnd.results[p.id]
            rows.append(row)
        rows.sort(key=lambda r: (-(r.get("result") or {}).get("points", 0), "answer" not in r, r["name"].lower()))
        return {"question": self._question_view(rnd, with_answer=True), "breakdown": self._breakdown(rnd, censor=False),
                "graded": rnd.graded, "players": rows, "answeredCount": len(rnd.answers)}

    def summary(self) -> dict:
        """Everything worth keeping about a finished game: standings and every question with each player's answer.
        The host's browser stores this as its game history (the free server has no lasting storage)."""
        ranks = self.ranks()
        players = sorted(self.players.values(), key=lambda p: (ranks[p.id], p.joined))
        questions = []
        for index, rnd in self.rounds.items():  # in the order they were played
            q = rnd.question
            entry: dict[str, Any] = {
                "index": index, "type": q["type"], "prompt": q["prompt"], "category": q.get("category"),
                "points": rnd.settings["points"], "skipped": rnd.skipped, "answered": len(rnd.answers),
                "answerText": self._answer_text(rnd),
            }
            if "choices" in q:
                entry["choices"] = q["choices"]
                entry["correct"] = self._correct(rnd)
                entry["counts"] = self._breakdown(rnd, censor=False)["counts"]
            answers = {}
            for pid, ans in rnd.answers.items():
                res = rnd.results.get(pid) or {}
                answers[pid] = {"a": self._answer_label(q, ans.value), "c": bool(res.get("correct")),
                                "p": res.get("points", 0)}
            entry["answers"] = answers
            entry["correctCount"] = sum(1 for a in answers.values() if a["c"])
            questions.append(entry)
        return {
            "id": f"{self.code}-{self.created}-{self.game_no}",
            "code": self.code, "title": self.title, "setId": self.set_id, "format": self.format,
            "startedAt": self.started_at or self.created, "endedAt": now_ms(), "finished": self.phase == "final",
            "players": [{"id": p.id, "name": p.name, "avatar": p.avatar, "score": p.score, "rank": ranks[p.id],
                         "bot": p.bot, "adjust": self.adjustments.get(p.id, 0)} for p in players],
            "questions": questions,
        }

    def _answer_text(self, rnd: Round) -> str:
        q = rnd.question
        if q["type"] == "free_text":
            return q["accepted"][0]
        if q["type"] == "numeric":
            return format_number(q["answer"]) + (f" {q['unit']}" if q.get("unit") else "")
        if q["type"] == "poll":
            return ""
        return " / ".join(q["choices"][i] for i in self._correct(rnd))

    @staticmethod
    def _answer_label(q: dict, value: Any) -> str:
        if q["type"] in ("multiple_choice", "true_false", "poll"):
            return q["choices"][value]
        if q["type"] == "numeric":
            return format_number(value)
        return str(value)

    # ------------------------------------------------------------ export

    def results_csv(self) -> str:
        buf = io.StringIO()
        writer = csv.writer(buf)
        graded = [self.rounds[i] for i in sorted(self.rounds) if self.rounds[i].graded]
        header = ["Rank", "Player", "Score", "Host adjustments"]
        for r in graded:
            header.append(f"Q{r.index + 1}: {r.question['prompt'][:60]}")
        writer.writerow(header)
        ranks = self.ranks()
        for p in sorted(self.players.values(), key=lambda p: (ranks[p.id], p.joined)):
            row: list[Any] = [ranks[p.id], p.name, p.score, self.adjustments.get(p.id, 0) or ""]
            for r in graded:
                ans = r.answers.get(p.id)
                if ans is None:
                    row.append("")
                    continue
                q = r.question
                value = q["choices"][ans.value] if "choices" in q else ans.value
                res = r.results.get(p.id, {})
                mark = " (skipped)" if r.skipped else f" ✓ +{res.get('points', 0)}" if res.get("correct") else ""
                row.append(f"{value}{mark}")
            writer.writerow(row)
        return buf.getvalue()


class Lobby:
    """All rooms on this server. With a state file, rooms are saved on every change and restored on start, so games
    survive server restarts (hot reloads while developing, or a restart on the host)."""

    def __init__(self, state_file: str | os.PathLike | None = None) -> None:
        self.rooms: dict[str, Room] = {}
        self.state_file = state_file
        self._save_handle: asyncio.TimerHandle | None = None

    def _watch(self, room: Room) -> None:
        room.on_change = self.save_soon

    def save_soon(self) -> None:
        if not self.state_file or self._save_handle is not None:
            return
        self._save_handle = asyncio.get_running_loop().call_later(0.5, self.save)

    def save(self) -> None:
        self._save_handle = None
        if not self.state_file:
            return
        tmp = f"{self.state_file}.tmp"
        try:
            os.makedirs(os.path.dirname(os.path.abspath(self.state_file)), exist_ok=True)
            with open(tmp, "wb") as f:
                pickle.dump({"version": 1, "rooms": self.rooms}, f)
            os.replace(tmp, self.state_file)
        except Exception as exc:  # noqa: BLE001 - never let saving break the game
            print(f"Could not save game state: {exc}")

    def restore(self) -> int:
        """Load saved rooms and restart their timers. Call from inside the running event loop."""
        if not self.state_file or not os.path.exists(self.state_file):
            return 0
        try:
            with open(self.state_file, "rb") as f:  # our own file, written by save()
                data = pickle.load(f)
            rooms: dict[str, Room] = data["rooms"]
        except Exception as exc:  # noqa: BLE001 - a stale or incompatible file just means a fresh start
            print(f"Could not restore game state ({exc}); starting fresh")
            return 0
        for code, room in rooms.items():
            self.rooms[code] = room
            self._watch(room)
            room.resume()
        self.cleanup()
        return len(rooms)

    def create(self, qset: dict, settings: dict) -> Room:
        for _ in range(1000):
            code = "".join(secrets.choice(CODE_ALPHABET) for _ in range(4))
            if code not in self.rooms and not profanity.contains_profanity(code):
                break
        room = Room(code, qset, settings)
        self.rooms[code] = room
        self._watch(room)
        self.save_soon()
        return room

    def get(self, code: str) -> Room | None:
        return self.rooms.get((code or "").strip().upper())

    def cleanup(self, max_idle_ms: int = 4 * 3600 * 1000) -> None:
        cutoff = now_ms() - max_idle_ms
        for code, room in list(self.rooms.items()):
            if room.last_activity < cutoff and not room.conns:
                room._timer_gen += 1
                del self.rooms[code]
                self.save_soon()

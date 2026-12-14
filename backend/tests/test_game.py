import asyncio
import json

import pytest

from app.game import Conn, GameError, Lobby
from app.questions import SetError, free_text_matches, normalize_set, normalize_text

SET = {
    "title": "Test",
    "questions": [
        {"id": "mc", "type": "multiple_choice", "prompt": "2+2?", "choices": ["3", "4", "5"], "correct": [1]},
        {"id": "tf", "type": "true_false", "prompt": "Water is wet", "correct": [0]},
        {"id": "ft", "type": "free_text", "prompt": "Element Fe?", "accepted": ["Iron"]},
        {"id": "num", "type": "numeric", "prompt": "Moon landing year", "answer": 1969, "tolerance": 0},
        {"id": "poll", "type": "poll", "prompt": "Tabs or spaces?", "choices": ["Tabs", "Spaces"]},
    ],
}


def run(coro):
    return asyncio.run(coro)


class FakeWS:
    pass


def make_room(**settings):
    lobby = Lobby()
    return lobby.create(normalize_set(json.loads(json.dumps(SET))), settings)


def conn_for(room, role, player=None):
    c = Conn(FakeWS(), role)
    c.player = player
    room.attach(c)
    return c


def test_normalize_set_rejects_bad_input():
    with pytest.raises(SetError):
        normalize_set({"questions": []})
    with pytest.raises(SetError):
        normalize_set({"questions": [{"type": "multiple_choice", "prompt": "x", "choices": ["a"], "correct": [0]}]})
    with pytest.raises(SetError):
        normalize_set({"questions": [{"type": "multiple_choice", "prompt": "x", "choices": ["a", "b"], "correct": [5]}]})
    s = normalize_set({"questions": [{"type": "true_false", "prompt": "x", "answer": False}]})
    assert s["questions"][0]["choices"] == ["True", "False"] and s["questions"][0]["correct"] == [1]


def test_free_text_matching():
    q = {"accepted": ["The Beatles", "Beatles"], "fuzzy": True}
    assert free_text_matches(q, "beatles")
    assert free_text_matches(q, "  The  BEATLES! ")
    assert free_text_matches(q, "beatels")  # one typo
    assert not free_text_matches(q, "stones")
    assert normalize_text("Ångström") == "angstrom"
    assert not free_text_matches({"accepted": ["42"], "fuzzy": True}, "43")


def test_names():
    async def body():
        room = make_room()
        room.join("Ada", None)
        with pytest.raises(GameError):
            room.join("ada", None)
        with pytest.raises(GameError):
            room.join("   ", None)
        with pytest.raises(GameError):
            room.join("shit", None)
    run(body())


def test_full_flow_scoring_and_privacy():
    async def body():
        room = make_room(allAnsweredSeconds=10, leaderboardEvery=2, closestWins=True)
        ada = room.join("Ada", None)
        bob = room.join("Bob", None)
        ca, cb = conn_for(room, "player", ada), conn_for(room, "player", bob)
        host = conn_for(room, "host")
        display = conn_for(room, "display")

        room.start()
        assert room.phase == "question" and room.qi == 0
        room.answer(ada, 0, 1)
        snap_b = room.snapshot(cb)
        assert "correct" not in snap_b["question"]
        assert "answer" not in snap_b["me"]
        assert snap_b["answeredCount"] == 1
        assert "breakdown" not in room.snapshot(display)
        assert room.snapshot(host)["breakdown"]["counts"] == [0, 1, 0]
        room.answer(bob, 0, 0)
        # everyone answered: timer cut to 10 s
        assert room.remaining_ms() <= 10_000
        assert room.current.all_in
        room.next()  # close
        assert room.phase == "reveal"
        assert ada.score >= 500 and bob.score == 0
        snap_a = room.snapshot(ca)
        assert snap_a["me"]["result"]["correct"] and snap_a["question"]["correct"] == [1]
        assert room.snapshot(display)["breakdown"]["counts"] == [1, 1, 0]

        room.next()  # leaderboard not due after Q1 (every 2)
        assert room.phase == "question" and room.qi == 1
        room.answer(bob, 1, 0)
        room.next()
        room.next()
        assert room.phase == "leaderboard"
        room.next()
        assert room.qi == 2

        # free text + host override
        room.answer(ada, 2, "irn")  # fuzzy match (one letter off)
        room.answer(bob, 2, "Ferrum")
        room.next()
        assert room.current.results[ada.id]["correct"]
        assert not room.current.results[bob.id]["correct"]
        before = bob.score
        room.override("ferrum", True)
        assert room.current.results[bob.id]["correct"] and bob.score > before
        groups = room.snapshot(host)["breakdown"]["groups"]
        assert {g["key"] for g in groups} == {"irn", "ferrum"}

        room.next()
        # numeric: closest wins
        room.answer(ada, 3, "1970")
        room.answer(bob, 3, 1950)
        room.next()
        assert room.current.results[ada.id]["correct"] and not room.current.results[bob.id]["correct"]

        room.next()  # leaderboard (after Q4)
        room.next()
        assert room.current.question["type"] == "poll"
        room.answer(ada, 4, 0)
        room.next()
        assert room.current.results[ada.id] == {"correct": False, "points": 0}
        room.next()
        assert room.phase == "final"
        csv = room.results_csv()
        assert "Ada" in csv and "Bob" in csv

        room.play_again()
        assert room.phase == "lobby" and ada.score == 0 and len(room.players) == 2
    run(body())


def test_no_answer_change_and_timer_controls():
    async def body():
        room = make_room(allowAnswerChange=False, allAnsweredSeconds=-1)
        ada = room.join("Ada", None)
        conn_for(room, "player", ada)
        room.join("Bob", None)
        room.start()
        room.answer(ada, 0, 0)
        with pytest.raises(GameError):
            room.answer(ada, 0, 1)
        with pytest.raises(GameError):
            room.answer(ada, 5, 1)
        room.timer("pause")
        left = room.remaining_ms()
        await asyncio.sleep(0.05)
        assert room.remaining_ms() == left
        room.timer("add", 10)
        assert room.remaining_ms() == left + 10_000
        room.timer("resume")
        room.timer("set", 1)
        await asyncio.sleep(1.3)
        assert room.phase == "reveal"
    run(body())


def test_kick_and_disconnect_counts_for_all_in():
    async def body():
        room = make_room(allAnsweredSeconds=0)
        ada = room.join("Ada", None)
        bob = room.join("Bob", None)
        ca = conn_for(room, "player", ada)
        cb = conn_for(room, "player", bob)
        room.start()
        room.answer(ada, 0, 1)
        assert room.phase == "question"
        room.detach(cb)  # Bob's phone sleeps: everyone *connected* has answered
        assert room.phase == "reveal"
        room.kick(bob.id)
        assert bob.id not in room.players
        assert room.snapshot(ca)["playerCount"] == 1
    run(body())


def test_shuffle_keeps_correct_answer():
    async def body():
        for _ in range(20):
            room = make_room(shuffleChoices=True)
            room.start()
            q = room.current.question
            assert q["choices"][q["correct"][0]] == "4"
    run(body())


BOARD = {
    "title": "Board",
    "format": "board",
    "questions": [
        {"id": "a1", "type": "true_false", "prompt": "A1", "correct": [0], "category": "Alpha"},
        {"id": "b1", "type": "true_false", "prompt": "B1", "correct": [1], "category": "Beta", "points": 300},
        {"id": "a2", "type": "true_false", "prompt": "A2", "correct": [0], "category": "Alpha"},
        {"id": "b2", "type": "true_false", "prompt": "B2", "correct": [1], "category": "Beta", "points": 100},
    ],
}


def test_board_flow():
    async def body():
        room = Lobby().create(normalize_set(json.loads(json.dumps(BOARD))),
                              {"boardPicker": "player", "speedBonus": False, "wrongPenalty": True, "allAnsweredSeconds": -1,
                               "leaderboardEvery": 0})
        ada, bob = room.join("Ada", None), room.join("Bob", None)
        ca, cb = conn_for(room, "player", ada), conn_for(room, "player", bob)
        room.start()
        assert room.phase == "board"
        board = room.snapshot(ca)["board"]
        assert [c["name"] for c in board] == ["Alpha", "Beta"]
        assert [t["points"] for t in board[0]["tiles"]] == [100, 200]
        assert [t["points"] for t in board[1]["tiles"]] == [100, 300]  # sorted by value
        picker = room.players[room.picker_id]
        other = bob if picker is ada else ada
        with pytest.raises(GameError):
            room.pick(1, other)
        room.pick(1, picker)  # Beta 300
        assert room.phase == "question" and room.qi == 1
        room.answer(other, 1, 1)  # correct
        room.answer(picker, 1, 0)  # wrong -> penalty
        room.next()
        assert other.score == 300 and picker.score == -300
        assert room.picker_id == other.id
        assert room.phase == "reveal"
        assert room.snapshot(ca)["fastest"]["id"] == other.id  # the winner's phone can say "you pick next"
        room.next()
        assert "fastest" not in room.snapshot(ca)  # on the board it's just "the picker"
        assert room.phase == "board"
        with pytest.raises(GameError):
            room.pick(1, None)  # already played
        for idx in (0, 2, 3):
            room.pick(idx, None)  # host can always pick
            room.next()
            room.next()
        assert room.phase == "final"
        hist = room.snapshot(conn_for(room, "display"))["scoreHistory"]
        assert len(hist["labels"]) == 4 and hist["labels"][0] == "Beta 300"
        by_id = {s["id"]: s for s in hist["series"]}
        assert by_id[other.id]["points"][:2] == [0, 300] and by_id[picker.id]["points"][:2] == [0, -300]
        assert all(s["points"][-1] == room.players[s["id"]].score for s in hist["series"])  # ends on the final scores
        assert "scoreHistory" not in room.snapshot(ca)  # phones don't need it
        room.set_score_chart(True)
        assert room.snapshot(ca)["scoreChart"] is True
    run(body())


def test_bots_answer_and_pick():
    async def body():
        room = Lobby().create(normalize_set(json.loads(json.dumps(SET))), {"timeLimit": 5, "allAnsweredSeconds": 0, "leaderboardEvery": 0})
        ada = room.join("Ada", None)
        conn_for(room, "player", ada)
        room.add_bots(3)
        assert sum(p.bot for p in room.players.values()) == 3 and room.active_players().__len__() == 4
        room.start()
        room.answer(ada, 0, 1)
        await asyncio.sleep(4)  # bots answer within 70% of the 5 s clock; everyone in -> question ends
        assert room.phase == "reveal" and len(room.rounds[0].answers) == 4
        for qi in range(1, 4):  # every question type gets a valid bot guess
            room.next()
            for p in room.players.values():
                if p.bot:
                    room.answer(p, room.qi, room._bot_guess(room.current.question))
            room.answer(ada, room.qi, 0 if room.current.question.get("choices") else "x" if room.current.question["type"] == "free_text" else 1)
            assert room.phase == "reveal"
        room.remove_bots()
        assert all(not p.bot for p in room.players.values())

        board = Lobby().create(normalize_set(json.loads(json.dumps(BOARD))), {"boardPicker": "player"})
        board.add_bots(2)
        board.start()
        assert board.phase == "board" and board.players[board.picker_id].bot
        await asyncio.sleep(2.8)
        assert board.phase == "question"  # the bot picked a tile
    run(body())


def test_games_survive_restart(tmp_path):
    state = tmp_path / "rooms.pickle"

    async def first_server():
        lobby = Lobby(state)
        room = lobby.create(normalize_set(json.loads(json.dumps(SET))), {"timeLimit": 30, "leaderboardEvery": 1})
        ada = room.join("Ada", None)
        conn_for(room, "player", ada)
        room.add_bots(2)
        room.start()
        room.answer(ada, 0, 1)
        lobby.save()
        return room.code, ada.token, room.host_token

    code, ada_token, host_token = run(first_server())

    async def second_server():
        lobby = Lobby(state)
        assert lobby.restore() == 1
        room = lobby.get(code)
        assert room.host_token == host_token and room.phase == "question" and room.qi == 0
        ada = room.player_by_token(ada_token)
        assert ada and not ada.connected  # until her phone reconnects
        assert room.rounds[0].answers[ada.id].value == 1
        assert 25_000 < room.remaining_ms() <= 30_000  # the clock kept its deadline
        room.timer("set", 0.2)  # the restored timer task still closes the question
        await asyncio.sleep(0.5)
        assert room.phase == "reveal"
        room.next()
        assert room.phase == "leaderboard"

    run(second_server())


def test_host_gives_points_and_changes_correct_answer():
    async def body():
        room = make_room(speedBonus=False, leaderboardEvery=0, allAnsweredSeconds=-1)
        ada, bob = room.join("Ada", None), room.join("Bob", None)
        ca = conn_for(room, "player", ada)
        conn_for(room, "player", bob)
        room.start()
        room.answer(ada, 0, 1)  # right ("4")
        room.answer(bob, 0, 2)  # wrong ("5")
        room.next()
        assert (ada.score, bob.score) == (1000, 0)
        with pytest.raises(GameError):
            room.set_correct([])
        room.set_correct([1, 2])  # host: "5" counts too
        assert bob.score == 1000 and room.snapshot(ca)["question"]["correct"] == [1, 2]
        room.set_correct([1])  # back to the original
        assert bob.score == 0 and room.current.correct_override is None
        room.adjust(bob.id, 250)
        room.adjust(bob.id, "50")
        assert bob.score == 300
        room.next()  # later rounds keep the adjustment
        room.next()
        assert bob.score == 300
        assert "300" in room.results_csv()
        with pytest.raises(GameError):
            room.adjust("nobody", 10)
        room.play_again()
        assert bob.score == 0
    run(body())


def test_board_auto_advance_and_pause():
    async def body():
        room = Lobby().create(normalize_set(json.loads(json.dumps(BOARD))),
                              {"autoAdvanceSeconds": 1, "leaderboardEvery": 0})
        host = conn_for(room, "host")
        room.join("Ada", None)
        room.start()
        room.pick(0, None)
        room.close_question()
        assert room.phase == "reveal" and room.snapshot(host)["autoAdvance"]["total"] == 1000
        await asyncio.sleep(1.2)
        assert room.phase == "board"  # went back on its own
        room.pick(1, None)
        room.close_question()
        room.pause_advance(True)
        assert room.snapshot(host)["autoAdvance"]["paused"]
        await asyncio.sleep(1.2)
        assert room.phase == "reveal"  # held while paused
        room.pause_advance(False)  # resumes with at least 1.5 s left
        await asyncio.sleep(1.8)
        assert room.phase == "board"
        room.pick(2, None)
        room.next()
        room.next()  # host moves on manually: the countdown is cancelled, nothing fires twice
        assert room.phase == "board" and room.snapshot(host).get("autoAdvance") is None
    run(body())


def test_pool_board_deals_a_fresh_board():
    pool = {"title": "Pool", "format": "board", "pool": {"categories": 2}, "questions": [
        {"id": f"{c}{p}{k}", "type": "true_false", "prompt": f"{c} {p} {k}", "correct": [0], "category": c, "points": p}
        for c in ("Alpha", "Beta", "Gamma") for p in (100, 200) for k in range(3)
    ]}
    async def body():
        lobby = Lobby()
        seen = set()
        for _ in range(12):
            room = lobby.create(normalize_set(json.loads(json.dumps(pool))), {})
            assert len(room.questions) == 4 and len(room.board) == 2
            for col in room.board:
                assert [room.questions[i]["settings"]["points"] for i in col["tiles"]] == [100, 200]
            seen.add(tuple(q["id"] for q in room.questions))
        assert len(seen) > 3  # different every game
        room.join("Ada", None)
        before = [q["id"] for q in room.questions]
        for _ in range(5):
            room.play_again()
            if [q["id"] for q in room.questions] != before:
                break
        assert [q["id"] for q in room.questions] != before  # play again deals a new board too
    run(body())


def test_review_hover_and_relaxed_names():
    async def body():
        room = Lobby().create(normalize_set(json.loads(json.dumps(BOARD))), {"leaderboardEvery": 0})
        display = conn_for(room, "display")
        ada = room.join("test3", None)  # used to be rejected by the profanity filter
        room.join("Organ Donor", None)
        with pytest.raises(GameError):
            room.join("sh1thead", None)
        room.start()
        room.set_hover(2)
        assert room.snapshot(display)["hover"] == 2
        room.set_hover(99)
        assert "hover" not in room.snapshot(display)
        room.pick(0, None)
        assert room.review(0) is None  # not while it's being answered
        room.answer(ada, 0, 0)
        room.close_question()
        view = room.review(0)
        assert view["question"]["correct"] == [0] and view["breakdown"]["counts"] == [1, 0]
        assert view["players"][0]["name"] == "test3" and view["players"][0]["result"]["correct"]
    run(body())


def test_question_ends_as_soon_as_everyone_answers_by_default():
    async def body():
        room = make_room()
        ada, bob = room.join("Ada", None), room.join("Bob", None)
        conn_for(room, "player", ada), conn_for(room, "player", bob)
        room.start()
        room.answer(ada, 0, 1)
        assert room.phase == "question"
        room.answer(bob, 0, 0)
        assert room.phase == "reveal"
    run(body())


def test_fix_and_show_a_past_question():
    async def body():
        room = make_room(speedBonus=False, leaderboardEvery=0, allAnsweredSeconds=-1)
        ada, bob = room.join("Ada", None), room.join("Bob", None)
        ca, display = conn_for(room, "player", ada), conn_for(room, "display")
        room.start()
        room.answer(ada, 0, 0)  # wrong ("3")
        room.answer(bob, 0, 1)
        room.next()
        room.next()  # on to question 2
        assert room.qi == 1 and ada.score == 0
        room.set_correct([0, 1], 0)  # host accepts "3" too, from the review screen
        assert ada.score == 1000 and room.rounds[0].correct_override == [0, 1]
        room.set_recap(0)
        recap = room.snapshot(ca)["recap"]
        assert recap["answer"] == 0 and recap["result"]["correct"] and recap["question"]["prompt"] == "2+2?"
        assert room.snapshot(display)["recap"]["breakdown"]["counts"] == [1, 1, 0]
        with pytest.raises(GameError):
            room.set_recap(1)  # still being answered
        room.set_recap(None)
        assert "recap" not in room.snapshot(ca)
        room.set_recap(0)
        room.next()
        room.next()  # a new question clears it
        assert room.recap is None
    run(body())


def test_summary_for_history():
    async def body():
        room = make_room(speedBonus=False, leaderboardEvery=0, allAnsweredSeconds=-1)
        ada, bob = room.join("Ada", None), room.join("Bob", None)
        room.start()
        room.answer(ada, 0, 1)
        room.answer(bob, 0, 0)
        room.next()
        room.finish()
        s = room.summary()
        assert s["finished"] and s["title"] == "Test" and s["players"][0]["name"] == "Ada"
        q = s["questions"][0]
        assert q["prompt"] == "2+2?" and q["answerText"] == "4" and q["counts"] == [1, 1, 0] and q["correctCount"] == 1
        assert q["answers"][ada.id] == {"a": "4", "c": True, "p": 1000}
        first = s["id"]
        room.play_again()
        assert room.summary()["id"] != first  # a rematch is its own history entry
    run(body())

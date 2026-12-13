# Where to get more trivia questions

Research done 12 Dec 2026. API behaviour (URL formats, CORS headers, counts) was checked by calling the live endpoints. License text was checked on each provider's own site. This is not legal advice. If the game is ever shown outside the company or sold, check the licenses again.

## Summary / recommendation

1. **Use Open Trivia DB (opentdb.com) as the main external source.** It is free, needs no API key, sends `Access-Control-Allow-Origin: *`, and is licensed **CC BY-SA 4.0**. Commercial and internal use are both allowed **with attribution**, and any set we derive from it must also be shared under CC BY-SA 4.0.
2. **Review every imported question by hand before it goes into a set.** OpenTDB quality is uneven. For example, the live API returned an area question whose answers were in "inches" rather than square inches.
3. **The Trivia API** has better quality control (sources, explanations, hints), but its data is **CC BY-NC 4.0**. Whether internal use at a for-profit company counts as "non-commercial" is not clear. Use it only after checking with the provider, or buy a subscription.
4. **Write our own questions for the core sets**, as in `backend/sets/*.json`. They can be tailored to the audience and carry no license obligations. Check facts against primary or authoritative references (NIST/BIPM, Nobel Prize site, Science History Institute, Britannica).
5. **Avoid** scraped game-show archives (J! Archive, the Kaggle "200,000 Jeopardy questions" dump, jService clones) and any site that doesn't state a license.

---

## 1. Open Trivia DB (OpenTDB)

- **URL:** https://opentdb.com (API helper: https://opentdb.com/api_config.php)
- **Maintainer:** PIXELTAIL GAMES LLC. Free, with an optional Ko-fi donation.
- **Size (checked live via `api_count_global.php`, 12 Dec 2026):** 5,299 verified questions. In total 21,756 questions have been submitted: 11,046 pending and 5,428 rejected. Only verified questions are served.
- **Question types:** `multiple` (4 choices) and `boolean` (True/False). There are no free-text or numeric questions.

### API

- **Endpoint:** `https://opentdb.com/api.php?amount=10&category=17&difficulty=medium&type=multiple&encode=url3986&token=TOKEN`
  - `amount`: 1 to 50 (required)
  - `category`: one numeric id (optional; leave it out for all categories)
  - `difficulty`: `easy` | `medium` | `hard` (optional)
  - `type`: `multiple` | `boolean` (optional)
  - `encode`: leave it out to get the default **HTML entities** (`&quot;`, `&#039;`, and so on). Other values: `urlLegacy` (form encoding, spaces as `+`), `url3986` (RFC 3986 percent-encoding; decode with `decodeURIComponent`), `base64` (every string field is base64 of UTF-8; decode with `atob` plus a UTF-8 decode). **Recommended: `encode=url3986`**, which decodes cleanly with `decodeURIComponent` and avoids the HTML-entity pitfalls.
  - `token`: a session token that stops the same question from being returned twice
- **Session tokens:**
  - Get one: `https://opentdb.com/api_token.php?command=request`
  - Reset one: `https://opentdb.com/api_token.php?command=reset&token=TOKEN`
  - Tokens expire after 6 hours of inactivity.
- **Response codes:** 0 success, 1 not enough questions for the query, 2 invalid parameter, 3 token not found, 4 token exhausted (reset it), 5 rate limited.
- **Rate limit:** one request every **5 seconds** per IP.
- **Lookups:**
  - All categories with ids: `https://opentdb.com/api_category.php`
  - Questions in one category: `https://opentdb.com/api_count.php?category=ID`
  - Global counts: `https://opentdb.com/api_count_global.php`
- **CORS:** verified. The response includes `Access-Control-Allow-Origin: *`, so a browser can call it directly. A better design is to fetch on the backend, then review and cache, because of the rate limit and the quality review.
- **Response shape:** `{"response_code":0,"results":[{"type","difficulty","category","question","correct_answer","incorrect_answers":[...]}]}`. The correct answer is not mixed in with the others, so shuffle the choices yourself.

### Categories and ids (verified count = questions currently served)

| id | Category | Verified |
|---:|---|---:|
| 9 | General Knowledge | 469 |
| 10 | Entertainment: Books | 120 |
| 11 | Entertainment: Film | 301 |
| 12 | Entertainment: Music | 495 |
| 13 | Entertainment: Musicals & Theatres | 36 |
| 14 | Entertainment: Television | 196 |
| 15 | Entertainment: Video Games | 1186 |
| 16 | Entertainment: Board Games | 78 |
| **17** | **Science & Nature** | **299** |
| **18** | **Science: Computers** | **192** |
| **19** | **Science: Mathematics** | **80** |
| 20 | Mythology | 71 |
| 21 | Sports | 176 |
| 22 | Geography | 383 |
| 23 | History | 411 |
| 24 | Politics | 77 (avoid for this audience) |
| 25 | Art | 59 |
| 26 | Celebrities | 53 |
| 27 | Animals | 99 |
| 28 | Vehicles | 87 |
| 29 | Entertainment: Comics | 79 |
| **30** | **Science: Gadgets** | **40** |
| 31 | Entertainment: Japanese Anime & Manga | 204 |
| 32 | Entertainment: Cartoon & Animations | 108 |

The categories most relevant to engineers and scientists are 17, 18, 19 and 30 (about 610 questions together), plus 9, 22, 23 and 27 for broad appeal.

### License

**Creative Commons Attribution-ShareAlike 4.0 International (CC BY-SA 4.0)**, as stated on the home page and the API page. In practice:

- **Attribution is required.** Credit "Open Trivia Database (opentdb.com)", link the license (https://creativecommons.org/licenses/by-sa/4.0/), and note that the questions were modified if we edited them. Example credit line for the game's About screen or set description: *"Some questions from the Open Trivia Database (https://opentdb.com), licensed CC BY-SA 4.0; edited."*
- **ShareAlike:** a question set adapted from OpenTDB questions must be under CC BY-SA 4.0 if we share it. Keep OpenTDB-derived questions in **separate set files** (for example `opentdb-*.json`) with the credit in the description, so that our own sets are not mixed into SA-licensed files.
- Commercial use is allowed, so internal corporate use is clearly fine.

### Quality notes

- The questions are community-submitted. Verification is a moderation step, not a fact-check, and the "difficulty" labels are inconsistent.
- Expect some errors and dated "current" facts, so review everything.
- Many questions are US-centric or pop-culture heavy. Categories 15 and 31 dominate the counts.
- The text comes HTML-encoded unless you pick another `encode` option.

**Recommendation:** use it. Import by category (17, 18, 19, 30, 9) on the backend, have a person review each question, convert it to our schema, and keep the attribution.

---

## 2. The Trivia API (the-trivia-api.com)

- **URL:** https://the-trivia-api.com (docs: https://the-trivia-api.com/docs/)
- **Provider:** Trivia Services Ltd.
- **Size:** the home page says 14,675 questions as of 12 Dec 2026. A sample session response on the same page says 15,580, so treat the number as approximate.
- **Categories (10):** music, sport_and_leisure, film_and_tv, arts_and_literature, history, society_and_culture, **science**, geography, food_and_drink, general_knowledge. There are also fine-grained `tags`, `difficulties` (easy/medium/hard), `region` and an `isNiche` flag.
- **API:**
  - `GET https://the-trivia-api.com/v2/questions?limit=10&categories=science&difficulties=medium`
  - Up to 50 questions per request without a key. Docs state about 20 requests per 5 s per IP.
  - Each question includes `correctAnswer`, `incorrectAnswers`, `question.text`, `tags`, `difficulty`, `hint`, `explanation` and `sources` (reference URLs with a checked-at date).
  - Paid tiers add sessions (no repeats), typed-answer validation, image questions, other languages and search. Keyed features use the `X-API-Key` header.
- **CORS:** verified. The response includes `Access-Control-Allow-Origin: *`.
- **License:** **Creative Commons Attribution-NonCommercial 4.0 (CC BY-NC 4.0)**. The site says the API and questions are "free for noncommercial use" and asks you to "please credit the API somewhere discreet". Commercial use requires a paid subscription. The site does **not** define whether internal use by a for-profit company is "commercial". Under CC BY-NC the test is "primarily intended for or directed towards commercial advantage or monetary compensation". A team-building quiz is arguably non-commercial, but that is a judgement call.
- **Quality:** better than OpenTDB. Many questions carry source links, explanations and hints, which fit our "explanation" field. The free tier is multiple-choice only.
- **Recommendation:** good as a second source. Get the provider's written OK for internal corporate use (or buy a subscription) before relying on it. If used, credit "Questions from The Trivia API (the-trivia-api.com), CC BY-NC 4.0". Keep those sets separate and mark them non-commercial.

---

## 3. OpenTriviaQA (GitHub dataset)

- **URL:** https://github.com/uberspot/OpenTriviaQA
- **What it is:** a static dataset of multiple-choice questions in plain-text files, split crudely into category files. The format is `#Q` for the question, `^` for the correct answer and `A`–`D` for the choices. There is no API.
- **License:** **CC BY-SA 4.0** (attribution plus ShareAlike, the same obligations as OpenTDB).
- **Quality / caveat:** the README says the questions were "gathered" and gives no original sources, so their provenance is unclear. The quality is mixed.
- **Recommendation:** use only as an idea source, re-writing and fact-checking questions in our own words. Do not bulk-import it.

---

## 4. QuizAPI.io

- **URL:** https://quizapi.io
- **What it is:** tech quizzes (programming, DevOps, Linux and similar) plus AI-generated quizzes.
- **API:** requires an API key; unauthenticated calls return `401 Missing API key`. CORS is `*`. The free tier gives 500 API calls a month.
- **License:** no content license is published. The site just says "All rights reserved", so treat the content as proprietary.
- **Recommendation:** not suitable for redistributing content. At most, use it as inspiration for developer-themed questions. Some content is AI-generated, so check it extra carefully.

---

## 5. Reference sources for writing and checking our own questions (not question banks)

- **NIST / BIPM** (physics.nist.gov/cuu/Constants, bipm.org): SI units and constants.
- **NobelPrize.org:** prize years and citations.
- **Science History Institute** (sciencehistory.org): history of chemistry and instruments, including Arnold Beckman.
- **Wikipedia:** CC BY-SA. Fine for checking facts. Facts are not copyrightable, but copying wording would create ShareAlike obligations, so write questions in our own words.
- **Wikidata** (wikidata.org): data is **CC0**, with a public SPARQL endpoint (query.wikidata.org). Good for generating numeric or date questions (element numbers, discovery years, boiling points) with no attribution requirement. Every generated question still needs a person's review.

## 6. Sources to avoid

- **J! Archive and datasets derived from it** (the Kaggle/Reddit "200,000+ Jeopardy! questions" dump, `jservice.io` and its clones): fan transcriptions of a copyrighted TV show's clues, with no license. jService.io is offline (the request timed out when checked).
- **Pub-quiz and trivia websites without an explicit license** (most "1000 trivia questions" pages, random quiz blogs, apps): all rights reserved by default.
- **Board-game question packs** (for example Trivial Pursuit): copyrighted.
- **Unreviewed LLM output:** not a copyright problem, but an accuracy risk. Hallucinated "facts" in front of a room of scientists is the worst outcome. Use it only for drafting, then verify.

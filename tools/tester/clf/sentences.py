"""Invented test sentences for the smart filter checks: everyday life, films released before 2026,
generic film talk with no plot content, and pre-processing edge cases (accents, emoji, CJK, URLs,
hashtags, odd white space, very long posts). Nothing here comes from the corpus."""
from __future__ import annotations

import random

FIXED = [
    "Made my grandmother's lentil soup tonight and the whole flat smells like Sunday.",
    "Train cancelled again. Finished the crossword, started a novel, still on the platform.",
    "Rewatched Jurassic Park with my nephew and he hid behind the sofa for the kitchen scene.",
    "Avengers: Endgame came out in 2019 and the final battle still gives me chills.",
    "Iron Man from 2008 still has the best garage workshop scenes.",
    "Our book club picked a mystery novel and nobody guessed the twist.",
    "Black Panther (2018) still has my favourite score of the whole run.",
    "Booked tickets for Avengers: Doomsday, can't wait for December!",
    "Is Avengers: Doomsday really three hours long? I need to plan snacks.",
    "The cat knocked my coffee off the desk during a video call. Classic Monday.",
    "Anyone know a good plumber in Leeds? The kitchen tap has given up.",
    "Spider-Man: No Way Home (2021) made the whole cinema cheer.",
    "Paddington 2 is a perfect film and I will not be taking questions.",
    "Finally fixed my bike's gears with a YouTube tutorial and a lot of swearing.",
    "Thor: Ragnarok was so funny, Taika Waititi nailed the tone.",
    "Guardians of the Galaxy Vol. 3 made me cry about a raccoon, which is embarrassing.",
    "Watched The Lord of the Rings extended editions over the weekend. No regrets.",
    "My sourdough starter is called Doug and he is thriving.",
    "Wakanda forever! Rewatching the 2018 one tonight.",
    "Loki season one had such a great look, all that retro office design.",
    "The rain hasn't stopped for three days and the garden is basically a pond.",
    "Toy Story 3's incinerator scene still wrecks me every time.",
    "Dune: Part Two looked incredible on the big screen.",
    "Doctor Strange in the Multiverse of Madness was more horror than I expected.",
    "Kids' football match at 8am on a Saturday should be illegal.",
    "The Dark Knight is still the best comic-book film for me, Heath Ledger was unreal.",
    "Who else queued for hours for Endgame opening night back in 2019?",
    "Lunch today: leftover curry, which is always better the second day.",
    "Barbie and Oppenheimer on the same day in 2023 was a proper event.",
    "Anyone else think the Fantastic Four keep getting rebooted every ten years?",
    # pre-processing edge cases
    "Café crème at the brûlerie, très bon 👍🏽",
    "Café with decomposed accent and NFC differences",
    "今日は映画を見ました 🎬 so good",
    "中文测试 mixed with English words",
    "Check this out https://example.com/some/path?x=1 and www.Example.org/page too",
    "HTTP://SHOUTY.EXAMPLE/ALLCAPS link in caps",
    "#MondayMotivation @friend_account let's go!!!",
    "tabs\tand\nnewlines\r\nand\x0bvertical\x0cfeeds",
    "non breaking spaces　everywhere",
    "zero​width‍joiner﻿bom",
    "Straße, ﬁne ligatures, Å and Å",
    "ΣΊΣΥΦΟΣ final sigma test ΟΔΟΣ",
    "İstanbul trip photos are up",
    "Emoji family 👨‍👩‍👧 and flags 🇬🇧🇿🇦 and keycap 1️⃣",
    "",
    "   ",
    "ok",
    "lol",
    "!!!???...",
    " private use placeholder character inside",
    "a" * 150 + " very long single word",
    "Mathematical 𝐀𝐁𝐂 bold letters",
    "Hindi नमस्ते and Arabic مرحبا and Korean 안녕하세요",
    "$100 for tickets? £12.50 is more like it. 50% off <today> only ^_^ ~ | `code`",
    "It's a 10/10 from me, can't stop thinking about it, wouldn't change a thing",
]

SUBJECTS = ["My neighbour", "The bus driver", "My sister", "Our dog", "The barista", "My flatmate",
            "Grandad", "The new intern", "Everyone at work", "The kid next door"]
ACTIONS = ["baked a lemon cake", "fixed the boiler", "lost their keys again", "started learning the cello",
           "painted the fence green", "ran a half marathon", "adopted a kitten", "forgot it was bin day",
           "planted tomatoes", "built a shed"]
TAILS = ["and it was brilliant.", "which nobody expected.", "before breakfast!", "in the pouring rain.",
         "and posted about it all day.", "so I made tea.", "and I am impressed.", "for the third time this week."]
FILMS = ["Jurassic Park (1993)", "Iron Man (2008)", "The Avengers (2012)", "Toy Story (1995)", "Inception (2010)",
         "Spirited Away (2001)", "Black Panther (2018)", "Avengers: Infinity War (2018)", "Up (2009)",
         "Mad Max: Fury Road (2015)", "Captain America: The Winter Soldier (2014)", "Frozen (2013)"]
FILM_TALK = ["has a fantastic soundtrack.", "is my comfort rewatch.", "looked amazing in IMAX.",
             "still holds up today.", "made me laugh so much.", "is better than I remembered.",
             "has the best opening scene.", "deserved more awards.", "is perfect for a rainy Sunday."]
HYPE = ["Can't wait for the next Marvel film, the trailer music was great.",
        "Counting down the days until Avengers: Doomsday.",
        "Who's going to the midnight showing of Avengers: Doomsday?",
        "Popcorn or nachos for the cinema this weekend?",
        "No spoilers please, I haven't seen it yet!"]


def sentences(n: int = 200, seed: int = 20261210) -> list[str]:
    rng = random.Random(seed)
    out = list(FIXED) + list(HYPE)
    out.append(" ".join(f"{rng.choice(SUBJECTS)} {rng.choice(ACTIONS)} {rng.choice(TAILS)}" for _ in range(30)))
    while len(out) < n:
        if rng.random() < 0.5:
            s = f"{rng.choice(SUBJECTS)} {rng.choice(ACTIONS)} {rng.choice(TAILS)}"
        else:
            s = f"{rng.choice(FILMS)} {rng.choice(FILM_TALK)}"
        if rng.random() < 0.15:
            s = s.upper()
        if rng.random() < 0.1:
            s += " " + rng.choice(["🍿", "😭", "🔥", "#NoSpoilers", "https://t.co/abc123"])
        out.append(s)
    return out[:n]

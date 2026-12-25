# [Rhythm Game Devlog #1] Why a busy office worker started making a K-pop rhythm game

What if, on the day a new song drops, you could already play it as a rhythm game?

This series is my attempt to write down how I built a game around that one question. I started this August, building only in leftover hours after work, and now around 300 people a day come in to play. The problems I ran into along the way are just too interesting to keep to myself.

Three of them, in particular:

- Can the wall of music licensing be approached through fan culture's tradition of derivative work?
- Can "fully open source and free" be the actual condition that makes this game possible?
- How far can one office worker get with AI?

![Home](../screenshots/01-home.svg)

## An old bottleneck

Thirteen years ago, I was making a rhythm game at a major game company. The bottleneck I felt back then wasn't development — it was **music licensing**. There was always a gap between the songs we wanted and the songs we could actually ship.

In a rhythm game, songs aren't decoration; they are the content. If their favorite song is in there, people will play even if the system is a little rough. If there's nothing left to play, they drift away. But licensing negotiations are slow, and K-pop is fast. In a genre where new songs drop every week, a structure where songs enter the game only after they've cooled off is broken from the start.

So the question that stuck with me was this: instead of breaking through licensing head-on, is there another way?

## Fan culture already runs on derivative work

Look at K-pop fan culture and there's a hint. Dance covers, fancams, edits, challenges. Fans don't stop at listening to a song they love — they remake it in their own way and spread it. That's part of how this genre grows.

So couldn't a rhythm game sit on that same line? Tapping notes over the music video, "performing" the song yourself. From a fan who listens to a fan who plays. This game is an experiment in that kind of derivative work — including the small community that forms around it, with songs piling up and a weekly ranking that resets and brings people back.

![Gameplay](../screenshots/02-gameplay.svg)

![Ranking](../screenshots/04-ranking.svg)

## That's why it's open source, and free

This experiment comes with one condition: **fully open source, and free.**

Honestly, I believe the moment I charged money, copyright would become a real issue. For a fan-made derivative work to live inside fan culture, it should stay away from money changing hands. So having no revenue model isn't a weakness of this game — it's a rule I set from the start. Opening all the source code is for the same reason: a structure with nothing to hide is one other people can join.

Of course, that doesn't mean everything is legally settled. But I want to keep this on the side of "one fan making something the way fan culture does," not "a commercial game dodging licensing."

## What's coming in this series

I'm planning four parts:

- **Part 2, how my AI tooling changed.** From building everything by hand to AI generating charts and even promo videos.
- **Part 3, keeping the content growing.** How to keep up with the speed of new releases, and the structure I built to keep adding songs.
- **Part 4, the marketing pipeline.** How one office worker keeps posting videos every single day.

The game is here: https://kpopin.fly.dev/

The source code is fully open source. I'd love to build this with more people — feel free to just look around, or fix anything that catches your eye.

GitHub: https://github.com/mungcat/kpopin

Thanks for reading. Four parts are the plan — but if people enjoy this, there's plenty more I could write beyond that.

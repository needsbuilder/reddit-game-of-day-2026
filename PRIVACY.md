# Privacy: Probably Edible

Probably Edible is a daily game that runs inside Reddit posts. This note says what it keeps about you, where that shows, for how long, and how to take it out. The game shows the same note in the post, under "How your name is used".

## What is kept

When you forage while logged in to Reddit, the game keeps:

- your Reddit user id and username;
- the address of your Reddit avatar;
- your bites, your calls and your points, and the day you last foraged.

It is stored in the Redis storage Reddit gives each installation of a Devvit app, for the subreddit where you played. Nothing else is collected: no email, no location, no device details, no text you typed.

## Where it shows

Your name and avatar stand beside your entries in that subreddit's game: the Log of each flush, today's board, and the honours of the Field Guide. Anyone who opens the game in that subreddit can see them.

Log entries hold no words a player wrote. Names and avatars are Reddit's own, and can be reported on Reddit. A call is built from the printed trait words, not typed.

## Sharing

Share is a button on your end card. It posts one reply a day under the post's pinned comment, in your name, only when you tap it, and only after Reddit has given the game leave to post for you. The card prints the exact line before you tap. The line holds your result (patch number, mushrooms eaten, lived or died, points, streak) and nothing else. It is an ordinary public Reddit comment, and you can delete it on Reddit like any other.

## How long

- The Log, today's board, the day's names and your sitting are kept for 30 days from the start of the day they belong to.
- Your streak, lifetime numbers and life list are kept for 30 days from the last day you foraged (sat down to a plate, ate, called or shared). Opening the game without foraging does not extend this.
- If Reddit loses its answer while posting your share, a short note (your user id, username and the share line) is kept for up to 2 days while the game checks the thread.

After that it expires on its own. A cracked flush's Field Guide page stays, but it is stored without names.

## Taking it out

- "Take my name out of the Log", under your life list in the game, takes your name and avatar out of every Log line and Field Guide honour still kept, at once. Your numbers stay, under "a forager". If you forage again later, the Log carries your name from that sitting on.
- Deleting your Reddit account removes everything the game keeps about you within 30 days, as it expires.
- A share reply is a Reddit comment: delete it on Reddit.

## What never happens

- Nothing is sent anywhere outside Reddit. The game makes no calls to other services, has no analytics and shows no ads.
- A logged-out visitor plays a practice plate that stores nothing at all.
- Nothing is sold or shared with anyone.

## Questions

Ask the moderators of the subreddit where you played, or the developer through the app's page on developers.reddit.com.

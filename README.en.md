<p align="center">
  <img src="docs/banner.svg" alt="gymlog: a workout logger in a single HTML file" width="100%">
</p>

<p align="center">
  <b>A gym log for people who don't count reps and don't follow a plan.</b><br>
  One HTML file. Add it to your iPhone home screen and it works like an app — offline, no account, data never leaves the phone.
</p>

<p align="center">
  <a href="https://faust-cloud.github.io/gymlog/"><b>Open the app</b></a> ·
  <a href="#how-it-works">How it works</a> ·
  <a href="README.md">中文</a>
</p>

---

I tried several workout apps and quit all of them. My training doesn't fit their model: no program, I take whatever machine is free, I scroll my phone between sets and forget to log, and I forget to tap "finish" — once I came back to a 15-hour workout.

So I wrote one around those habits.

> Available in English and Chinese. It follows your system language, and you can switch in Settings. Weights are in kg only.

## What it does

- **One tap per set.** A new set copies the previous weight and reps and shows what you did last time. Tap ✓ and the rest timer starts.
- **Don't feel like counting?** Mark a set as "about the same as last time". Estimated sets never count as personal records.
- **Forgot to finish?** After 10 idle minutes the workout closes itself, ending at your last completed set. You can reopen it the same day.
- **No plan?** The exercise picker puts what you haven't trained longest at the top. Machine taken? Swap to another exercise for the same muscle in one tap.
- **Keep music** is the default. One soft cue plays in the foreground. Missed cues stay silent when you return. Choose Lock screen or Clock timer in Settings for background reminders.
- Warm-up sets, PR detection, per-exercise charts (max weight, estimated 1RM, volume), weekly stats, editable history, JSON backup.

## Comparing workouts

Completed sets are compared with the same working-set number at the same load in your previous session for that exercise. Warm-ups, estimates and extra sets do not count toward the difference.

Open **⋯ → Set progression goal** on an exercise during a workout. For 4×10, each of the first four working sets must reach 10 reps at the same load. Prompts never change the weight automatically. Timed exercises show differences in seconds without load prompts.

**Settings → Local snapshots** keeps five copies in this browser. Snapshots are created after workouts, before deleting a workout, before importing or restoring, and on request. Restoring replaces the entire current log. Clearing site data also removes snapshots. Export JSON for a separate backup.

## How it works

The whole app is a single `index.html` in vanilla JavaScript: no framework, no build, no backend. A small `sw.js` handles offline caching.

- **Optional lock-screen alarm.** Lock screen mode plays a WAV containing silence followed by a chime. It can pause your music or be interrupted by other apps. Keep music uses a short Web Audio cue in the foreground.
- **The timer stores an end timestamp,** never a running count, so suspension or a page reload can't make it drift.
- **Auto-finish without background work.** On open, it checks how long you've been idle and backdates the end time to your last set.
- **Versioned storage.** Data in `localStorage` carries a schema version and migrates step by step; failed writes roll back.

## Run locally

```bash
git clone https://github.com/Faust-cloud/gymlog.git && cd gymlog
python3 -m http.server 8000   # open http://localhost:8000
```

## License

[MIT](LICENSE)

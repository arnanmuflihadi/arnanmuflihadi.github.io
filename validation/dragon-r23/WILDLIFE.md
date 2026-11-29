# Merchant Citadel wildlife capabilities

| Species | Flee / evasion | Live ground / aerial capture | Defeated feeding | Fire death presentation | Respawn |
|---|---|---|---|---|---|
| Chick | Run | Yes / yes | Small swallow | Procedural fall | Timed when offscreen, or eligible manual restore |
| Lamb | Run | Yes / yes | Medium swallow | Authored Death | Timed when offscreen, or eligible manual restore |
| Sheep | Run | — | Stationary once | Authored Death | Timed when offscreen, or eligible manual restore |
| Cow | Run | — | Stationary once | Authored Death | Timed when offscreen, or eligible manual restore |
| Llama | Run | — | Stationary once | Authored Death | Timed when offscreen, or eligible manual restore |
| Pig | Run | — | Stationary once | Authored Death | Timed when offscreen, or eligible manual restore |
| Horse | Run | — | — | Authored Death | Timed when offscreen, or eligible manual restore |
| Pug | Run | — | — | Authored Death | Timed when offscreen, or eligible manual restore |
| Cat | Run | — | — | Procedural fall | Timed when offscreen, or eligible manual restore |
| Dog | Run | — | — | Procedural fall | Timed when offscreen, or eligible manual restore |
| Red fox | Run | — | — | Procedural fall | Timed when offscreen, or eligible manual restore |
| Songbird | Departure when flight-enabled; otherwise no scripted flee | — | — | Procedural fall | Timed when offscreen, or eligible manual restore |
| Eagle | Take flight when perched | — | — | Procedural fall | Timed when offscreen, or eligible manual restore |
| Swallowtail | Switch to farther flower when perched | — | — | Authored dead | Timed when offscreen, or eligible manual restore |

All rows have fire reaction through the shared breath exposure and burn lifecycle. A dash excludes feeding or live capture. Ground animals use the habitat, locomotion and gait rules from the existing Merchant layer. Dying, dead, captured and consumed actors skip normal gait and foot-lock corrections. Chick and lamb alone can be lifted within measured model bounds. Adult livestock meals stay on the ground at normal scale. The four principal capture/meal stages retain the R2.2 rig and action clips.

The final browser circuit logs aerial/ground lamb capture, pig fire death and stationary feeding, and timed restoration of a consumed lamb while the player and camera are over 145 m away. Not every row is separately demonstrated in that recording. The focused test runs capture, interruption, feed and restoration against the actual chick, lamb and cow rigs. [Continuous trace](evidence/final-circuit/browser-results.json)

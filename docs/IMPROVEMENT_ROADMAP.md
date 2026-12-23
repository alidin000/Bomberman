# Improvement Roadmap — Explosive Shinobi Arena

This document collects the main engineering findings and product ideas from a source-level review of the game.

**Scope:** review of the repository source code and project structure. This is not a full live-gameplay test, load test, or local test-suite run. Items are prioritized by impact and confidence.

## Review (2026-12-23)

A review of `main` at `a7c5d68` for performance, design, logic and UI. **Nothing
below is fixed yet.** Line numbers are from that commit. Bot numbers come from
simulated matches through the game's own engine and CPU code, so they describe
bots, not people. Nothing was measured on a real iPhone.

### Main findings

| # | Area | What the player notices | Evidence | Suggested fix | Size |
|---|---|---|---|---|---|
| 1 | UI | On a phone the results panel opens scrolled past the winner's name | Focusing Rematch scrolls the panel: the title ends 349 px above the screen in landscape and 159 px in portrait ([RoundResultDialog.tsx](../src/view/GameScreen/RoundResultDialog.tsx) `:244`) | Focus without scrolling, or open at the top | S |
| 2 | Logic | The HUD shows three hearts, but one normal blast knocks a fighter out | Only the outer ring of three ultimates takes a heart ([bombs.ts](../src/engine/bombs.ts) `:503`, `:1016`). Deaths straight from full hearts: Easy 463 of 463, Normal 178 of 368, Hard 112 of 278 | Open decision 1 | S or M |
| 3 | Logic | The daily challenge clears itself with no input | 177 of 365 days: survive 121 of 127, demolish with Volatile walls 55 of 58. Any crate that disappears counts, and survive only needs the player alive at the bell ([challenge.ts](../src/engine/challenge.ts) `:89`, `:144`) | Count only crates the player's own blasts break; make enemies or the pressure ring close in on survive days | M |
| 4 | Logic | Easy matches are over almost at once | 38% of 300 Easy matches end within 15 s. Median length is 7 s on Hidden Stone and 83 s on Rome, which has no monsters. Versus always uses the Hard monster numbers ([difficulty.ts](../src/engine/difficulty.ts) `:111`) | Set versus monsters from the easiest CPU in the match. With the Story numbers, 16% ended within 15 s | S |
| 5 | Logic | Hard feels like Normal | 41% of deaths in 1,200 Hard matches are self-kills, mostly by the bot's own ultimate. Bots ignore its outer ring and Deidara's walking clay ([cpuPlayer.ts](../src/ai/cpuPlayer.ts) `:445`). Hard beat Normal only 48.9% to 38.9% | Teach bots both, together with more attacking play on Hard. The safety fix alone sent 54% of matches to sudden death | M |
| 6 | Logic | Online, one player leaving ends the match for everyone, even if already knocked out | On a local four-seat server the room closed with three players alive ([onlineServer.ts](../server/onlineServer.ts) `:993`, `:1280`). [ARCHITECTURE.md](ARCHITECTURE.md) documents this rule | Open decision 2 | M |
| 7 | Performance | The classic view costs battery and heat | The building cut-away rewrites and uploads the whole town every frame: about 1.2 MB in Rome, 630 KB in a village ([cutaway.ts](../src/view/GameScreen/scene/city/cutaway.ts) `:121`). The chase view sends 3–4 KB | Rewrite only the vertex blocks whose cells moved. A trial sent 67–85 KB | S–M |
| 8 | Performance | At a steady 30 fps the picture goes blurry and stays blurry | Resolution steps from 2x to 1x in 8 s and stays there, because a frame cap looks like a slow GPU ([adaptiveResolution.ts](../src/view/GameScreen/scene/adaptiveResolution.ts)) | If a step down does not improve frame time, undo it and stop | S |
| 9 | Performance | Long sessions get heavier | Every match visit leaves its old renderer in memory: 4 visits, 4 still alive. Shared materials and geometries hold on to them | Release shared GPU objects when the canvas unmounts; add a mount-twice test | S–M |
| 10 | Design | In the chase view a roof can fill half the screen and hide the fighter | Seen in Rome with buildings at 1.5x. The camera has no wall handling | Keep the building heights; slide the camera closer when a wall is in the way | M |

### Smaller findings

UI:

- The Daily Challenge is linked only at the bottom of the Mission Deck. The title
  screen does not mention it, and the offline note says it is on the main menu.
- In phone landscape the Mission Deck's fixed header and footer take about 40% of
  the height, and the round countdown covers the clock.
- The blue keyboard focus ring shows on touch screens.
- Online Room lists the fighters as names only, with no portraits.

Logic:

- Naruto bots try to place a second bomb the engine refuses. Remove the `+ 1` in
  `bombLimit()` (`cpuPlayer.ts:1264`); wins went from 99 to 134 of 300.
- A bot holding the Detonator can stand still for the rest of the round: 35 freezes
  in 300 Easy seats, 53 s on average (`cpuPlayer.ts:316`, `:1565`).
- Isobu, Kokuo and Matatabi rarely hit a player who stands still. Their lines go
  through the boss's own row or column, not the target's (`bosses.ts:177`).
- A Ghost or Invincibility pickup is lost, with no message, while the other one is
  active: 146 lost against 777 used (`players.ts:485`).
- A damaged story save is replaced by an empty one, with no backup kept
  (`story/progress.ts:488`).
- Minato wins 69% of decided Hard bot duels, and 65% with finding 5 patched.

Performance:

- The match hitches once, for 0.4–1.1 s, as the countdown opens.
- The first screen loads 320 KB of gzipped script. Fixing the vendor chunk rule and
  loading five menu screens on demand brings it to 216 KB.
- The HUD and the scene re-render 10–20 times a second for ultimate-charge and
  hazard-timer changes nobody sees (`useRenderState.ts:267`, `:293`).
- Each deploy makes returning players download every file again, about 2.1 MB
  compressed (`serviceWorker.ts:114`).
- There is room for a sharper picture. At 3x with smooth edges, a laptop's
  integrated GPU held 60 Hz, apart from one dip on the first run.

Code:

- `GameScene3D.tsx` is 3,540 lines, and the rules for which fields affect drawing
  are kept by hand both there and in `useRenderState.ts`. Split it and keep one
  rule table.
- Six file pairs differ only by letter case, such as `CityBuildings.tsx` and
  `cityBuildings.ts`. That can break on macOS and Windows.
- 36 of the 42 files in `src/assets` (6.4 MB) are not used. They do not ship.

### Open decisions

1. **Hearts.** Recommended: make them real in arena matches, so a blast takes one
   heart and gives a short safe moment. Half of Normal bot matches end within 38 s,
   so there is room for longer ones. The smaller option keeps one-hit knockouts and
   removes the hearts from the HUD.
2. **Online leavers.** Recommended: with three or more players, the match goes on
   without the one who left.

### Checked and sound

- 480 random matches (about 804,000 actions) broke no engine rule. Restored states,
  online diffs and replays matched exactly.
- The server handled malformed messages, wrong versions, a message flood and 1,500
  opened and closed rooms, with no rooms left over.
- At 60 Hz on a laptop's integrated GPU, matches stayed smooth after the opening
  hitch, apart from one stall during Rome's opening overview.
- "Battle a CPU" is fair to a hesitant player: none of 270 idle starts died within
  10 s.

### Not checked

- Frame times, memory and Low Power Mode on a real iPhone.
- Boss fights' rendering cost, and a full campaign mission from start to finish.
- Whether people can clear hunt days; bots cleared 1 of 106.
- Online prediction under real lag or packet loss.

Suggested order: 1, 4, 8 and the Naruto line first (small and clear), then 7, 9 and
3, then 10 and 5. 2 and 6 wait for the decisions above. Fixes 3 to 5, hearts and the
pickup and boss changes alter match rules or bot play, so check whether each needs a
new `REPLAY_VERSION`.

## Status (2026-12-19)

The open decisions below, the section 6 ideas and both section 7 issues are
built, on one branch that ships together: `REPLAY_VERSION` 12, protocol 5 and
save version 7, so the client and the server must be deployed together. The
older status further down is kept as written.

| Item | Status | What changed |
|---|---|---|
| Decision 1: client address | Tool ready, check not run | `tools/ops/check-client-ip.mjs` does step 2 of the check in `render.yaml`. Locally, with no proxy in front, the server kept a forged `X-Forwarded-For`, which is the risk the check looks for. The Render run still needs a deploy. |
| Decision 2: `MAX_ROOMS` | Done | `render.yaml` sets `MAX_ROOMS=4`, `MAX_ROOMS_PER_IP=2` and `CREATE_BURST=2`. A local server with those values refused a third room from one address with `too-many-rooms`. |
| Decision 3: create cooldown | Closed | It stays off; the per-address create budget covers it. |
| 6A. Arena rules | Done for local play | Volatile walls and Chain reaction, picked in the Mission Deck for Local Arena and shown before and during the match. Online rooms cannot pick them yet. |
| 6B. Replays | Done for Local Arena | The reducer's action stream is recorded and packed. The last three matches are kept on the device and listed under Replays on the title screen, with pause, 1x and 2x, by keyboard, mouse or pad. Ghost races are not built. |
| 6C. Daily challenge | Done, local scores | One challenge per UTC day, the same for everyone: the date picks the map, crates, drops, enemies, shinobi, rule and objective. Best scores stay on the device; there is no shared leaderboard. |
| 6D. Highlights | Done | The engine keeps an event log (`matchStats`). Versus results show most eliminations, longest survival, biggest chain, closest escape and most power-ups; raid and co-op results show the team ones. It adds about 0.9% to an online room's traffic. |
| 7.1 Online lag | Fixed | The browser waited a round trip, plus up to one 50 ms tick, before it moved its own fighter. It now predicts its own movement and corrects it from snapshots. Over a 100 ms link each way, key press to drawn movement went from 227 ms to 0 ms; the server confirms about 234 ms later. The match bar shows the round trip, the app wakes the server when it loads, and a note explains a slow first connect. The tick rate is not the bottleneck. |
| 7.2 Shared camera | Fixed | Two causes. Online co-op seats were never held together, yet every screen framed them all. And the eased camera trailed players running apart. Online rooms now set `sharedScreen: false`: each browser follows its own seat, and players are not tethered. During play, `keepInView` keeps every framed player and its margin on screen and clear of the HUD, the online status bar, the raid panels and both rows of player cards on a phone. In a raid no HUD part covers another (`e2e/raidHud.spec.ts`). Tested on four viewports and in `e2e/camera.spec.ts`. |

Also on the same branch: online Boss Raid rooms (PRD §3.3), five character
fragments per village (PRD §23), Rome's skyline as Trajan's Market, boats and
bollards on river quays, and a [run sheet](CITY_PLAYTEST_SHEET.md) for the
city playtest.

Still open:

- The client-address check on Render (decision 1).
- The server region: Render cannot move an existing service, so an EU region
  needs a new one.
- Playtesting raid balance (each extra seat adds 80% boss health and 8%
  faster attacks; the team shares players + 1 lives), raid rewards, and the
  arena rules' numbers.
- The city playtest, step 5 of the city plan.

## Status (2026-11-22)

Items 1–5 are implemented. The section 6 ideas are not started. Before building, each finding was checked against the code, reproduced through the real WebSocket server, and load-tested. That changed two items and added the gaps below. The original text further down is kept as written.

| Item | Status | What changed from the finding |
|---|---|---|
| 1. Entity IDs | Done | Boss and enemy hazard IDs collided across rooms, as described. Bomb IDs did not: live bombs used an ID built from match state. That ID could still repeat inside one room, leaving a bomb on the map that never exploded and cost its owner a bomb slot. All three now come from per-match counters in `GameEngineState.entityIds`, and live bombs are `bomb-N`. |
| 2. Abuse protection | Done, one setting open | Limits per address and server-wide on sockets, rooms, connects, creates and failed joins. Seatless sockets time out. Origins are normalised. IPv6 is counted per /64 and per /48. The client address on Render still needs a live check (see Open decisions). |
| 3. Room lifecycle | Done | A one-second sweep replaces the per-room timers. A reconnect or a guest drop used to cancel the lobby timeout; it now counts from creation. Finished rooms stop ticking and expire, and idle and very old rooms close. SIGTERM tells every room the server is restarting. The client stops retrying after a final message and gives up rejoining after 30 s. |
| 4. Tests | Done | 10 new test files. The full suite is 153 files and 1,345 tests (143 and 1,258 before). Each regression test was shown failing on the old code. |
| 5. Diagnostics | Done | One JSON log line per event, with no tokens, names, raw addresses or message bodies. `/healthz` adds a socket count. `/metrics` answers only when `METRICS_TOKEN` is set. |

Evidence for item 1: one room plays while six others start matches on the same server. On the old code, 90 of room A's 1,700 snapshots held two live hazards with the same ID. On the branch, none of its 1,306 snapshots did. `REPLAY_VERSION` (and so `SIMULATION_VERSION`) moved from 10 to 11, so the client and the server must be deployed together.

Gaps found beyond this document, fixed on the branch:

- The client threw away the server's final messages and kept reconnecting. "This game is out of date" never showed, and "room closed" turned into "seat expired".
- Idle, paused and finished rooms sent 20 empty updates a second to every player.
- A lobby guest who dropped stayed in the seat forever and blocked the start.
- A reloaded or duplicated tab could not act, because the server kept the old tab's input sequence.
- `close()` hung while a socket without a seat was open.

Measured capacity: the server ran 100 four-player rooms on one laptop core. Under a 0.1-CPU quota, the size of Render's free instance, only about 3 rooms stayed smooth, and at 20 every room fell behind. A four-player room sends about 0.34 GB of WebSocket traffic an hour. `MAX_ROOMS` is now an environment setting but still defaults to 100.

Open decisions:

1. **Client address on Render.** `render.yaml` uses `CLIENT_IP_SOURCE=xff-left`. That keys normal browsers correctly, but a client that forges `X-Forwarded-For` bypasses every per-address limit and can fill the server-wide caps. The `DEBUG_CLIENT_IP` check described in `render.yaml` shows which source cannot be forged. It needs a deploy, so it has not been run.
2. **`MAX_ROOMS` on the free plan.** A low cap such as 3–5 keeps the rooms that exist smooth, but `MAX_ROOMS_PER_IP` (8) must then come down too, or one address can take every room.
3. **Create cooldown.** Section 2 asked for one. It is off by default (`CREATE_COOLDOWN_MS=0`): a per-address create budget of 8 rooms, refilling one every 5 s, replaces it so a classroom behind one router is not throttled.

Notes on the section 6 ideas, from the same investigation:

- `src/network/replay.ts` already versions and validates a replay format, but nothing records matches or plays them back.
- Local movement repeats per display frame, so a local match cannot be reproduced from the seed and player inputs alone; a replay needs the full action stream.
- The seed changes little (versus crate drops and campaign waves), so "everyone plays the same seed" does not make scores comparable yet.
- The engine keeps no event log, so post-match highlights would need one first.

## Priority summary

| Priority | Area | Improvement |
|---|---|---|
| P1 | Game engine correctness | Replace module-global entity ID counters with per-match state |
| P2 | Online abuse protection | Add global/IP-aware connection and room-creation limits |
| P2 | Multiplayer reliability | Define room lifecycle and recovery behavior for restarts |
| P3 | Test coverage | Add multi-room isolation and deterministic simulation tests |
| P3 | Developer experience | Add structured diagnostics and reproducible bug reports |
| P3 | Game design | Add arena modifiers, replay/ghost features, and rotating challenges |

---

## 1. P1 — Make entity IDs match-scoped

**Finding**

The engine currently keeps entity ID counters at module scope:

- `src/engine/bombs.ts` — bomb ID counter
- `src/engine/bosses.ts` — boss hazard ID counter
- `src/engine/monsters.ts` — monster hazard ID counter

The initial-state creation path resets these counters in `src/engine/initialState.ts`. The online server can create multiple rooms in the same Node.js process, so initializing one room can reset counters while another room is still running.

This creates a cross-room state-isolation risk: an active match may generate IDs that collide with IDs already used in that match. It also makes IDs depend on activity in other rooms, which weakens deterministic behavior.

**Recommended change**

- Store the next entity ID (or separate counters per entity type) inside each `GameEngineState`.
- Allocate IDs through the reducer/state transition rather than module-level mutable variables.
- Remove global reset functions once all callers use state-scoped allocation.

**Acceptance criteria**

- Starting or resetting Room B never changes the IDs generated in Room A.
- Two active rooms can create bombs and hazards in an interleaved sequence without duplicate IDs within either room.
- Replaying the same match action sequence from the same initial state produces the same entity IDs.
- Add regression tests for bombs, boss hazards, and monster hazards.

**Relevant files**

- [bombs.ts](../src/engine/bombs.ts)
- [bosses.ts](../src/engine/bosses.ts)
- [monsters.ts](../src/engine/monsters.ts)
- [initialState.ts](../src/engine/initialState.ts)
- [onlineServer.ts](../server/onlineServer.ts)

---

## 2. P2 — Strengthen online abuse protection

**Finding**

The server has a room cap and a per-socket message-rate limit. A per-socket limit alone does not prevent one client from opening multiple WebSocket connections and spreading requests across them. Room creation and total connection pressure should be considered at server level too.

**Recommended change**

- Add an IP-aware rate limit for room creation and repeated join attempts.
- Add a maximum active WebSocket connection count.
- Add a short room-creation cooldown and sensible limits for unauthenticated actions.
- If the server is behind a reverse proxy, trust forwarded IP headers only from explicitly trusted proxies.
- Log rate-limit decisions and room-creation failures without logging seat tokens.

**Acceptance criteria**

- Opening multiple sockets does not bypass the room-creation limit.
- Limits are configurable through environment variables.
- Legitimate players receive a clear, non-sensitive error when a limit is reached.
- Automated tests cover burst room creation and multi-socket behavior.

---

## 3. P2 — Make room lifecycle and restart behavior explicit

**Current limitation**

Room state is held in an in-memory map in the online server. A process restart or deployment therefore ends active rooms. This is acceptable for an early single-instance MVP, but should be explicit to players and operators.

**Recommended change**

For the near term:
- Give rooms a clear lifecycle: waiting, active, finished, expired.
- Expire abandoned waiting rooms and clean up disconnected seats after a documented timeout.
- Send a clear reconnect failure reason when a room no longer exists.
- Document that deployments/restarts terminate active matches.

For a later scaling phase:
- If persistent matches or multiple server instances become a real requirement, move room coordination/state to shared infrastructure (for example Redis or a database). Do not add this complexity until the product needs it.

**Acceptance criteria**

- Abandoned rooms are cleaned up predictably.
- Clients distinguish an expired room from a temporary network failure.
- Restart behavior is documented and tested.

---

## 4. P3 — Expand multiplayer and deterministic-engine tests

Add tests around the risks that are hardest to catch manually:

- Two or more rooms running concurrently.
- Interleaved bomb and hazard creation across rooms.
- Reconnect during an active match, including stale and invalid seat tokens.
- Room cleanup after all players disconnect.
- Snapshot backpressure and resynchronization under repeated updates.
- Identical seeded inputs producing identical simulation outcomes.
- Invalid or oversized protocol messages.

Prefer tests that assert observable behavior rather than internal implementation details.

---

## 5. P3 — Add useful operational diagnostics

Add structured server events for:

- Room created, started, finished, and expired.
- Player connected, disconnected, and reconnected.
- Protocol validation failures and rate-limit triggers.
- Snapshot resyncs and abnormal disconnects.

Include a room ID and event timestamp, but never log secret seat tokens. Add lightweight counters for active rooms, active sockets, match duration, and disconnect/reconnect frequency.

This will make production issues much easier to reproduce without collecting unnecessary player data.

---

## 6. Product ideas worth exploring

These are feature proposals, not defects found in the current code.

### A. Arena mutation system

Each round or arena can introduce one optional rule modifier:

- **Volatile walls:** some destructible blocks explode after a delay.
- **Low gravity:** bombs and power-ups have altered movement/throw behavior.
- **Blackout:** parts of the arena become temporarily obscured.
- **Chain reaction:** explosions can trigger nearby hazards.
- **Moving cover:** selected obstacles shift on a predictable timer.

Keep modifiers deterministic and show the active rules before a match starts. Start with one or two modifiers and make them configurable for fair competitive play.

### B. Replay and ghost races

Record a compact sequence of player inputs and the match seed, then use it to reproduce a match locally. This could enable:
- Replays for sharing funny or impressive matches.
- A ghost of a previous run in solo challenges.
- Daily or weekly leaderboard challenges where everyone plays the same seed.

First validate that the simulation is deterministic and version the replay format before building a full replay UI.

### C. Daily challenge

Offer one fixed-seed arena each day with a specific objective, such as clearing enemies under a time limit or surviving with limited bombs. A shared seed makes scores more comparable and gives players a reason to return.

### D. Post-match highlights

Generate a short match summary from game events:
- Most eliminations.
- Longest survival.
- Biggest chain reaction.
- Closest escape.
- Most power-ups collected.

Keep it based on actual recorded events rather than guessing from the final board state.

---

## Suggested implementation order

1. **Entity ID isolation** — fix the P1 correctness risk and add regression tests.
2. **Room and socket limits** — close the most obvious multi-connection abuse gap.
3. **Room lifecycle** — make disconnect, expiry, and restart behavior predictable.
4. **Determinism and replay groundwork** — strengthen seeded simulation tests before adding replay features.
5. **One arena modifier + daily challenge prototype** — test whether the gameplay loop becomes more replayable.

## Review notes

- The reducer-based engine, seeded randomness, fixed-step simulation, separation of rendering from engine logic, and server-authoritative multiplayer are good foundations to preserve.
- Avoid introducing Redis, a large analytics stack, or a complex plugin system before there is a concrete scaling or product need.
- Revisit priorities after the entity-ID regression test and a real multi-room load test.

## 7. Newly reported issues — online performance and shared camera

**Status:** Reported 2026-12-01. Both fixed on 2026-12-19; see Status (2026-12-19) at the top. The text below is kept as reported.

### 7.1 Online multiplayer feels laggy

**Observed**
- Online matches have a noticeable amount of lag.
- It is not yet clear whether this is server-side, network-related, or client-side rendering/simulation work.

**Investigation**
- Measure server tick duration and scheduling drift under real deployment load; compare expected tick cadence with actual cadence.
- Capture WebSocket round-trip time, snapshot frequency/size, dropped or delayed snapshots, reconnects, and per-room/player counts.
- Check server CPU and memory usage and the hosting plan's resource limits. The earlier capacity measurements in this document found that a 0.1-CPU quota kept only about 3 four-player rooms smooth, so hosting limits are a concrete hypothesis, not a confirmed diagnosis.
- Compare the same match locally and online, and test with different network conditions and room sizes to separate network latency from simulation/rendering slowdown.
- Check whether snapshot serialization/broadcasting or client-side state reconciliation/interpolation is creating visible stutter.

**Acceptance criteria**
- Identify whether the dominant source is server tick delay, network latency/jitter, snapshot processing, or client rendering.
- Record baseline and loaded measurements before changing anything.
- Online movement and bomb/explosion updates remain smooth at the supported room/player capacity, with graceful behavior when the server is overloaded.

### 7.2 Shared camera loses sight of other players while zooming out

**Observed**
- When the camera zooms out, other players can disappear from the visible screen.
- The camera appears not to keep tracking/framing the full group reliably.

**Relevant code to inspect**
- `src/view/GameScreen/GameScene3D.tsx` — live player positions, camera target, framing bounds, and per-frame camera updates.
- `src/view/GameScreen/scene/cameraFraming.ts` — `framingScaleFor`, `groupShift`, screen bounds, HUD insets, and zoom limits.
- `src/view/GameScreen/scene/roundOverview.ts` — shared board overview framing.

**Investigation**
- Verify that the framing bounds include every player that should remain visible, not only the local player or a subset of alive/active players.
- Verify that the camera target is the centre of the full player group and is updated as players move apart or change direction.
- Check whether zoom scale and target-position smoothing are updated together; a delayed target can leave players outside the viewport during fast movement.
- Test maximum player separation, players near arena edges, players moving in opposite directions, player elimination/reconnect, and different aspect ratios (desktop, portrait phone, landscape phone).
- Check HUD/safe-area insets and the maximum zoom-out cap, including cases where the required group box cannot fit.

**Acceptance criteria**
- All relevant players remain visible during normal shared-camera play, including at the widest allowed separation.
- Camera zoom and target movement respond smoothly without snapping, oscillating, or lagging behind the group.
- Add regression tests for framing calculations and a repeatable multiplayer camera scenario across representative viewport sizes.


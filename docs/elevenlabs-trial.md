# Published exercise narration

Teachers prepare narration when they **Assign to selected classes** (publish),
with previews able to prepare the same audio earlier. Saving a draft does not spend credits.
Selecting Read aloud in a teacher preview generates audio only on a cache miss.
The server loads the owned exercise snapshot, generates one complete puzzle-text
recording with character timestamps, saves it privately, and returns a publication
ID. The database refuses assignment without a ready publication matching the exact
current exercise content. A failed generation leaves the saved draft unpublished.

Students and teachers play by assignment ID. The function verifies the caller's
current assignment access through Supabase RLS and returns the pinned recording.
Published full-passage playback cannot call ElevenLabs or repair missing stored objects.
Older assignments without a publication use their authorized snapshot to populate
the shared cache on first listening. Students cannot submit arbitrary narration text. All students share the same saved audio. They can
pause/continue, change speed, or select any word in the passage to hear just that
word; Continue reading then carries on from the next word. The sentence picker and
position slider were removed on November 3, 2026; selecting a word is the way to
start partway through.
Word tracking uses the recording's original character timings.

### Word tracker and combined playback

`src/lib/narrationTimeline.ts` maps every spoken passage word to one point on a
single combined timeline:

- **Base and clips.** The base is the saved full recording. For each sentence with
  correctly answered words, its saved corrected clip replaces that stretch of the base.
  `ExercisePlayer` sends those sentences as `corrections`, each with only that
  sentence's correct answers.
- **Joins.** Base cuts fall midway through the natural pause between sentences. Clips
  keep a short lead-in and tail. Joins use a 40 ms volume fade, and the next recording
  is positioned before the switch, so the passage plays continuously.
- **Selecting a word.** It plays only that word, through the `speakWord` prop, then
  pauses there so Continue reading resumes from the next word. When whole-passage
  audio is hidden (package rounds) it stops instead. The word is an exact slice of the
  decoded recording played with Web Audio (`src/lib/wordAudio.ts`), from its first
  letter to its last as ElevenLabs timed them, with a 12 ms fade at each edge. Quotes
  and punctuation are not counted as part of a word's time. Single words always play
  at normal speed. Browsers without Web Audio fall back to the media element.
  Pause/continue, speed and Re-read sentence use the same timeline.
- **Stopping cleanly.** Each selection plays once (the effect keys on its request id).
  A play() that the browser starts after the reader stopped or moved on is paused at
  once, and reading stops when the controls are hidden, such as on another class tab.
- **No new audio.** Building or replaying the timeline never generates speech. Each
  recording is fetched once per view, and the server returns its saved copy. If a clip
  can't be loaded (for example, the monthly limit was reached before it was ever made),
  that sentence plays from the base recording instead of failing.

The full recording keeps puzzle words hidden. After a correct answer is saved,
the sentence plays automatically with correctly answered words restored and other
puzzle words still hidden. The server derives this sentence from authorized content
and validates submitted answers against original tokens. Each distinct corrected
sentence is generated on demand and cached across users. Replaying it reuses audio.
Browser speech synthesis has been removed. If autoplay is blocked, Continue reading
lets the user start audio explicitly.

## Versions and access

- Re-publishing an unchanged exercise to other classes reuses its publication.
- Editing creates a new snapshot; old assignments and their audio remain unchanged.
- Re-assigning an already active exercise preserves its previous version. Unassign
  it and assign again to distribute an edited version.
- Older assignments automatically use cached ElevenLabs narration on first playback;
  no reassignment is required.
- Deleting a saved practice does not delete narration attached to old assignments.
- Publication metadata and audio are private; only the server's service role can
  access them directly. The client cannot list recordings or reserve generation.

## Configuration and deployment

Apply `20261018100000_narration_cache.sql` and
`20261019090000_published_narration.sql` and
`20261103090000_starter_narration_limits.sql`, then deploy `read-aloud` and the frontend.
The gateway JWT check is disabled for modern Supabase keys; the handler explicitly
checks Supabase Auth, confirmed email, ownership for generation, and assignment RLS
for playback. `ELEVENLABS_TRIAL_USER_IDS` and `VITE_ELEVENLABS_TRIAL` no longer gate
this production workflow. No API key belongs in any `VITE_` variable.

Server secrets: `ELEVENLABS_API_KEY` and optional `ELEVENLABS_MODEL_ID` (default
`eleven_multilingual_v2`). The account is on the ElevenLabs Starter plan (from
November 3, 2026).

Narrator: Clamon, `cdnpdcqt2HW1XtKv2f3V`, pinned as `NARRATOR_VOICE_ID` in
`supabase/functions/read-aloud/index.ts`. The voice is a product choice, not a secret,
so `ELEVENLABS_VOICE_ID` is no longer read and can be removed from the function
secrets. Clamon is a [Voice Library voice, which requires paid API access](https://elevenlabs.io/docs/eleven-creative/voices/voice-library);
add it to the account's My Voices if the API reports that it cannot access the voice.
Recordings made earlier with Brian (`nPczCjzI2devNBz1zQrb`) remain stored and keep
playing for their assignments.

## Cost controls and failure behavior

The hard limits are 28,000 newly requested characters per UTC calendar month
globally (`20261103090000_starter_narration_limits.sql`, sized to Starter's 30,000
monthly credits with headroom) and 5,000 per requesting account per UTC day.
ElevenLabs resets credits on the billing date, not the 1st, so a provider refusal near
the end of a billing month is still possible; it fails cleanly and saved recordings
keep playing. A full recording is limited to
5,000 spoken characters in this initial release. Publication fails clearly when
these limits are exceeded. No silent browser-only publication occurs.

A private content-addressed cache covers text, voice, model, settings and format.
Concurrent requests share a reservation, and retries after a successfully stored
recording reuse it. Failed or timed-out provider attempts count conservatively;
exactly-once provider billing cannot be guaranteed across network failures before
storage succeeds. Preview and corrected-sentence requests can trigger generation on cache misses, including
**Hear this word** in mixed-up letters, which plays one word from its sentence's
corrected clip (the same clip a correct answer splices in). Repeat listening creates
storage/network traffic, not ElevenLabs generation charges. Keep a restricted
provider-key credit cap as an additional limit.

Credit-saving behavior, in order of impact:

1. **One recording per published passage, shared by every student.** Playback never
   generates audio.
2. **Content-addressed cache.** Identical text, voice, model and settings are generated
   once for all teachers, so a copy customized to identical content costs nothing,
   and a preview recorded before publishing is reused at publication.
3. **Publication reuse.** Re-publishing an unchanged exercise reuses its recording,
   even after a voice change. Such exercises keep their original narrator until
   their content changes.
4. **Corrected sentences are cached across users.** Each distinct corrected sentence
   is paid for once.
5. **Model.** `eleven_flash_v2_5` costs fewer credits per character than the default
   `eleven_multilingual_v2`, at some cost in expressiveness. Changing
   `ELEVENLABS_MODEL_ID` starts a separate cache, so existing recordings are not reused.

## Verification

Automated coverage checks teacher-only preparation, complete recording reuse,
playback without generation, arbitrary-text rejection, quota failure, assignment
membership, publication gating, stale content rejection, snapshot retention,
word tracking, sentence seeking, pause/resume and cancellation.

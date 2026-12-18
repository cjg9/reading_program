# Reading exercises

For architecture, permissions, and agent entry points, see the
[systems reference](systems.md) and [AI agent guide](ai-agent-guide.md).

Open **My Practices** in the teacher sidebar, directly below **My Classrooms**.
Practices belong to the teacher and are shared across their classrooms. Create
and save practices even before creating a class. **Passage library** provides
original passages; **Customize** opens one in the studio and saves a private
practice. **Create practice** opens an empty studio.

## Practice packages

Packages are the main way to build and assign practice (**Create package**,
**Build a package** on a library passage, or **Use this package** on a prebuilt
one). Single games are still available (**Create single game**, **Single game**),
and older practices and assignments keep working.

A package is one passage played in nine steps (`src/lib/packages.ts`,
`packageSteps`):

1. **First read** with discussion: the plain passage with read-aloud, then the
   teacher's discussion questions (up to 8). Student notes are optional and saved.
2. **Second read** of the plain passage.
3. **Strategies 1–3 with the original**: each strategy is a different game (the
   builder disables games another strategy uses; the database rejects repeats).
   **Look at the original** opens the plain passage in a side panel.
4. **Recalls 1–3 from memory**: the same three strategies and puzzles, with no
   original and no hints.
5. **Finish**: scores per round, retry any round, then **Finish package**.

Every gamified round scores words right on the first try. After a round the
student sees the score and can **Try again for 100%** (a new try with empty
answers) or continue; the summary keeps latest and best scores and allows retries
until the package is finished. Full-passage read-aloud is hidden in game rounds
because the package's published recording is the plain passage; corrected
sentences still play, using that round's puzzles (`round` in the `corrected`
narration request).

**Tracking.** `save_package_progress` saves the package state and appends events
to `package_events` in one transaction: every answer (correctness decided by the
database), hint, retry, step completion, and every open and close of the original
(with how long it stayed open). Looks at the original are refused in recall
rounds. Completion requires both reads and every round solved, and is then
immutable. Teachers see each student's step, best first-try score, tries,
answers, hints and looks at the original per round under **Student progress**
(`package_event_summary`). `save_exercise_progress` refuses package assignments.

**Storage.** A package is ordinary `reading_exercises` content with a `package`
object: `discussion` and three `strategies`, each with its game settings and saved
`challenges` manifest. The top-level `strategy`/`challenges` mirror strategy 1 so
older readers stay valid. The builder edits each strategy in the existing studio
(**Design strategy N**); vocabulary and passage are shared.

**Dog Detectives package** (`dogs-package`): five discussion questions, then the
ten vocabulary words with fading support: mixed-up letters (letters given), synonym
clues (meaning given), disappearing words (nothing given).

## The practice studio

Practices are made in a two-phase studio (`src/components/PracticeStudio.tsx`).
The browser's back button leaves the studio and steps between My Classrooms and
My Practices; it no longer returns to the sign-in page.

**Phase 1 — Passage.** Name the practice, then write or paste the text. The panel
shows word, sentence and paragraph counts and the 5,000 spoken-character
narration cap. Choosing an entry from the passage library fills the passage and
keeps any vocabulary it carries. **Next: Gamify** validates the title and passage
and reports problems beside the button.

**Phase 2 — Gamify.** The passage becomes a canvas. For word games, every word is
clickable: the automatic picks are shown first; clicking any word takes over the
selection as hand-picked `marks` (positions, not just spellings), so one
occurrence of a word can be a puzzle while another stays readable. The word
inspector lets the teacher remove the pick, give the word its own twist (a
different game than the practice's base game), see exactly what students will
see, and add word details: definition, synonym and other accepted synonyms.
Details apply to every occurrence of the word and feed hints, the hover
definition in mixed-up letters, and the synonym and context-clue games. For
sentence games (upside-down and backwards sentences), clicking any word picks or
releases its whole sentence (`sentenceMarks`). Until a teacher clicks, automatic
selection applies: the slider chooses how many words to pick (1–40, `wordCount`),
favoring words with details; sentence games pick the shortest sentence per
paragraph. Automatic picks skip common filler words (the, and, they…) unless
they are priority or target words, and endings need a stem of at least three
letters. A hand-picked word that does not fit the current game (for example after
switching games) is flagged, and the practice cannot be saved until the teacher
removes it or gives it a twist that fits. Leaving the studio with unsaved changes
asks for confirmation. Sentence splitting keeps titles such as "Mr." and "Dr."
inside their sentence, in the app and in the `read-aloud` function
(`sentenceSegments`). **Student view** shows the puzzle forms in place, and the legend counts
each twist. Validation and save errors appear beside the save button. **Preview
as student** opens the real player below the studio.

**Synonym detective** has two modes. *Synonym clue* replaces the passage word with
its synonym and students type the passage word. *Think of a synonym* keeps the
passage word and shows its definition; students type any accepted synonym. The
first accepted synonym is the challenge `word`, the rest travel as `accepted`, and
the database accepts either (`20261108090000_practice_studio.sql`). Each picked
word needs a definition and at least one accepted synonym before saving.

Games are grouped as word games (disappearing words, missing endings, missing
digraphs, missing consonant blends, mixed-up letters, missing punctuation,
synonym detective), sentence games (upside-down sentences, backwards sentences)
and "still being decided" (context clues, nonsense words, surprise mix), which
remain available while their final shape is reviewed. Digraphs are letter pairs
that make one new sound (sh, ch, th, wh, ph, ck, ng); blends keep each letter's
sound (bl, pl, st, str…). Missing punctuation removes the mark after a word and
students type the mark itself. Backwards sentences reverse each word and the
word order of whole sentences. Mixed-up letters shuffles the letters of a word
deterministically; students can hover for the definition and choose **Hear this
word**, which plays the word from its sentence's corrected recording.

Saved content still carries the `challenges` manifest, so older practices and
assignments keep their saved puzzles. Legacy `targetWords` lists are still
honored when a practice has no `marks`.

Select one or more classrooms under **Distribute to classrooms**, then choose
**Assign to selected classes** on a saved practice. Saving and assigning are
separate actions. Each classroom receives its own assignment and student work.
If distribution partially fails, successful assignments remain saved and the
failed classroom names are shown for retry. Repeating an active assignment
retains its existing student work. If the practice was edited since a class
received it, assigning reports the older version and offers **Replace with this
version** (the older assignment is unassigned, keeping its student work) or
**Keep the older version**.

Assignment first prepares a matching complete narration publication. New
publication requires ready audio; saving a draft does not generate it. Narration
has a 5,000 spoken-character cap, which is lower than the editor's 20,000-character
passage limit. See [published narration](elevenlabs-trial.md) for setup and quotas.

Choose **Edit practice** on a saved practice, then **Save changes** to update it
in place. Existing classroom assignments retain their assigned version and student
progress. **Customize a copy** remains available to create a separate practice.

Choose **Delete practice** on a saved practice and confirm to remove it from
your library. Existing assignments and student progress remain available.
Teachers can delete only their own saved practices; built-in presets are protected.
Apply `20261018090000_delete_reading_exercises.sql` before deploying this feature.

**Classroom assignments** shows classroom names, student progress, previews,
and unassign actions across all your classes. Class workspaces contain Overview,
Students, and Statistics; the overview links to the shared **My Practices** area.

The four Grade 6 presets use the dog-breed passage and vocabulary from the
provided *Copy of 6th Grade Non-Fiction Passages.pdf*: disappearing words,
mixed transformations, missing endings, and context clues. They are variants of
one passage. The passage's original ten vocabulary targets are preserved in
the disappearing-word game. No measured Lexile level is claimed.

Teachers choose from the twelve games listed above. Without hand-picked words,
eligible words are selected automatically up to the chosen word count; games
contain at most 40 challenges. Oral strategies in the reference document are
outside this typed-answer release.

Students open their class's **Reading quests**, discover a puzzle word, select it, and
type the original word. **Check answer** saves correct and incorrect attempts;
**How many puzzle words?** reveals the total number of puzzle words without
marking their locations. Puzzle words start unselected and without colored
highlights. Students choose each word themselves; there is no next-word button.
After a correct answer is saved, the player says **Correct, you got it!** and
automatically reads the corrected sentence aloud, restoring correct answers while
leaving unsolved puzzle words hidden. **Re-read sentence** replays it. Read aloud
uses saved ElevenLabs audio and tracks words from character timestamps. Reading
speeds are Slower (0.6×), Normal (1×), and Faster (1.5×); speed changes apply to the
audio player without regenerating a recording. Selecting any word in the passage
speaks only that word and opens a word card with its pronunciation and meaning
(see **Word lookup** below); **Read aloud** / **Continue reading** then carries on
from the next word. Browser speech synthesis is no longer used.
If autoplay is blocked, choose **Continue reading** to start playback.

**Word lookup.** The word card shows the teacher's own definition first (when the
practice vocabulary has one), then the written pronunciation, up to three parts of
speech with two definitions each, and a **Dictionary voice** button when the
dictionary has a recording. Entries come from the free
[Free Dictionary API](https://dictionaryapi.dev) (Wiktionary data), fetched by the
browser with no key; only the selected word is sent, never student or class data.
Lookups are cached for the page session. **Hear it in the passage** replays the word
from the saved narration. In package rounds, unsolved puzzle words keep their own
behavior (selecting them starts an answer) so the card never reveals an answer;
any other word can be looked up.

**Hint** saves hint usage and shows the first letter, length, and any available
definition. Checked answers and hints resume across sessions. Text that has
not been checked is not saved. The practice finishes automatically when the last
word is solved (**Finish practice** stays available as a fallback); the database independently checks all answers before saving
completion. These are reading practice activities, not secure assessments.

Teachers can view current students' solved counts, hint usage, and completion.
New upside-down practices rotate one complete sentence per paragraph. The
shortest sentence containing words is chosen deterministically, and every word
in that sentence becomes a puzzle word, including short words. Target-word
lists do not restrict this game. A sentence returns upright when all its words
are solved. The existing 40-word limit applies to the complete set: teachers
are asked to shorten the passage if necessary, rather than receiving partially
flipped sentences. Existing assignments keep their saved word-level puzzles
and progress. Mixed games retain their saved individual word effects.

Assignments store a copy of the content and challenge manifest: later library
edits do not change assigned work. Unassigning hides an activity from students
and retains its records in the database; the notice offers **Undo**. Unassigned
practices are listed under **Unassigned practices**, where **Assign again**
restores the same assignment with its student work
(`restore_reading_assignment`).

## Database setup

Apply these migrations after the existing class and invitation migrations,
before deploying the frontend:

1. `20260915090000_reading_exercises.sql`
2. `20260915090100_reading_exercise_presets.sql`
3. `20261108090000_practice_studio.sql` (studio picks, new games, accepted answers)

Current deletion and narration features also require
`20261018090000_delete_reading_exercises.sql`,
`20261018100000_narration_cache.sql`, and
`20261019090000_published_narration.sql`. See the complete
[migration/release order](development.md#migrations-and-release-order) and
[narration configuration](elevenlabs-trial.md).

The tables are `reading_exercises`, `exercise_assignments`, and
`exercise_progress`. Browser clients have SELECT access governed by Row Level
Security; all changes use permission-checked functions. Teachers can manage
only their own exercises and classes. Students can read and save work only in
classes they currently belong to. Removing a student revokes exercise access.
Completed work is immutable; incomplete saves from multiple tabs use the last
successful save. Basic exercise storage requires no additional browser variables;
the current publication flow also requires the narration function and its server
secrets. Exercise assignment does not send notification emails.

Run `npm test` and `npm run build`. Coverage includes word transformations,
resume and failed-save flows, teacher creation/assignment, SQL ownership and
membership checks, immutable assignments, and server-validated completion.

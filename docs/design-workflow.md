# Dot Reading design workflow

Design reference: [Dot Reading in Figma](https://www.figma.com/design/tfTA46pQ1s1YHtvB10qrkg/Dot-Reading?node-id=40-2).
File key: `tfTA46pQ1s1YHtvB10qrkg`. Current page: **Current app — Nov 3, 2026**
(`40:2`; screens 05, 08, 10 and 13 re-captured December 2, 2026). The earlier concept page was renamed **Original concept (Sept 2026)** (`0:1`)
and is history only.

## Current app page — November 3, 2026

The Figma account now has a Professional Full seat, so the MCP can edit the file.
Every screen reachable with the seeded local accounts was converted from the running
app (local stack, `supabase/seed.sql`, fictional data) into editable Figma layers at
1440 px desktop and 390 px mobile. The app is the source of truth. The frames reflect
it one-to-one, including the five screens the concept never had.

| # | Application view | Desktop | Mobile | Implementation |
| --- | --- | --- | --- | --- |
| 01 | Public homepage `/` | `43:2` | `54:2` | `WelcomePage.tsx` |
| 02 | Teacher portal `/teacher` | `44:2` | `55:2` | `AuthForm.tsx` |
| 03 | Student portal `/student` | `45:2` | `56:2` | `AuthForm.tsx` |
| 04 | Teacher classrooms | `41:2` | `57:2` | `TeacherDashboard.tsx` |
| 05 | Class overview | `87:2` | `88:2` | `TeacherDashboard.tsx` |
| 06 | Class students | `47:2` | `59:2` | `ClassPeople.tsx` |
| 07 | Class statistics | `48:2` | `60:2` | `ClassInsights.tsx` |
| 08 | My Practices | `89:2` | `90:2` | `TeacherExercises.tsx` |
| 09 | Practice preview | `77:2` | `78:2` | `TeacherExercises.tsx`, `ElevenLabsReadAloud.tsx` |
| 10 | Practice studio · Gamify (word inspector open) | `91:2` | `92:2` | `PracticeStudio.tsx` |
| 11 | Student classes | `52:2` | `64:2` | `StudentDashboard.tsx` |
| 12 | Student class | `53:2` | `65:2` | `StudentDashboard.tsx` |
| 13 | Practice studio · Passage | `93:2` | `94:2` | `PracticeStudio.tsx` |

The snapshot script captures screens 08–10 and 13 with `npm.cmd run figma:snapshot -- <outDir> 08 09 10 13`.

Not yet on the page: the assigned student practice player, narration playback states,
and the corrected-sentence feedback. They need a published practice, which needs
the `read-aloud` function and ElevenLabs credits. Add them the first time those
screens are exercised.

### Staying in sync

Every UI change updates Figma in the same task:

1. Implement and verify the change in React.
2. Re-capture the affected screens from the local stack at both widths with the
   capture script described in the agent guide. Replace the frame in place, keeping
   its position and name, and update the table above if node IDs change.
3. Compare the Figma frame against the app screenshot and report any mismatch.

Design changes made in Figma first are implemented in React, then the frame is
re-captured so the page always mirrors the shipped app.

## Practice studio — November 8, 2026

Practice creation became a two-phase studio: a passage phase (title, passage,
counts, narration cap, library picker) and a gamify phase (clickable passage
canvas with automatic or hand-picked words/sentences, a game picker grouped as
word / sentence / still-deciding, a word inspector for per-word twists and
details, student view, legend, and a sticky save bar with inline errors). Frames
08, 09 and 10 were replaced in place and frame 13 was added; node IDs are in the
table above. Each frame was compared with the app screenshot after import. Known
capture limits: the sticky inspector renders at its natural height, and effect
colors come through as flattened fills.

## Current implementation reference — November 2, 2026

Read the dated entries below as design history; later code changes supersede
some behavior. The current player uses shared ElevenLabs narration, with no
browser-voice fallback or narrator selector. New upside-down practices rotate one
complete sentence per paragraph; assigned manifests preserve their historical
puzzles. The public homepage is `/`, with account portals at `/student` and
`/teacher`. See the [systems reference](systems.md) for current flows and the
[operations guide](development.md) for setup gaps. The Figma sync backlog below
has not been reverified or completed as part of this documentation update.

## Original concept screen mapping (history)

| Application view | Desktop frame | Mobile frame | Implementation |
| --- | --- | --- | --- |
| Public homepage `/` | `2:9` | `2:1443` | `WelcomePage.tsx` |
| Teacher portal `/teacher` | `2:277` | `2:1491` | `AuthForm.tsx`, `TeacherDashboard.tsx` |
| Student portal `/student` | `2:333` | `2:1531` | `AuthForm.tsx`, `StudentDashboard.tsx` |
| Teacher classrooms | `2:366` | `2:1560` | `TeacherDashboard.tsx` |
| Class students | `2:568` | `2:1667` | `ClassPeople.tsx` |
| Class practices | `2:780` | `2:1776` | `TeacherExercises.tsx` |
| Class statistics | `2:1246` | `2:1862` | `ClassInsights.tsx` |

`/welcome` remains an alias of the homepage. Invitation links continue to use
`/student/invite?token=...`. Signup confirmations return to the appropriate portal
or preserve the invitation URL. Portal roles and database permissions are unchanged.

## Approved implementation choices

The owner requested the Figma visual design with current working features and
accurate content. The app uses Lexend, the DR wordmark, purple teacher controls,
teal student controls, light surfaces, classroom tiles, class tabs, and compact
exercise rows from the reference. `src/design.css` supplies the shared visual theme
over existing functional component styles.

The public homepage describes ten game styles and one original Dog Detectives
passage. Paid plans, invented testimonials, school integrations, Google/SSO sign-in,
class codes, Lexile scores, grades, and unsupported analytics are omitted.
Students and teachers use the existing email/password account flow.

Statistics count current memberships and active assignments. Each student's
membership is loaded through the ownership-checked `class_roster_named` function,
the same source as the teacher roster. Direct `class_memberships` reads are
student-only and silently return no rows for teachers under row-level security.
Each student's
completion of an assigned exercise is one completed activity; one exercise given
to three current members represents three expected activities. Removed students'
work and archived assignments do not contribute. Students enrolled in multiple
classes count once in the dashboard's enrolled-students total. Empty classes have
no completion rate in statistics. Load failures display an error/retry control.

Class tabs preserve invitation drafts while refreshing records when the user returns.
Per the October 2 feedback, unsaved practice drafts are discarded when leaving
Practices. Customization always saves a new copy; the original remains available.
Roster moderation, the editable invitation table, the collapsed Excel/Sheets paste
area, and saved student work remain available.

## Practice feedback implemented — October 2, 2026

- Visible terminology is Practices; database/API names remain compatible.
- The library groups versions by original passage and lists saved practices separately.
- Original title/text, vocabulary priorities and optional sentence numbers travel in
  the existing JSON content. Database validation already accepts these fields.
- Read aloud supports pause, resume, stop and speed using browser speech synthesis.
  Missing words are read as “blank”; missing endings are spoken truncated. Ending
  tokens use separate utterances so they can highlight without word-boundary support.
  Speech stops when the view closes or the document becomes hidden.
- Missing endings have no initial selection, background or spaces. Hover, keyboard
  focus, selection or speech reveals the spaces. Disappearing words remain unchanged.
- Updated October 3: upside-down practice rotates only target vocabulary words.
  Sentence-range controls were removed. Existing assignment manifests and saved
  answers are retained; legacy sentence metadata no longer controls rotation.
- Automatic challenge selection favors vocabulary; explicit targets still take precedence.
- Practice views use the available width. Customize and Preview scroll and focus the view.
- Previously assigned manifests and token indexes remain unchanged, preserving progress.

These new screens and terminology are queued for Figma synchronization alongside
the existing pending work below; the application implementation is the current reference.

## ElevenLabs trial — October 17, 2026

The optional trial adds a Narrator selector (Browser voice / ElevenLabs trial),
preparing-audio feedback, and audio-clock word highlighting. Existing buttons,
speed selector, typography, and passage highlighting are reused. The trial is
configured as described in `elevenlabs-trial.md`.

The Figma file was inspected for reading controls during this task. It has no
read-aloud/narrator controls to update; the practice player and these controls
remain pending as part of the existing practice-view synchronization work.
No Figma canvas changes were made for this trial.

## Asset provenance

The supplied Figma assets are stored in `public/design`; production does not depend
on temporary Figma asset URLs. Source frames:

- `2:277`: mail, lock, and teacher line SVGs.
- `2:333`: student background blob SVGs.
- `2:366`: dashboard, classrooms, plus, users, and chevron SVGs.
- `2:780`: exercise and search SVGs.
- `2:9` and `2:1443`: desktop and mobile reading photographs.

The DR wordmark uses text and CSS matching the design. The favicon uses an SVG DR
monogram. No new UI framework or icon package is required.

## Figma synchronization status — September 30, 2026

Confirmed capabilities: read design context and screenshots; download supplied
assets; inspect the file; update text and visibility; clone editable input groups
and create editable controls inside the existing file.

The initial Figma write updated marketing copy, hid unsupported pricing and
testimonial sections, adjusted navigation and metric labels, removed unsupported
sign-in choices, and added email/password fields and sign-in/create-account controls
to desktop/mobile login designs. The updated desktop student login was visually
verified. The next tool call hit the Starter-plan MCP limit. The file is therefore
partially synchronized, not a verified one-to-one copy of the released application.

Remaining work when access permits:

1. Update route annotations to homepage `/`, student `/student`, teacher `/teacher`.
2. Replace remaining sample analytics graphs with the actual completion summary
   and per-exercise completion bars, on both desktop and mobile statistics frames.
3. Add the single original-passage library, saved-practice list and updated homepage copy.
4. Align roster/invitation placement, class overview, sidebar navigation, signup
   details, and remaining classroom sample values with the working UI.
5. Inspect every changed desktop/mobile frame for clipped text, empty layout gaps,
   and placeholder controls after the initial visibility changes.
6. Align practice terminology, full-width player, read-aloud controls, vocabulary
   priority and word-only upside-down practice with the October 2–3 feedback.

No Figma upgrade is required to run or deploy this application. Figma and production
are not automatically synchronized: future UI work should read the affected frame,
make the code and Figma changes in the same task, compare screenshots, and report
any blocked sync work. Reuse captured design context and batch relevant reads to
conserve calls. Use fictional student data in Figma and design previews.

## Publication narration — October 19, 2026

The player now uses a saved full-passage recording created at publication, with
sentence selection and a recording-position slider. Publishing shows preparation
status and requires ready audio. These controls reuse the application's existing
form and audio-control styles. The Figma player/control frames are still absent,
as recorded above; these additions remain in the practice-view sync backlog.

Narration follow-up: removed the narrator selector and browser voices; previews use
the shared ElevenLabs controls. Correct answers trigger corrected-sentence audio,
with a Read full passage button to return. Exercise/read-aloud frames remain in
the documented Figma sync backlog.
